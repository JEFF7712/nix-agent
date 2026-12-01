import { readFileSync } from "node:fs";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Home from "../app/page";
import { HERO_TYPED_MS } from "../lib/heroTimeline";

describe("Home", () => {
  it("composes the left hero content and reserves the snowflake region", () => {
    const { container } = render(<Home />);

    expect(screen.getByText("nix-agent")).toBeVisible();
    expect(screen.getByText("local MCP server")).toBeVisible();
    expect(screen.getByRole("heading", { level: 1, name: "NixOS operations for your AI agent." })).toBeVisible();
    expect(screen.getByText("Evaluate, locate, validate, preview, activate, and roll back your NixOS or Home Manager configuration.")).toBeVisible();
    const installInstruction = screen.getByText("Send this to your coding agent.");

    expect(installInstruction).toBeVisible();
    expect(installInstruction.closest("p")?.nextElementSibling?.firstElementChild).toHaveClass("install-prompt");
    expect(screen.getByRole("textbox", { name: "Install prompt" })).toBeVisible();
    expect(screen.getByRole("group", { name: "Project links" })).toBeVisible();
    expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
    expect(container.querySelector("main")).toBeInTheDocument();
    expect(screen.getByTestId("snowflake-region")).toBeInTheDocument();
    expect(container.querySelector("[data-glyph-fallback]")).toBeInTheDocument();
  });

  it("types the hero copy out in parallel runs behind a caret, finishing in about a second", () => {
    const { container } = render(<Home />);
    const runs = Array.from(container.querySelectorAll<HTMLElement>(".type-run")).map((typeRun) =>
      Array.from(typeRun.querySelectorAll<HTMLElement>(".type-char"))
        .map((char) => Number.parseFloat(char.style.getPropertyValue("--type-at"))));
    const starts = runs.map((times) => times[0]);
    const ends = runs.map((times) => times[times.length - 1]);

    expect(runs.length).toBeGreaterThanOrEqual(6);
    runs.forEach((times) => expect(times).toEqual([...times].sort((a, b) => a - b)));
    expect(Math.max(...starts)).toBeLessThanOrEqual(400);
    expect(Math.max(...ends)).toBeLessThan(1100);
    expect(HERO_TYPED_MS).toBeGreaterThanOrEqual(Math.max(...ends));
    expect(container.querySelector(".hero-description .type-run")).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector(".hero-description .sr-only")).toHaveTextContent(
      "Evaluate, locate, validate, preview, activate, and roll back your NixOS or Home Manager configuration.",
    );
    const drawIns = Array.from(container.querySelectorAll<HTMLElement>(".draw-in"))
      .map((block) => Number.parseFloat(block.style.getPropertyValue("--reveal-at")));
    expect(Math.max(...drawIns)).toBeLessThan(HERO_TYPED_MS);
  });

  it("layers the desktop snowflake across the hero and restores mobile flow", () => {
    const css = readFileSync(`${process.cwd()}/app/globals.css`, "utf8");

    expect(css).toMatch(/\.hero\s*{[^}]*position:\s*relative/);
    expect(css).toMatch(/\.hero\s*{[^}]*width:\s*100%/);
    expect(css).toMatch(/\.hero-copy\s*{[^}]*z-index:\s*1/);
    expect(css).toMatch(/\.hero-copy\s*{[^}]*margin-left:\s*max\(0px,\s*\(100% - 100rem\)\s*\/\s*2\)/);
    expect(css).toMatch(/\.snowflake-region\s*{[^}]*position:\s*absolute[^}]*inset:\s*0/);
    expect(css).toMatch(/@media \(max-width: 48rem\)[\s\S]*\.snowflake-region\s*{[^}]*position:\s*relative[^}]*inset:\s*auto/);
  });
});
