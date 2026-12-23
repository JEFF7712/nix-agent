---
name: nix-agent
description: Operate on this machine's NixOS or Home Manager configuration with the nix-agent MCP tools (build, diff, switch, generations, eval_config, locate_option, check). Use when changing packages, options, or modules; diagnosing a failed build or switch; rolling back a generation; or asking what the live config currently resolves to.
---

# nix-agent

Seven MCP tools for this machine's NixOS / Home Manager config. They do not
edit files: use your own file tools for `.nix` edits, the flake's formatter
(`nix fmt`) for formatting, and `mcp-nixos` for package and option discovery.
Every result echoes `resolved_target` and the exact `command` it ran.

## What the tools add over shell

- `switch`: activation through `sudo -n`, narrowed to the pinned flake.
  Records `rollback_generation` before activating. `summary.health` compares
  failed units before and after, so `status: "degraded"` means this switch
  broke units (`newly_failed`, with journal tails), not that they were
  already broken. `summary.warnings` holds activation warnings; healthy units
  alone do not mean activation was clean.
- `build`: a background job that survives MCP disconnects and host timeouts.
  Poll `build(job_id=..., log_offset=...)`, then pass `store_path` to
  `diff(store_path=...)` instead of rebuilding.
- `diff`: package changes vs the running closure. Empty `packages` means no
  package changes, not identical closures.
- `generations`: `list`, or `rollback` with `generation=<rollback_generation>`.
  Bare rollback is previous-only, wrong if anything else switched since.
- `eval_config`: the merged value after all modules; pass a list to batch.
  Large values come back `truncated` with a hint; query a narrower child.
- `locate_option`: which files declare and define an option.
- `check`: `lint` (statix + deadnix), `dry-build`, `dry-activate`.

Use shell where it is the better tool: remote deploys (privileged tools
reject remote refs), formatting, anything these do not cover. Repository
gates and fleet orchestrators (drain, readiness, uncordon) stay
authoritative; `switch` is local activation only.

## Policy

- Default is apply for local activation: after a change, show `diff()` in
  your reply and switch unless the user asked only to preview or check. The
  install granted unprompted activation; do not re-ask for confirmation.
- On `degraded`, report `summary.health` and roll back to
  `rollback_generation` unless the user asked to keep those units failed.
- Lint, dry-build, and diff are judgment calls, not gates.
  `switch(validate=True)` dry-builds first; `preflight_failed` activated
  nothing.
- Never write secret payloads into config; edit sops-nix/agenix references.
- The flake pin (`$NIX_AGENT_FLAKE`) prevents wrong-target mistakes. It is
  not a security boundary.

## Gotchas

- **`mode`:** integrated Home Manager (a NixOS module with
  `home-manager.users.*`) keeps the default `mode="nixos"` and switches the
  whole system. Only a standalone HM flake (`homeConfigurations`, applied
  with `home-manager switch`) takes `mode="home-manager"`. When both exist,
  the standalone flake is often stale; confirm which is live first.
- **Wrong host:** `unknown_host` lists the flake's `hosts`. Pass an explicit
  `flake_uri` (`/path#host`) instead of retrying.
- **Early exits** (`unknown_host`, `unknown_generation`, `target_locked`,
  `remote_ref_rejected`) ran no command. A `privilege` field means sudo
  auth failed, not Nix.
- **Failures:** `first_error`, `error_detail` (file:line:column), and
  `failed_derivation.log_tail` usually suffice; full logs are at `log_paths`.
- **Remote hosts:** `diff` compares against this machine's running closure.
  For a remote deploy, record the remote `/run/current-system` and failed
  units as your baseline and rollback target, and verify afterwards
  yourself; there is no MCP rollback or health envelope.

New config repo: `/nix-agent-init` runs `nix-agent inspect-flake` and writes
an agent map.
