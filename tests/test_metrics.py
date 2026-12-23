import json

import pytest

from nix_agent import metrics
from nix_agent.server import instrument


def test_enabled_defaults_off(monkeypatch):
    monkeypatch.delenv(metrics.ENABLED_ENV, raising=False)
    assert metrics.enabled() is False


@pytest.mark.parametrize("value", ["1", "true", "YES", "on"])
def test_enabled_truthy(monkeypatch, value):
    monkeypatch.setenv(metrics.ENABLED_ENV, value)
    assert metrics.enabled() is True


@pytest.mark.parametrize("value", ["0", "false", "OFF", "no", "", "maybe"])
def test_enabled_falsey(monkeypatch, value):
    monkeypatch.setenv(metrics.ENABLED_ENV, value)
    assert metrics.enabled() is False


def test_log_path_respects_xdg_and_override(monkeypatch, tmp_path):
    monkeypatch.setenv("XDG_STATE_HOME", str(tmp_path / "state"))
    monkeypatch.delenv(metrics.PATH_ENV, raising=False)
    assert metrics.log_path() == tmp_path / "state" / "nix-agent" / "usage.jsonl"

    override = tmp_path / "custom.jsonl"
    monkeypatch.setenv(metrics.PATH_ENV, str(override))
    assert metrics.log_path() == override


def test_record_appends_jsonl(monkeypatch, tmp_path):
    path = tmp_path / "usage.jsonl"
    monkeypatch.setenv(metrics.PATH_ENV, str(path))
    monkeypatch.setenv(metrics.ENABLED_ENV, "1")

    metrics.record_call(
        tool="diff",
        duration_ms=12.34,
        response={
            "status": "ok",
            "resolved_target": "/home/rupan/nixos#laptop",
            "raw_bytes": 1000,
            "returned_bytes": 400,
        },
        kwargs={"mode": "nixos", "flake_uri": "/home/rupan/nixos"},
    )

    events = metrics.load_events(path)
    assert len(events) == 1
    event = events[0]
    assert event["tool"] == "diff"
    assert event["status"] == "ok"
    assert event["duration_ms"] == 12.3
    assert event["bytes_saved"] == 600
    assert event["mode"] == "nixos"
    assert event["flake_uri"] == "/home/rupan/nixos"
    assert "ts" in event


def test_record_disabled_is_noop(monkeypatch, tmp_path):
    path = tmp_path / "usage.jsonl"
    monkeypatch.setenv(metrics.PATH_ENV, str(path))
    monkeypatch.delenv(metrics.ENABLED_ENV, raising=False)
    metrics.record_call(tool="build", duration_ms=1.0, response={"status": "ok"})
    assert not path.exists()


def test_record_swallows_oserror(monkeypatch, tmp_path):
    blocked = tmp_path / "blocked"
    blocked.write_text("not a dir")
    monkeypatch.setenv(metrics.PATH_ENV, str(blocked / "usage.jsonl"))
    monkeypatch.setenv(metrics.ENABLED_ENV, "1")
    metrics.record({"tool": "check", "duration_ms": 1})  # must not raise


def test_summarize_and_format(tmp_path):
    path = tmp_path / "usage.jsonl"
    path.write_text(
        "\n".join(
            [
                json.dumps(
                    {
                        "tool": "eval_config",
                        "status": "ok",
                        "duration_ms": 10,
                        "raw_bytes": 100,
                        "returned_bytes": 40,
                        "bytes_saved": 60,
                    }
                ),
                json.dumps(
                    {
                        "tool": "eval_config",
                        "status": "failed",
                        "duration_ms": 20,
                        "raw_bytes": 50,
                        "returned_bytes": 50,
                        "bytes_saved": 0,
                    }
                ),
                json.dumps(
                    {"tool": "switch", "error": "RuntimeError", "duration_ms": 5}
                ),
                json.dumps({"tool": "build", "status": "running", "duration_ms": 1}),
                json.dumps(
                    {"tool": "eval_config", "status": "unknown_host", "duration_ms": 1}
                ),
                "not-json",
            ]
        )
        + "\n"
    )
    summary = metrics.summarize(metrics.load_events(path))
    assert summary["events"] == 5
    assert summary["ok"] == 1
    assert summary["failed"] == 1
    assert summary["running"] == 1
    assert summary["other"] == {"unknown_host": 1}
    assert summary["by_tool"]["build"]["failed"] == 0
    assert summary["by_tool"]["eval_config"]["other"] == {"unknown_host": 1}
    assert summary["errors"] == 1
    assert summary["bytes_saved"] == 60
    assert summary["by_tool"]["eval_config"]["calls"] == 3
    assert summary["by_tool"]["eval_config"]["avg_duration_ms"] == round(31 / 3, 1)

    text = metrics.format_summary(summary, path=path)
    assert str(path) in text
    assert "eval_config" in text
    assert "saved=60" in text


def test_instrument_records_success_and_error(monkeypatch, tmp_path):
    path = tmp_path / "usage.jsonl"
    monkeypatch.setenv(metrics.PATH_ENV, str(path))
    monkeypatch.setenv(metrics.ENABLED_ENV, "1")

    def ok_tool(*, mode: str = "nixos") -> dict:
        return {
            "status": "ok",
            "resolved_target": "t",
            "raw_bytes": 10,
            "returned_bytes": 4,
        }

    wrapped = instrument("check", ok_tool)
    returned = wrapped(mode="nixos")
    assert returned["status"] == "ok"
    assert "raw_bytes" not in returned
    assert "returned_bytes" not in returned

    def boom() -> dict:
        raise ValueError("nope")

    with pytest.raises(ValueError):
        instrument("build", boom)()

    events = metrics.load_events(path)
    assert len(events) == 2
    assert events[0]["tool"] == "check"
    assert events[0]["status"] == "ok"
    assert events[0]["mode"] == "nixos"
    assert events[0]["raw_bytes"] == 10
    assert events[0]["returned_bytes"] == 4
    assert events[0]["bytes_saved"] == 6
    assert events[1]["tool"] == "build"
    assert events[1]["error"] == "ValueError"


def test_instrument_strips_accounting_when_log_disabled(monkeypatch):
    monkeypatch.delenv(metrics.ENABLED_ENV, raising=False)

    def ok_tool() -> dict:
        return {"status": "ok", "raw_bytes": 10, "returned_bytes": 4}

    returned = instrument("diff", ok_tool)()
    assert returned == {"status": "ok"}


def test_attr_summary_in_event():
    event = metrics.event_from_call(
        tool="eval_config",
        duration_ms=1,
        response={"status": "ok"},
        error=None,
        kwargs={"attr": ["a", "b"]},
    )
    assert event["attr"] == {"count": 2, "attrs": ["a", "b"]}


def test_detect_client_override_and_inference(monkeypatch):
    monkeypatch.setenv(metrics.CLIENT_ENV, "my-agent")
    assert metrics.detect_client() == "my-agent"

    monkeypatch.delenv(metrics.CLIENT_ENV)
    for key in (
        "OPENCODE",
        "OPENCODE_PID",
        "CLAUDECODE",
        "CLAUDE_CODE_ENTRYPOINT",
        "CODEX_HOME",
        "CURSOR_TEST",
    ):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("OPENCODE", "1")
    assert metrics.detect_client() == "opencode"

    monkeypatch.delenv("OPENCODE")
    monkeypatch.setenv("CLAUDECODE", "1")
    assert metrics.detect_client() == "claude-code"


def test_event_carries_context_and_outcome(monkeypatch):
    monkeypatch.delenv(metrics.CLIENT_ENV, raising=False)
    event = metrics.event_from_call(
        tool="switch",
        duration_ms=2.5,
        response={
            "status": "failed",
            "resolved_target": "flake#host",
            "raw_bytes": 100,
            "returned_bytes": 60,
            "command": ["nixos-rebuild", "switch", "--flake", "flake#host"],
            "first_error": "error: boom",
            "failed_derivation": {"drv": "/nix/store/x.drv", "log_tail": "x"},
            "output": "error: boom",
        },
        error=None,
        kwargs={"mode": "nixos", "validate": True},
    )
    assert event["client"]
    assert event["host"]
    assert event["cwd"]
    assert event["command"] == ["nixos-rebuild", "switch", "--flake", "flake#host"]
    assert event["op"] == "nixos-rebuild switch --flake"
    assert event["first_error"] == "error: boom"
    assert event["failed_drv"] == "/nix/store/x.drv"
    assert event["output_bytes"] == len(b"error: boom")
    assert event["params"] == {"mode": "nixos", "validate": True}
    assert event["bytes_saved"] == 40


def test_summarize_reports_time_span():
    events = [
        {
            "tool": "diff",
            "status": "ok",
            "client": "codex",
            "ts": "2026-01-02T00:00:00Z",
        },
        {
            "tool": "diff",
            "status": "ok",
            "client": "codex",
            "ts": "2026-01-03T00:00:00Z",
        },
        {
            "tool": "build",
            "status": "ok",
            "client": "opencode",
            "ts": "2026-01-01T00:00:00Z",
        },
    ]
    summary = metrics.summarize(events)
    assert summary["first_ts"] == "2026-01-01T00:00:00Z"
    assert summary["last_ts"] == "2026-01-03T00:00:00Z"


def test_usage_cli(monkeypatch, tmp_path, capsys):
    path = tmp_path / "usage.jsonl"
    path.write_text(
        json.dumps(
            {
                "tool": "diff",
                "status": "ok",
                "duration_ms": 3,
                "raw_bytes": 8,
                "returned_bytes": 2,
                "bytes_saved": 6,
            }
        )
        + "\n"
    )
    monkeypatch.setattr(
        "sys.argv",
        ["nix-agent", "usage", "--path", str(path), "--json"],
    )
    from nix_agent.__main__ import main

    main()
    payload = json.loads(capsys.readouterr().out)
    assert payload["events"] == 1
    assert payload["path"] == str(path)
    assert payload["by_tool"]["diff"]["bytes_saved"] == 6


def test_event_records_build_job_id():
    event = metrics.event_from_call(
        tool="build",
        duration_ms=1.0,
        response={"status": "running", "job_id": "a" * 32},
        error=None,
        kwargs={"mode": "nixos"},
    )
    assert event["job_id"] == "a" * 32
    assert "version" in event
    assert isinstance(event["server_pid"], int)


def test_summarize_groups_build_job_bytes_without_double_counting_raw():
    jid = "b" * 32
    events = [
        {
            "tool": "build",
            "status": "running",
            "job_id": jid,
            "duration_ms": 5,
            "returned_bytes": 600,
        },
        {
            "tool": "build",
            "status": "running",
            "job_id": jid,
            "duration_ms": 5,
            "returned_bytes": 2000,
        },
        {
            "tool": "build",
            "status": "ok",
            "job_id": jid,
            "duration_ms": 10,
            "raw_bytes": 50000,
            "returned_bytes": 3000,
        },
        # Duplicate poll of already-finished job must not double-count raw_bytes
        {
            "tool": "build",
            "status": "ok",
            "job_id": jid,
            "duration_ms": 2,
            "raw_bytes": 50000,
            "returned_bytes": 3000,
        },
    ]
    summary = metrics.summarize(events)
    assert summary["raw_bytes"] == 50000
    assert summary["returned_bytes"] == 8600
    assert summary["bytes_saved"] == 41400
    assert summary["accounted_calls"] == 4
    assert summary["by_tool"]["build"]["raw_bytes"] == 50000
    assert summary["by_tool"]["build"]["returned_bytes"] == 8600
    assert summary["by_tool"]["build"]["bytes_saved"] == 41400


def test_detect_client_normalizes_parent_comm(monkeypatch):
    for key in (
        metrics.CLIENT_ENV,
        "OPENCODE",
        "OPENCODE_PID",
        "CLAUDECODE",
        "CLAUDE_CODE_ENTRYPOINT",
        "CODEX_HOME",
    ):
        monkeypatch.delenv(key, raising=False)
    for key in list(metrics.os.environ):
        if key.startswith(("CODEX_", "CURSOR_", "ANTIGRAVITY_")):
            monkeypatch.delenv(key, raising=False)
    monkeypatch.setattr(metrics, "_parent_comm", lambda: "codex")
    assert metrics.detect_client() == "codex"
    monkeypatch.setattr(metrics, "_parent_comm", lambda: "custom-shell")
    assert metrics.detect_client() == "proc:custom-shell"


def _ev(ts, tool, status, **extra):
    return {
        "ts": f"2026-01-01T00:{ts}Z",
        "tool": tool,
        "status": status,
        "host": "laptop",
        **extra,
    }


def test_outcomes_count_failed_attempts_before_apply():
    events = [
        _ev("00:00", "check", "failed", level="dry-build"),
        _ev("01:00", "check", "ok", level="lint"),
        _ev("01:30", "check", "failed", level="lint"),
        _ev("02:00", "build", "failed", job_id="j1"),
        _ev("02:05", "build", "failed", job_id="j1"),
        _ev("03:00", "switch", "preflight_failed"),
        _ev("04:00", "switch", "ok"),
        _ev("05:00", "switch", "ok"),
    ]
    result = metrics.outcomes(events)
    assert result["switches"] == {"total": 3, "ok": 2, "preflight_failed": 1}
    assert result["applied"] == {
        "total": 2,
        "first_try": 1,
        "failed_attempts_before": 3,
    }


def test_outcomes_track_degraded_recovery():
    events = [
        _ev("00:00", "switch", "degraded"),
        _ev("00:42", "generations", "ok", action="rollback"),
        _ev("10:00", "switch", "degraded"),
        _ev("12:00", "switch", "ok"),
        _ev("20:00", "switch", "degraded", mode="home-manager"),
        _ev("21:00", "generations", "ok", action="list"),
    ]
    degraded = metrics.outcomes(events)["degraded"]
    assert degraded["total"] == 3
    assert degraded["recovered_by_rollback"] == 1
    assert degraded["recovered_by_switch"] == 1
    assert degraded["unresolved"] == 1
    assert degraded["recovery"] == {"count": 2, "median_s": 81.0, "max_s": 120.0}


def test_outcomes_recovery_is_per_system():
    events = [
        _ev("00:00", "switch", "degraded"),
        {**_ev("01:00", "switch", "ok"), "host": "server"},
    ]
    assert metrics.outcomes(events)["degraded"]["unresolved"] == 1


def test_outcomes_count_target_errors_separately():
    events = [
        _ev("00:00", "switch", "target_locked"),
        _ev("01:00", "eval_config", "unknown_host"),
        _ev("02:00", "generations", "unknown_generation", action="rollback"),
        _ev("03:00", "generations", "failed", action="rollback"),
    ]
    result = metrics.outcomes(events)
    assert result["target_errors"] == {
        "target_locked": 1,
        "unknown_generation": 1,
        "unknown_host": 1,
    }
    assert result["switches"] == {"total": 0}
    assert result["rollbacks"] == {"total": 1, "ok": 0, "failed": 1}


def test_format_summary_leads_with_outcomes(tmp_path):
    summary = metrics.summarize(
        [_ev("00:00", "switch", "degraded"), _ev("00:30", "switch", "ok")]
    )
    text = metrics.format_summary(summary, path=tmp_path / "usage.jsonl")
    assert "switches: 2 (degraded=1, ok=1)" in text
    assert "recovered: rollback=0 switch=1" in text
    assert "recovery median=30.0s" in text
