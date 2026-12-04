import json
import re
from pathlib import Path

REPOSITORY_ROOT = Path(__file__).resolve().parents[1]
README = (REPOSITORY_ROOT / "README.md").read_text()
BANNER = (REPOSITORY_ROOT / "assets/banner.svg").read_text()
USAGE = (REPOSITORY_ROOT / "docs/usage.md").read_text()
INSTALL_PROMPT_COMPONENT = (
    REPOSITORY_ROOT / "site/components/InstallPrompt.tsx"
).read_text()

EXPECTED_TOOLS = {
    "build",
    "diff",
    "switch",
    "generations",
    "eval_config",
    "locate_option",
    "check",
}


def _readme_install_prompt() -> str:
    prompt_section = README.split("### Optional autonomous install\n", 1)[1].split(
        "\n## ", 1
    )[0]
    return re.search(
        r"^```\n(.+?)\n```$", prompt_section, re.MULTILINE | re.DOTALL
    ).group(1)


def _typescript_install_prompt() -> str:
    return re.search(
        r'export const INSTALL_PROMPT\s*=\s*"([^"]+)";',
        INSTALL_PROMPT_COMPONENT,
    ).group(1)


def _usage_section(title: str) -> str:
    return USAGE.split(f"## {title}", 1)[1].split("\n## ", 1)[0]


def _paragraph_containing(section: str, text: str) -> str:
    return next(paragraph for paragraph in section.split("\n\n") if text in paragraph)


def test_install_prompts_stay_in_sync_and_install_both_skills():
    readme_prompt = _readme_install_prompt()
    typescript_prompt = _typescript_install_prompt()

    assert readme_prompt == typescript_prompt
    assert "install the companion skills" in readme_prompt


def test_readme_banner_describes_both_configuration_types():
    banner = re.search(r'<img src="assets/banner\.png"[^>]+>', README).group(0)

    assert "NixOS" in banner
    assert "Home Manager" in banner


def test_svg_banner_covers_the_public_scope_and_exact_tool_surface():
    tool_line = re.search(r">(build .+ check)</text>", BANNER).group(1)
    documented_tools = set(tool_line.split(" · "))

    assert "NixOS and Home Manager" in BANNER
    assert documented_tools == EXPECTED_TOOLS
    assert "\u2014" not in BANNER


def test_usage_documents_runtime_dependencies_and_timeout_boundaries():
    what_you_get = _usage_section("What you get")
    wrapper = _paragraph_containing(what_you_get, "packaged wrapper")
    host = _paragraph_containing(what_you_get, "host must supply")
    timeout = _paragraph_containing(what_you_get, "`NIX_AGENT_COMMAND_TIMEOUT`")
    usage_log = _paragraph_containing(what_you_get, "Off by default")

    for tool in ("statix", "deadnix", "nixfmt", "nvd"):
        assert f"`{tool}`" in wrapper
        assert f"`{tool}`" not in host
    for command in (
        "Nix",
        "nixos-rebuild",
        "home-manager",
        "sudo",
        "systemctl",
        "journalctl",
    ):
        assert command in host
    assert "positive number of seconds" in timeout
    assert "30 minutes" in timeout
    assert "invalid or nonpositive" in timeout
    assert "falls back" in timeout
    assert "`NIX_AGENT_USAGE_LOG=1`" in usage_log
    assert "usage.jsonl" in what_you_get
    assert "nix-agent usage" in what_you_get


def test_usage_documents_output_caps_and_full_switch_log_escape_hatch():
    failure_envelopes = _usage_section("Basic workflow")
    runtime = _paragraph_containing(failure_envelopes, "`full_log=True`")
    command_logs = _paragraph_containing(
        failure_envelopes, "each stdout and stderr stream"
    )

    assert "64,000 Python characters" in command_logs
    assert "Successful `build` and `check`" in command_logs
    assert "2,000-character output tail" in command_logs
    assert "`log_paths`" in command_logs
    assert "`log_truncated`" in command_logs
    assert "2,000-character tail" in runtime
    assert "successful `switch`" in runtime
    assert "`full_log=True`" in runtime
    assert "64 KB" not in runtime


def test_usage_qualifies_inspection_as_best_effort_and_file_access_precisely():
    tool_surface = _usage_section("Tool surface")
    inspect_entry = re.sub(
        r"\s+", " ", _paragraph_containing(tool_surface, "inspect-flake [flake_uri]")
    )
    inspect_entry_lower = inspect_entry.lower()
    design_notes = _usage_section("Design notes")

    assert "not a runtime tool" in inspect_entry
    assert "flake-show fails" in inspect_entry
    assert '`null` or `"unknown"`' in inspect_entry
    assert "best-effort presence/absence heuristics" in inspect_entry
    assert "repository layout" in inspect_entry_lower
    assert "auto-import" in inspect_entry_lower
    assert "integrated home manager detection" in inspect_entry_lower
    assert "unreadable or unmatched files as absence" in inspect_entry
    assert "never guessed" not in inspect_entry
    assert "do no file editing or formatting" in design_notes
    assert "`nix-agent inspect-flake` CLI subcommand" in design_notes
    assert "`format`" not in USAGE
    assert "nix-agent does no file I/O" not in USAGE


def _default_permissions(install: str) -> dict:
    section = install.split("## 7. Configure host permissions", 1)[1]
    match = re.search(r"```json\n(.*?)\n```", section, re.DOTALL)
    return json.loads(match.group(1))["permissions"]


def test_agent_install_matches_current_tool_surface_and_sudo_needs():
    install = (REPOSITORY_ROOT / "docs/agent-install.md").read_text()
    privileged = (REPOSITORY_ROOT / "docs/privileged-automation.md").read_text()
    skill = (REPOSITORY_ROOT / "skills/nix-agent/SKILL.md").read_text()
    permissions = _default_permissions(install)
    default_allow = permissions["allow"]
    deny = permissions["deny"]

    assert "nine `nix-agent` MCP tools" not in install
    assert "all seven `nix-agent` MCP tools" in install
    assert "`nix-agent` writes to `/etc/nixos/**`" not in install
    assert "every build or switch will pause" not in install
    assert '`check("dry-activate")`, `build`, and `switch`' not in install
    assert "switch --rollback" in install
    assert "switch --rollback" in privileged
    assert "resolved store path" in install
    assert "resolved store path" in privileged
    assert "Standalone Home Manager" in privileged
    assert "preflight_failed" in USAGE
    assert "returns `commands`" in USAGE
    assert "statix and deadnix" in USAGE
    assert "usage-log diagnostics only" in USAGE
    assert "omit byte fields in the log" in USAGE
    assert "never produced command output omits" not in USAGE
    assert "$NIX_AGENT_HM_FLAKE" in USAGE
    assert "falling\nback to `$NIX_AGENT_FLAKE`" in USAGE
    assert "unknown_generation" in USAGE
    assert "unknown_host" in USAGE
    assert "target_locked" in USAGE
    assert "remote_ref_rejected" in USAGE
    assert "NIX_AGENT_ALLOW_REMOTE" in privileged
    assert "NIX_AGENT_ALLOW_REMOTE" not in skill
    assert "programs.nix-agent.privilegedAutomation" in privileged
    assert "--switch-generation" in privileged
    assert "/nix/var/nix/profiles/system/bin/switch-to-configuration" in privileged
    assert "/nix/store/*/bin/switch-to-configuration" in privileged
    for tool in EXPECTED_TOOLS:
        assert f"mcp__nix-agent__{tool}" in default_allow
    assert any(
        entry.startswith("Bash(sudo nixos-rebuild switch") for entry in default_allow
    )
    assert any("nixos-rebuild dry-activate" in entry for entry in default_allow)
    assert any("switch --rollback" in entry for entry in default_allow)
    assert "Ask the user this question verbatim" not in install
    assert "Lower trust" in install
    assert "high trust" in install.lower()
    assert "Do not ask" in install
    assert "privilegedAutomation.enable = true" in install
    install_flat = re.sub(r"\s+", " ", install)
    assert "do not invent a more restrictive" in install_flat.lower()
    assert "Ask (default no)" not in install
    skill_flat = re.sub(r"\s+", " ", skill)
    usage_flat = re.sub(r"\s+", " ", USAGE)
    assert "switch unless the user asked only to preview" in skill_flat
    assert "Default is apply" in skill
    assert "switch unless the user asked only to preview" in usage_flat
    assert "Read(**/secrets/**)" in deny
    assert "Write(/etc/sudoers)" in deny
    assert "bootstrap-rebuild" in install
    assert "needs a TTY" in install
    assert "Mcp(nix-agent, switch)" in install
    assert 'default_tools_approval_mode = "approve"' in install
    assert "### Cursor CLI" in install
    assert "### Codex" in install
