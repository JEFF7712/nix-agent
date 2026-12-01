export interface TypedRun {
  readonly text: string;
  /** When the first character appears, in ms after page load. */
  readonly startMs: number;
  readonly msPerChar: number;
}

/** When the last character of a typed run appears. */
export function typedEndMs({ text, startMs, msPerChar }: TypedRun) {
  return startMs + text.length * msPerChar;
}

// Every block types in parallel over a fixed duration, staggered only slightly.
function run(text: string, startMs: number, durationMs: number): TypedRun {
  return { text, startMs, msPerChar: durationMs / text.length };
}

export const HERO_RUNS = {
  wordmark: run("nix-agent", 60, 360),
  subtitle: run("local MCP server", 160, 420),
  titleFirst: run("NixOS operations", 120, 520),
  titleSecond: run("for your AI agent.", 220, 560),
  description: run(
    "Evaluate, locate, validate, preview, activate, and roll back your NixOS or Home Manager configuration.",
    300,
    680,
  ),
  instruction: run("Send this to your coding agent.", 400, 440),
} as const;

export const PROMPT_DRAW_MS = 560;
export const LINKS_DRAW_MS = 680;
const DRAW_IN_MS = 240;

/**
 * When the hero has finished writing itself. The snowflake holds its heavy setup (geometry
 * sampling, shader compile, GPU upload) until then, so typing runs on an idle main thread.
 */
export const HERO_TYPED_MS = Math.max(
  ...Object.values(HERO_RUNS).map(typedEndMs),
  LINKS_DRAW_MS + DRAW_IN_MS,
);
