# Changelog

## v0.16.0 - 2026-12-23

- `nix-agent usage` reports outcomes per machine: switches by status,
  failed build/check/diff/switch attempts before each applied change,
  degraded switches with recovery by rollback or switch and time to
  recovery, and refusals that ran no command. Per-tool stats remain as
  diagnostics.
- Removed `nix-agent usage --compare-shell` and the per-client call counts.
  They measured adoption (MCP calls vs shell), not whether changes landed
  safely.
- Cut the companion skill to what the tools add over shell, policy, and
  gotchas. It no longer tells agents to prefer MCP over shell. The remote
  activation recipe moved to `docs/usage.md`.

## v0.15.0 - 2026-11-17

- `eval_config` evaluates multi-attribute batches in a single `nix eval --apply`
  call (including integrated Home Manager attribute rewrites and missing-attr
  checks), falling back per attribute only on evaluation errors or functions.
- `extract_first_error` skips non-fatal `error (ignored):` diagnostics (such as
  SQLite eval-cache lock warnings) so the underlying Nix error is surfaced.
- `diff(flake_uri?, mode?, store_path?, against?)` can reuse an already-built
  `store_path` from `build()` without re-evaluating the flake, compare against
  an explicit `against` baseline closure, and credits suppressed `nix build`
  output in usage-log `raw_bytes`.
- `generations(action="list")` and `check("lint")` omit duplicate raw `output`
  on clean parses; `generations(action="list")` defaults to `limit=20` newest
  entries (always retaining `current`; pass `limit=None` for all).
- `resolve_binary` falls back to standard NixOS/Nix user and system profile
  `bin` directories when an MCP host spawns `nix-agent` with a stripped `PATH`.
- Usage logging records `version` and `server_pid`, normalizes parent process
  agent names (`codex`, `claude-code`, `opencode`, `cursor`), groups async
  `build` byte accounting by `job_id` without double-counting repeated
  completion polls, and prunes completed job/operation log directories older
  than 7 days.

## v0.14.1 - 2026-11-09

- Fix `nix run github:JEFF7712/nix-agent` failing in the package check
  phase: a distribution test still read the retired GitHub Actions
  workflow.

## v0.14.0 - 2026-10-22

- `diff` no longer returns the nvd text twice next to the parsed
  `packages`. A parsed diff returns `packages` plus `closure_size`; the raw
  text appears as `diff` only when it does not parse.
- `nix-agent usage` counts only `failed` as a failure, reports `running`
  polls separately, and breaks out early exits such as `unknown_host`.
  Usage events record the build `job_id`.
- `build(job_id=..., log_offset=...)` returns only stderr written after the
  previous poll's `log_offset`. Finished jobs no longer repeat their log
  tail as `log_tail` next to `output`.
- `eval_config` strips a leading `config.` or
  `nixosConfigurations.<host>.config.` from attrs instead of evaluating
  `config.config.…`, and uses the embedded host when `flake_uri` names none.

## v0.13.0 - 2026-10-14

- **Build API change:** `build(flake_uri?, mode?)` now starts a persistent
  background job and returns `job_id` promptly. Poll `build(job_id=...)`
  for bounded live log tails and completion, including `store_path` on
  success and structured builder diagnostics on failure. Running jobs
  survive MCP disconnects and server process restarts; concurrent starts
  for the same target reuse the running job.
- **Evaluation status change:** mixed `eval_config` batches now return
  `partial`, with `succeeded_count`, `failed_count`, and the first available
  `first_error`. Successful attributes remain available in `results`.
  Text fallback and truncated values include guidance to request narrower
  leaf attributes.
- Successful build/check responses return a short output tail with
  `log_truncated` and private `log_paths` to complete local logs. Failed
  calls retain capped diagnostics. Command timeouts preserve partial output.
- Switch summaries expose a bounded, deduplicated `warnings` list from
  recognized log messages, separately from systemd health.
- Workflow guidance checks tool availability, respects repository gates
  and fleet deployment, documents remote activation and rollback
  bookkeeping, and explains empty package diffs. A reusable session
  feedback prompt records version, dates, and availability evidence;
  local reports stay outside version control and package inputs.
- Nix site checks use the canonical npm lockfile and run npm validation
  offline with lockfile-pinned dependencies.

## v0.12.0 - 2026-10-02

- Usage events now record the calling `client` (from `NIX_AGENT_CLIENT`,
  else inferred: opencode / claude-code / codex / cursor / parent process),
  `host`, `cwd`, `session`, the full sanitized request `params`, and
  outcome details (`command` / `op`, `first_error`, `error_message`,
  `failed_drv`, `output_bytes`, truncation flag). `nix-agent usage`
  groups by client with a time span.
- `nix-agent usage --compare-shell` scans interactive shell histories
  (fish, bash, zsh) for direct nix commands and reports MCP tool calls
  vs shell commands with an MCP share, for measuring adoption vs
  shell bypass.
- Examples enable the usage log by default (`NIX_AGENT_USAGE_LOG=1`),
  and the NixOS module grew `programs.nix-agent.usageLog.enable` to set
  it on the wrapped binary.
- The companion skill maps shell commands to their MCP tool (`nixos-rebuild`
  switch to `switch()`, `nix eval` to `eval_config()`, ...),
  with a prefer-MCP hard rule.

## v0.11.0 - 2026-08-22

- First rebuild is `sudo -n` when NOPASSWD already matches; otherwise
  `nix-agent bootstrap-rebuild` (and the installer) stop with one TTY
  command instead of hanging on a password prompt.
- Cursor CLI and Codex have explicit high-trust allowlists
  (`Mcp(nix-agent, …)` / `default_tools_approval_mode = "approve"`).
- CI evaluates the NixOS module's sudoers (`checks.nixos-module`):
  narrowed flake refs, rollback, switch-generation, profile
  `switch-to-configuration`; no `--flake *` and no store-path wildcard.

## v0.10.0 - 2026-08-22

- The documented default is high trust: unprompted `switch` /
  `generations` and narrowed passwordless sudo for this machine's flake.
  Lower trust (host prompts, sudo password) is an opt-down; apply it
  only if the user asked. The Nix option
  `privilegedAutomation.enable` still defaults to false so existing
  configs do not grow sudoers without an explicit user.
- Privileged argv uses `sudo -n` so a missing NOPASSWD rule fails
  immediately with `privilege` instead of hanging on a password prompt.
- When the hostname attr is missing, tools fall back to a unique flake host
  (or a unique prefix/suffix match) and otherwise return `unknown_host`
  with the available names. Explicit `flake_uri#attr` is never rewritten.
- `locate_option` and `eval_config` retry NixOS-mode queries under
  `home-manager.users.<user>.…` when the unprefixed attr is not an option.
- Privileged ops accept `.` / `./` by resolving them to `$NIX_AGENT_FLAKE`
  when the pin is set.
- `switch` returns `status: "degraded"` (with a rollback hint) when
  activation succeeded but systemd units newly failed. The workflow
  default is apply: switch after `diff()` unless the user asked only to
  preview or check. On `degraded`, roll back unless the user asked to
  leave those units failed.

## v0.9.1 - 2026-08-12

- Stop putting `raw_bytes` / `returned_bytes` on MCP tool envelopes.
  Byte accounting stays in the usage log (`NIX_AGENT_USAGE_LOG=1`,
  `nix-agent usage`).

## v0.9.0 - 2026-08-12

- Privileged `switch` / `check("dry-activate")` reject remote flake refs
  and honor `$NIX_AGENT_FLAKE` / `$NIX_AGENT_HM_FLAKE` as an anti-footgun;
  sudoers narrow to `--flake <flake_dir>*` instead of a wildcard flake ref.
- `generations(action="rollback", generation=...)` consumes the recorded
  `rollback_generation` (id, profile path, or store realpath). Bare
  rollback remains previous-generation only. NixOS list entries include
  `path`. Targeted NixOS rollback uses `nix-env --switch-generation` then
  the profile `switch-to-configuration`, never a store-path binary.
- Installer default Claude Code allow list is build/diff/eval/locate/check
  only. Unprompted `switch` / `generations` is a separate ask (default no),
  distinct from passwordless sudo.
- NixOS module: `programs.nix-agent.flake` wraps `NIX_AGENT_FLAKE` into the
  binary; `programs.nix-agent.privilegedAutomation` emits the narrowed
  sudoers. `NIX_AGENT_ALLOW_REMOTE` is documented for humans only.
- Batched `eval_config` is `failed` when every attr failed.
  `locate_option` is documented as the which-file tool (24 KB → 20 KB on
  `environment.systemPackages`), not a firehose cap. nix-darwin is out of
  scope. `inspect-flake` HM classification of `"unknown"` stays
  inconclusive in the init skill.

## v0.8.1 - 2026-08-10

- Add an opt-in local JSONL usage log for MCP tool calls (tool, duration,
  status, byte accounting, target) under `$XDG_STATE_HOME/nix-agent/usage.jsonl`,
  with `nix-agent usage` to summarize. Enable with `NIX_AGENT_USAGE_LOG=1`.

## v0.8.0 - 2026-07-12

- Trim the runtime tool surface from nine tools to seven, split into two
  tiers: an operational core (`build`, `diff`, `switch`, `generations`) and
  config introspection (`eval_config`, `locate_option`, `check`).
- Remove the `format` tool. Format edited files with the flake's own
  formatter (`nix fmt` / `nixfmt`) via the host's shell; the wrapper still
  bundles `nixfmt` for that step.
- Remove `inspect_flake` from the MCP surface. Onboarding now runs it as the
  `nix-agent inspect-flake [flake_uri]` CLI subcommand, which the
  `nix-agent-init` skill drives.
- Drop the `flake` level from `check`; the ladder is now `lint` ->
  `dry-build` -> `dry-activate`. Use `dry-build` for cheap eval/build
  validation.

## v0.7.2 - 2026-07-07

- Add a CI matrix with separate plain Python tests and `nix flake check --system x86_64-linux`.
- Add an MCP stdio smoke test that starts `nix-agent` and lists tools through the protocol.
- Add public tool envelope schema snapshots for representative response shapes.
- Make command timeout configurable with `NIX_AGENT_COMMAND_TIMEOUT`.
- Add this changelog for release history.

## v0.7.1 - 2026-07-07

- Make package imports lazy so parser and runner tests do not require FastMCP.
- Add subprocess timeouts to prevent long Nix commands from hanging indefinitely.
- Make the Nix dev shell and flake checks run pytest without mutating user site-packages.
- Sync install and testing docs for the current tool surface.
