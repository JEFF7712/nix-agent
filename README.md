<p align="center">
  <img src="assets/banner.png" alt="nix-agent: composable NixOS and Home Manager operations for AI agents" width="100%">
</p>

A local MCP server that gives AI agents composable NixOS / Home Manager
operations: build, diff, switch, and generations for the operational core,
plus eval, locate, and check for config introspection.

It pairs with [`mcp-nixos`](https://github.com/utensils/mcp-nixos). nix-agent
operates on your actual configuration, `mcp-nixos` handles package and option
discovery. Optional local usage logging (`NIX_AGENT_USAGE_LOG=1`) records each
call; `nix-agent usage` reports switch outcomes, such as degraded switches and
time to recovery.

In two local NixOS dry builds, nix-agent returned **89–93% fewer tool-output
tokens** than unfiltered shell output while keeping the full logs available
locally. See the benchmark in the [usage guide](docs/usage.md).

## Demo

See nix-agent evaluate two SSH settings on a sample NixOS flake, find the
module that enables SSH, and preview the system build without activating it.

![nix-agent MCP demo showing SSH enabled, password authentication disabled, the SSH definition in networking.nix, and a successful dry build](assets/demo.gif)

## Agent install

The [agent installer](docs/agent-install.md) enables passwordless sudo for
activation and configures the MCP host for unprompted activation. If you want
that setup, give your coding agent this prompt.

```
Read https://raw.githubusercontent.com/JEFF7712/nix-agent/main/docs/agent-install.md and follow every step to install nix-agent on this NixOS system, install the companion skills, and register nix-agent in my MCP settings for this machine.
```

## Manual install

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

## Docs

- [docs/usage.md](docs/usage.md): install, MCP host config, tool surface, workflow, design notes
- [docs/agent-install.md](docs/agent-install.md): high-trust install guide for agents
- [Guardrails and rollback](docs/privileged-automation.md)
- [Listed on Glama](https://glama.ai/mcp/servers/JEFF7712/nix-agent)
- [skills/nix-agent/SKILL.md](skills/nix-agent/SKILL.md): companion workflow skill
- [skills/nix-agent-init/SKILL.md](skills/nix-agent-init/SKILL.md): repo onboarding skill

The published documentation pages are generated directly from these Markdown files.

---

The nix-agent logo adapts the Nix snowflake from [NixOS/nixos-artwork](https://github.com/NixOS/nixos-artwork), licensed [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/).
