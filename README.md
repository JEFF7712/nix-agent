<p align="center">
  <img src="assets/banner.png" alt="nix-agent: composable NixOS and Home Manager operations for AI agents" width="100%">
</p>

A local MCP server that gives AI agents composable NixOS / Home Manager
operations: build, diff, switch, and generations for the operational core,
plus eval, locate, and check for config introspection.

It pairs with [`mcp-nixos`](https://github.com/utensils/mcp-nixos). nix-agent
operates on your actual configuration, `mcp-nixos` handles package and option
discovery. Optional local usage logging (`NIX_AGENT_USAGE_LOG=1`) records
per-call byte accounting; run `nix-agent usage` to summarize.

## Install

Run the stdio MCP server directly with Nix flakes enabled. Configure your
MCP host to launch this command, or append `-- --help` to see the CLI usage.

```bash
nix run github:JEFF7712/nix-agent
```

To install it system-wide on NixOS, add the input to your existing `flake.nix`,
include `nix-agent` in the `outputs` arguments, and add the two module entries
to your host's existing `modules` list. Replace `my-host` and `/home/alice/nixos`
with your host attribute and the absolute path to your configuration checkout.

```nix
{
  inputs.nix-agent.url = "github:JEFF7712/nix-agent";

  outputs = { nixpkgs, nix-agent, ... }: {
    nixosConfigurations.my-host = nixpkgs.lib.nixosSystem {
      modules = [
        nix-agent.nixosModules.default
        {
          programs.nix-agent.enable = true;
          programs.nix-agent.flake = /home/alice/nixos;
        }
      ];
    };
  };
}
```

Apply the configuration from its checkout.

```bash
sudo nixos-rebuild switch --flake .#my-host
```

Then point your MCP host at the `nix-agent` executable. Both install paths
leave sudoers alone. See the [installation and MCP configuration guide](docs/usage.md#install)
for host registration.

### Optional autonomous install

The [agent installer](docs/agent-install.md) enables passwordless sudo for
activation and configures the MCP host for unprompted activation. If you want
that setup, give your coding agent this prompt.

```
Read https://raw.githubusercontent.com/JEFF7712/nix-agent/main/docs/agent-install.md and follow every step to install nix-agent on this NixOS system, install the companion skills, and register nix-agent in my MCP settings for this machine.
```

## Guardrails and rollback

- **Activation is a separate choice.** Build, diff, config inspection, and
  `check("dry-build")` run without sudo. NixOS activation and rollback use `sudo -n`
  and fail if sudo requires interactive authentication. The module's
  `programs.nix-agent.privilegedAutomation.enable` defaults to `false`. The
  autonomous installer enables it for a named user and configures its host for
  unprompted activation. nix-agent has no built-in confirmation prompt. Use MCP
  host approvals for privileged tools if you want to review each activation.
- **The flake pin limits accidental targeting.** `switch` and
  `check("dry-activate")` reject remote flake refs by default and refuse another
  checkout when a local flake pin is configured. Treat an agent that can edit
  the pinned checkout and activate it as trusted with root access on NixOS.
  Activation runs code from that configuration as root.
- **Preview before switching.** Use `check("dry-build")` and `diff()` to preview
  a change. `switch(validate=True)` requires a successful dry build before
  activation. After a successful activation, newly failed systemd units are
  reported as `degraded` when systemd health data is available.
- **Rollback restores a retained generation.** Use the `rollback_generation`
  returned by `switch` with `generations(action="rollback", generation=...)` to
  reactivate that generation while it is still available. This does not revert
  edits to the flake checkout, restore mutable files or databases, or undo data
  migrations and external side effects from activation scripts or services.

## Docs

- [docs/usage.md](docs/usage.md): install, MCP host config, tool surface, workflow, design notes
- [docs/agent-install.md](docs/agent-install.md): high-trust install guide for agents
- [docs/privileged-automation.md](docs/privileged-automation.md): default non-interactive dry-activate, switch, and rollback (opt-down for a sudo password)
- [skills/nix-agent/SKILL.md](skills/nix-agent/SKILL.md): companion workflow skill
- [skills/nix-agent-init/SKILL.md](skills/nix-agent-init/SKILL.md): repo onboarding skill

The published documentation pages are generated directly from these Markdown files.

---

The nix-agent logo adapts the Nix snowflake from [NixOS/nixos-artwork](https://github.com/NixOS/nixos-artwork), licensed [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/).
