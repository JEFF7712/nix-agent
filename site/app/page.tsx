import type { CSSProperties } from "react";

import { IconLinks } from "../components/IconLinks";
import { GlyphSnowflake } from "../components/GlyphSnowflake";
import { InstallPrompt } from "../components/InstallPrompt";
import { SwitchLog } from "../components/SwitchLog";
import { TerminalText } from "../components/TerminalText";
import { HERO_RUNS, LINKS_DRAW_MS, PROMPT_DRAW_MS, type TypedRun, typedEndMs } from "../lib/heroTimeline";

function revealAt(ms: number) {
  return { "--reveal-at": `${ms}ms` } as CSSProperties;
}

function typed(run: TypedRun) {
  return <TerminalText {...run} />;
}

export default function Home() {
  return (
    <main>
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <p className="eyebrow">
            <span className="wordmark">
              <span aria-hidden="true" className="wordmark-prompt">❯</span>
              <span>{typed(HERO_RUNS.wordmark)}</span>
              <span aria-hidden="true" className="wordmark-caret" style={revealAt(typedEndMs(HERO_RUNS.wordmark))} />
            </span>
            <span className="wordmark-sub">{typed(HERO_RUNS.subtitle)}</span>
          </p>
          <div className="hero-introduction">
            <h1 aria-label="NixOS operations for your AI agent." id="hero-title">
              <span>{typed(HERO_RUNS.titleFirst)}</span>
              <span>{typed(HERO_RUNS.titleSecond)}</span>
            </h1>
            <p className="hero-description">{typed(HERO_RUNS.description)}</p>
          </div>
          <p className="install-instruction">{typed(HERO_RUNS.instruction)}</p>
          <div className="draw-in" style={revealAt(PROMPT_DRAW_MS)}>
            <InstallPrompt />
          </div>
          <div className="draw-in" style={revealAt(LINKS_DRAW_MS)}>
            <IconLinks />
          </div>
        </div>
        <div aria-hidden="true" className="snowflake-region" data-testid="snowflake-region">
          <GlyphSnowflake />
          <SwitchLog />
        </div>
      </section>
    </main>
  );
}
