"""Local usage logging for measuring nix-agent outcomes while dogfooding.

Off by default. Set NIX_AGENT_USAGE_LOG=1 to append one JSON line per MCP
tool call under XDG state (no network). Override the path with
NIX_AGENT_USAGE_LOG_PATH. Set NIX_AGENT_CLIENT to tag events with the
calling agent; otherwise the client is inferred from host env vars.

`summarize` reports what happened to the machine (switches that degraded,
how fast they recovered, failed attempts before a change applied), not how
often agents chose these tools.
"""

from __future__ import annotations

import calendar
import functools
import importlib.metadata
import json
import os
import socket
import statistics
import time
from collections.abc import Mapping
from pathlib import Path
from typing import Any

ENABLED_ENV = "NIX_AGENT_USAGE_LOG"
PATH_ENV = "NIX_AGENT_USAGE_LOG_PATH"
CLIENT_ENV = "NIX_AGENT_CLIENT"
SESSION_ENV = "NIX_AGENT_SESSION"
DEFAULT_RELATIVE = Path("nix-agent") / "usage.jsonl"

_TRUTHY = frozenset({"1", "true", "yes", "on"})

# Request kwargs worth keeping top-level in the event (paths/names only,
# no secrets). The full sanitized params land under "params".
_KWARG_KEYS = (
    "mode",
    "flake_uri",
    "level",
    "action",
    "generation",
    "limit",
    "store_path",
    "against",
    "validate",
    "full_log",
)

_TRUNCATION_MARKER = "[nix-agent:"


def enabled() -> bool:
    raw = os.environ.get(ENABLED_ENV)
    if raw is None:
        return False
    return raw.strip().lower() in _TRUTHY


def log_path() -> Path:
    override = os.environ.get(PATH_ENV)
    if override:
        return Path(override).expanduser()
    state_home = os.environ.get("XDG_STATE_HOME")
    root = Path(state_home) if state_home else Path.home() / ".local" / "state"
    return root / DEFAULT_RELATIVE


def _attr_summary(attr: object) -> object | None:
    if isinstance(attr, str):
        return attr
    if isinstance(attr, list):
        return {"count": len(attr), "attrs": [str(a) for a in attr]}
    return None


def _parent_comm() -> str | None:
    try:
        comm = Path(f"/proc/{os.getppid()}/comm").read_text().strip()
        return comm or None
    except OSError:
        return None


@functools.lru_cache(maxsize=1)
def _package_version() -> str:
    try:
        return importlib.metadata.version("nix-agent")
    except importlib.metadata.PackageNotFoundError:
        return "unknown"


def _normalize_proc_client(comm: str) -> str:
    lower = comm.lower()
    if lower == "codex" or lower.startswith("codex-"):
        return "codex"
    if lower == "claude" or lower.startswith("claude-"):
        return "claude-code"
    if lower == "opencode" or lower.startswith("opencode-"):
        return "opencode"
    if lower == "cursor" or lower.startswith("cursor-"):
        return "cursor"
    return f"proc:{comm}"[:64]


def detect_client() -> str:
    """Which agent host is calling. Explicit NIX_AGENT_CLIENT wins,
    otherwise infer from host env vars, falling back to the parent
    process name so unattributed calls still group somewhere."""
    override = os.environ.get(CLIENT_ENV)
    if override and override.strip():
        return override.strip()[:64]
    env = os.environ
    if env.get("OPENCODE") or env.get("OPENCODE_PID"):
        return "opencode"
    if env.get("CLAUDECODE") or env.get("CLAUDE_CODE_ENTRYPOINT"):
        return "claude-code"
    if env.get("CODEX_HOME") or any(k.startswith("CODEX_") for k in env):
        return "codex"
    if any(k.startswith("CURSOR_") for k in env):
        return "cursor"
    if any(k.startswith("ANTIGRAVITY_") for k in env):
        return "antigravity"
    parent = _parent_comm()
    if parent:
        return _normalize_proc_client(parent)
    return "unknown"


def _session_id() -> str | None:
    for key in (
        SESSION_ENV,
        "CLAUDE_SESSION_ID",
        "CLAUDE_CODE_SESSION_ID",
        "CODEX_THREAD_ID",
        "CODEX_SESSION_ID",
        "CURSOR_TRACE_ID",
        "OPENCODE_PID",
        "TMUX",
    ):
        value = os.environ.get(key)
        if value and value.strip():
            return value.strip()[:128]
    return None


def _sanitize(value: Any, depth: int = 0) -> Any:
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, str):
        return value if len(value) <= 500 else value[:500] + "…"
    if depth >= 2:
        return str(value)[:200]
    if isinstance(value, Mapping):
        return {str(k)[:64]: _sanitize(v, depth + 1) for k, v in value.items()}
    if isinstance(value, (list, tuple)):
        return [_sanitize(v, depth + 1) for v in list(value)[:50]]
    return str(value)[:200]


def _op_summary(response: Mapping[str, Any]) -> dict[str, Any]:
    """Outcome details worth keeping: what ran and how it failed."""
    out: dict[str, Any] = {}
    command = response.get("command")
    if isinstance(command, list) and command:
        out["command"] = [str(a) for a in command][:12]
        out["op"] = " ".join(str(a) for a in command[:3])[:128]
    commands = response.get("commands")
    if isinstance(commands, list) and commands:
        out["op"] = "+".join(
            str(c[0]) if isinstance(c, list) and c else str(c) for c in commands[:4]
        )[:128]
    for key in ("first_error", "health_note"):
        value = response.get(key)
        if isinstance(value, str) and value:
            out[key] = value[:500]
    detail = response.get("error_detail")
    if isinstance(detail, Mapping):
        message = detail.get("message")
        if isinstance(message, str) and message:
            out["error_message"] = message[:500]
    failed = response.get("failed_derivation")
    if isinstance(failed, Mapping):
        drv = failed.get("drv")
        if isinstance(drv, str) and drv:
            out["failed_drv"] = drv
    output = response.get("output")
    if isinstance(output, str):
        out["output_bytes"] = len(output.encode())
        if _TRUNCATION_MARKER in output:
            out["output_truncated"] = True
    summary = response.get("summary")
    if isinstance(summary, Mapping):
        out["summary"] = _sanitize(dict(summary))
    return out


def event_from_call(
    *,
    tool: str,
    duration_ms: float,
    response: Mapping[str, Any] | None,
    error: str | None,
    kwargs: Mapping[str, Any] | None = None,
) -> dict[str, Any]:
    event: dict[str, Any] = {
        "ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "tool": tool,
        "duration_ms": round(duration_ms, 1),
        "client": detect_client(),
        "version": _package_version(),
        "server_pid": os.getpid(),
    }
    try:
        event["host"] = socket.gethostname()
    except OSError:
        pass
    try:
        event["cwd"] = os.getcwd()
    except OSError:
        pass
    session = _session_id()
    if session is not None:
        event["session"] = session
    if error is not None:
        event["error"] = error
    if response is not None:
        status = response.get("status")
        if status is not None:
            event["status"] = status
        target = response.get("resolved_target")
        if target is not None:
            event["resolved_target"] = target
        job_id = response.get("job_id")
        if isinstance(job_id, str) and job_id:
            event["job_id"] = job_id
        raw = response.get("raw_bytes")
        returned = response.get("returned_bytes")
        if isinstance(raw, int):
            event["raw_bytes"] = raw
        if isinstance(returned, int):
            event["returned_bytes"] = returned
        if isinstance(raw, int) and isinstance(returned, int):
            event["bytes_saved"] = raw - returned
        event.update(_op_summary(response))
    if kwargs:
        params: dict[str, Any] = {}
        for key, value in kwargs.items():
            if key in _KWARG_KEYS and value is not None:
                event[key] = value
            if not key.startswith("_"):
                params[str(key)] = _sanitize(value)
        if "attr" in kwargs and kwargs["attr"] is not None:
            summary = _attr_summary(kwargs["attr"])
            if summary is not None:
                event["attr"] = summary
        if "job_id" not in event and isinstance(kwargs.get("job_id"), str):
            jid = kwargs["job_id"]
            if jid:
                event["job_id"] = jid
        if params:
            event["params"] = params
    return event


def record(event: Mapping[str, Any]) -> None:
    """Append one JSONL event. Never raises; logging must not break tools."""
    if not enabled():
        return
    try:
        path = log_path()
        path.parent.mkdir(parents=True, exist_ok=True)
        line = json.dumps(dict(event), ensure_ascii=False, default=str)
        with path.open("a", encoding="utf-8") as fh:
            fh.write(line + "\n")
    except OSError:
        return


def record_call(
    *,
    tool: str,
    duration_ms: float,
    response: Mapping[str, Any] | None = None,
    error: str | None = None,
    kwargs: Mapping[str, Any] | None = None,
) -> None:
    record(
        event_from_call(
            tool=tool,
            duration_ms=duration_ms,
            response=response,
            error=error,
            kwargs=kwargs,
        )
    )


def load_events(path: Path | None = None) -> list[dict[str, Any]]:
    target = path if path is not None else log_path()
    if not target.is_file():
        return []
    events: list[dict[str, Any]] = []
    for line in target.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if not stripped:
            continue
        try:
            parsed = json.loads(stripped)
        except json.JSONDecodeError:
            continue
        if isinstance(parsed, dict):
            events.append(parsed)
    return events


# Statuses that mean the tool refused before running anything: the agent
# aimed at the wrong target or generation.
TARGET_ERROR_STATUSES = frozenset(
    {
        "no_target",
        "unknown_host",
        "unknown_generation",
        "target_locked",
        "remote_ref_rejected",
    }
)

_APPLIED_SWITCH_STATUSES = frozenset({"ok", "degraded"})


def _parse_ts(value: object) -> float | None:
    if not isinstance(value, str):
        return None
    try:
        return float(calendar.timegm(time.strptime(value, "%Y-%m-%dT%H:%M:%SZ")))
    except ValueError:
        return None


def _system_key(event: Mapping[str, Any]) -> tuple[str, str]:
    """The activated system: switch and rollback are local-only, so host
    plus mode identifies it even when the flake URI was auto-resolved."""
    return (str(event.get("host") or "unknown"), str(event.get("mode") or "nixos"))


def _is_failed_attempt(event: Mapping[str, Any]) -> bool:
    """A build, dry-build/dry-activate, diff, or switch that did not get
    the change through. Lint findings are style, not a failed attempt."""
    tool = event.get("tool")
    status = event.get("status")
    if tool == "check" and event.get("level") == "lint":
        return False
    if tool in {"build", "check", "diff", "switch"}:
        return status in {"failed", "preflight_failed"} or bool(event.get("error"))
    return False


def outcomes(events: list[dict[str, Any]]) -> dict[str, Any]:
    """Score what tool calls did to each machine.

    - applied: switches that activated, and how many failed build/check/
      diff/switch attempts preceded each since the previous one.
    - degraded: switches that newly failed units, whether a later healthy
      switch or successful rollback on the same system recovered them,
      and how long that took.
    - target_errors: refusals that ran nothing (wrong host, pin, etc.).
    """
    switches: dict[str, int] = {}
    rollbacks = {"total": 0, "ok": 0, "failed": 0}
    applied = 0
    first_try = 0
    failed_before_apply = 0
    degraded_total = 0
    by_rollback = 0
    by_switch = 0
    recovery_s: list[float] = []
    target_errors: dict[str, int] = {}

    pending_failures: dict[tuple[str, str], int] = {}
    seen_failed_jobs: set[str] = set()
    open_incidents: dict[tuple[str, str], float | None] = {}

    ordered = sorted(
        enumerate(events),
        key=lambda pair: (str(pair[1].get("ts") or ""), pair[0]),
    )
    for _, event in ordered:
        tool = event.get("tool")
        status = event.get("status")
        key = _system_key(event)
        ts = _parse_ts(event.get("ts"))

        if isinstance(status, str) and status in TARGET_ERROR_STATUSES:
            target_errors[status] = target_errors.get(status, 0) + 1
            continue

        if _is_failed_attempt(event):
            job_id = event.get("job_id")
            if isinstance(job_id, str) and job_id:
                if job_id in seen_failed_jobs:
                    continue
                seen_failed_jobs.add(job_id)
            pending_failures[key] = pending_failures.get(key, 0) + 1

        if tool == "switch":
            name = str(status) if status is not None else "error"
            switches[name] = switches.get(name, 0) + 1
            if status in _APPLIED_SWITCH_STATUSES:
                applied += 1
                before = pending_failures.pop(key, 0)
                failed_before_apply += before
                if before == 0:
                    first_try += 1
            if status == "ok" and key in open_incidents:
                started = open_incidents.pop(key)
                by_switch += 1
                if started is not None and ts is not None:
                    recovery_s.append(ts - started)
            if status == "degraded":
                degraded_total += 1
                open_incidents.setdefault(key, ts)

        elif tool == "generations" and event.get("action") == "rollback":
            rollbacks["total"] += 1
            if status == "ok":
                rollbacks["ok"] += 1
                if key in open_incidents:
                    started = open_incidents.pop(key)
                    by_rollback += 1
                    if started is not None and ts is not None:
                        recovery_s.append(ts - started)
            else:
                rollbacks["failed"] += 1

    recovery: dict[str, Any] = {"count": len(recovery_s)}
    if recovery_s:
        recovery["median_s"] = round(statistics.median(recovery_s), 1)
        recovery["max_s"] = round(max(recovery_s), 1)

    return {
        "switches": {"total": sum(switches.values()), **dict(sorted(switches.items()))},
        "applied": {
            "total": applied,
            "first_try": first_try,
            "failed_attempts_before": failed_before_apply,
        },
        "degraded": {
            "total": degraded_total,
            "recovered_by_rollback": by_rollback,
            "recovered_by_switch": by_switch,
            "unresolved": len(open_incidents),
            "recovery": recovery,
        },
        "rollbacks": rollbacks,
        "target_errors": dict(sorted(target_errors.items())),
    }


def summarize(events: list[dict[str, Any]]) -> dict[str, Any]:
    by_tool: dict[str, dict[str, Any]] = {}
    job_bytes: dict[tuple[str, str], dict[str, Any]] = {}
    total_raw = 0
    total_returned = 0
    accounted = 0
    ok = 0
    failed = 0
    running = 0
    other: dict[str, int] = {}
    errors = 0
    first_ts: str | None = None
    last_ts: str | None = None

    for event in events:
        tool = str(event.get("tool") or "unknown")
        ts = event.get("ts")
        if isinstance(ts, str) and ts:
            if first_ts is None or ts < first_ts:
                first_ts = ts
            if last_ts is None or ts > last_ts:
                last_ts = ts
        bucket = by_tool.setdefault(
            tool,
            {
                "calls": 0,
                "ok": 0,
                "failed": 0,
                "running": 0,
                "other": {},
                "errors": 0,
                "duration_ms_total": 0.0,
                "raw_bytes": 0,
                "returned_bytes": 0,
                "bytes_saved": 0,
                "accounted_calls": 0,
            },
        )
        bucket["calls"] += 1
        duration = event.get("duration_ms")
        if isinstance(duration, (int, float)):
            bucket["duration_ms_total"] += float(duration)

        if event.get("error"):
            bucket["errors"] += 1
            errors += 1
        status = event.get("status")
        if status == "ok":
            bucket["ok"] += 1
            ok += 1
        elif status == "failed":
            bucket["failed"] += 1
            failed += 1
        elif status == "running":
            bucket["running"] += 1
            running += 1
        elif status is not None:
            name = str(status)
            bucket["other"][name] = bucket["other"].get(name, 0) + 1
            other[name] = other.get(name, 0) + 1

        raw = event.get("raw_bytes")
        returned = event.get("returned_bytes")
        params = event.get("params")
        jid = event.get("job_id") or (
            params.get("job_id") if isinstance(params, Mapping) else None
        )
        if isinstance(jid, str) and jid:
            jentry = job_bytes.setdefault(
                (tool, jid), {"raw": None, "returned": 0, "calls": 0}
            )
            if isinstance(raw, int) and jentry["raw"] is None:
                jentry["raw"] = raw
            if isinstance(returned, int):
                jentry["returned"] += returned
                jentry["calls"] += 1
        elif isinstance(raw, int) and isinstance(returned, int):
            bucket["raw_bytes"] += raw
            bucket["returned_bytes"] += returned
            saved = event.get("bytes_saved")
            bucket["bytes_saved"] += (
                int(saved) if isinstance(saved, int) else raw - returned
            )
            bucket["accounted_calls"] += 1
            total_raw += raw
            total_returned += returned
            accounted += 1

    for (tool, _jid), jentry in job_bytes.items():
        jraw = jentry["raw"]
        jret = jentry["returned"]
        jcalls = jentry["calls"]
        if isinstance(jraw, int) and jcalls > 0:
            bucket = by_tool[tool]
            bucket["raw_bytes"] += jraw
            bucket["returned_bytes"] += jret
            bucket["bytes_saved"] += jraw - jret
            bucket["accounted_calls"] += jcalls
            total_raw += jraw
            total_returned += jret
            accounted += jcalls

    tools_out: dict[str, Any] = {}
    for tool, bucket in sorted(by_tool.items()):
        calls = bucket["calls"]
        entry = {
            "calls": calls,
            "ok": bucket["ok"],
            "failed": bucket["failed"],
            "running": bucket["running"],
            "other": dict(sorted(bucket["other"].items())),
            "errors": bucket["errors"],
            "avg_duration_ms": (
                round(bucket["duration_ms_total"] / calls, 1) if calls else 0.0
            ),
        }
        if bucket["accounted_calls"]:
            entry["raw_bytes"] = bucket["raw_bytes"]
            entry["returned_bytes"] = bucket["returned_bytes"]
            entry["bytes_saved"] = bucket["bytes_saved"]
        tools_out[tool] = entry

    return {
        "events": len(events),
        "ok": ok,
        "failed": failed,
        "running": running,
        "other": dict(sorted(other.items())),
        "errors": errors,
        "raw_bytes": total_raw,
        "returned_bytes": total_returned,
        "bytes_saved": total_raw - total_returned if accounted else 0,
        "accounted_calls": accounted,
        "by_tool": tools_out,
        "outcomes": outcomes(events),
        "first_ts": first_ts,
        "last_ts": last_ts,
    }


def _format_counts(counts: Mapping[str, int]) -> str:
    return ", ".join(f"{name}={count}" for name, count in counts.items())


def _format_outcomes(result: Mapping[str, Any]) -> list[str]:
    if not result:
        return []
    switches = dict(result["switches"])
    total = switches.pop("total")
    applied = result["applied"]
    degraded = result["degraded"]
    rollbacks = result["rollbacks"]
    lines = ["outcomes:"]
    switch_line = f"  switches: {total}"
    if switches:
        switch_line += f" ({_format_counts(switches)})"
    lines.append(switch_line)
    lines.append(
        f"  applied: {applied['total']}  first try: {applied['first_try']}  "
        f"failed attempts before apply: {applied['failed_attempts_before']}"
    )
    degraded_line = (
        f"  degraded: {degraded['total']}  "
        f"recovered: rollback={degraded['recovered_by_rollback']} "
        f"switch={degraded['recovered_by_switch']}  "
        f"unresolved: {degraded['unresolved']}"
    )
    recovery = degraded["recovery"]
    if recovery.get("count"):
        degraded_line += (
            f"  recovery median={recovery['median_s']}s max={recovery['max_s']}s"
        )
    lines.append(degraded_line)
    lines.append(
        f"  rollbacks: {rollbacks['total']} "
        f"(ok={rollbacks['ok']}, failed={rollbacks['failed']})"
    )
    if result["target_errors"]:
        lines.append("  target errors: " + _format_counts(result["target_errors"]))
    return lines


def format_summary(summary: Mapping[str, Any], *, path: Path) -> str:
    lines = [
        f"usage log: {path}",
        f"events: {summary['events']}  ok: {summary['ok']}  "
        f"failed: {summary['failed']}  running: {summary['running']}  "
        f"errors: {summary['errors']}",
    ]
    lines.extend(_format_outcomes(summary.get("outcomes") or {}))
    if summary.get("other"):
        lines.append("other statuses: " + _format_counts(summary["other"]))
    first_ts = summary.get("first_ts")
    last_ts = summary.get("last_ts")
    if first_ts and last_ts:
        lines.append(f"span: {first_ts} .. {last_ts}")
    if summary.get("accounted_calls"):
        lines.append(
            f"bytes: raw={summary['raw_bytes']}  returned={summary['returned_bytes']}  "
            f"saved={summary['bytes_saved']}  (over {summary['accounted_calls']} calls)"
        )
    by_tool = summary.get("by_tool") or {}
    if by_tool:
        lines.append("by tool:")
        for tool, entry in by_tool.items():
            parts = [
                f"  {tool}: calls={entry['calls']}",
                f"ok={entry['ok']}",
                f"failed={entry['failed']}",
            ]
            if entry["running"]:
                parts.append(f"running={entry['running']}")
            if entry["other"]:
                parts.append(f"other=({_format_counts(entry['other'])})")
            parts.append(f"avg_ms={entry['avg_duration_ms']}")
            if "bytes_saved" in entry:
                parts.append(f"saved={entry['bytes_saved']}")
            lines.append("  ".join(parts))
    else:
        lines.append("no events yet")
    return "\n".join(lines) + "\n"
