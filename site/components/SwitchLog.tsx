"use client";

import { type CSSProperties, useEffect, useRef, useState } from "react";

import { SNOWFLAKE_SWITCH_EVENT, SWITCH_DURATION } from "../lib/snowflakeTimeline";

export const FIRST_GENERATION = 42;
export const SWITCH_LOG_TYPE_MS = 220;
export const SWITCH_LOG_ERASE_START_MS = 3800;
export const SWITCH_LOG_ERASE_STAGGER_MS = 130;
export const SWITCH_LOG_ERASE_MS = 160;

export interface SwitchLogLine {
  readonly text: string;
  readonly delayMs: number;
  readonly tone?: "prompt" | "ok";
}

/** Output lines timed against the flake: lift-off, mid-flight, then landing. */
export function switchLogLines(generation: number): readonly SwitchLogLine[] {
  return [
    { text: "switch()", delayMs: 0, tone: "prompt" },
    { text: "building system configuration...", delayMs: 250 },
    { text: `activating generation ${generation}...`, delayMs: 700 },
    { text: 'status: "ok"', delayMs: 1450, tone: "ok" },
    { text: `rollback_generation: ${generation - 1}`, delayMs: 1600 },
  ];
}

export const SWITCH_LOG_LINE_COUNT = switchLogLines(FIRST_GENERATION).length;

/** Lines are erased bottom-up, backspace style, once the caret has returned to the prompt. */
export function switchLogEraseDelay(index: number, lineCount = SWITCH_LOG_LINE_COUNT) {
  return SWITCH_LOG_ERASE_START_MS + (lineCount - 1 - index) * SWITCH_LOG_ERASE_STAGGER_MS;
}

export const SWITCH_LOG_VISIBLE_MS = switchLogEraseDelay(0) + SWITCH_LOG_ERASE_MS + 60;

export function SwitchLog() {
  const [run, setRun] = useState<{ id: number; generation: number } | null>(null);
  const generation = useRef(FIRST_GENERATION);
  const startedAt = useRef(-Infinity);
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    const onSwitch = () => {
      const now = performance.now();
      // Mirror the flake, which ignores a switch while one is still playing.
      if (now - startedAt.current < SWITCH_DURATION * 1000) return;
      startedAt.current = now;
      generation.current += 1;
      setRun((previous) => ({ id: (previous?.id ?? 0) + 1, generation: generation.current }));
      clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(() => setRun(null), SWITCH_LOG_VISIBLE_MS);
    };
    window.addEventListener(SNOWFLAKE_SWITCH_EVENT, onSwitch);
    return () => {
      window.removeEventListener(SNOWFLAKE_SWITCH_EVENT, onSwitch);
      clearTimeout(hideTimer.current);
    };
  }, []);

  if (!run) return null;

  const lines = switchLogLines(run.generation);
  const lastTyped = Math.max(...lines.map((line) => line.delayMs)) + SWITCH_LOG_TYPE_MS;
  return (
    <pre className="switch-log" data-testid="switch-log" key={run.id}>
      {lines.map((line, index) => (
        <span
          className="switch-log-line"
          data-tone={line.tone}
          key={line.text}
          style={{
            "--chars": line.text.length + 2,
            "--type-delay": `${line.delayMs}ms`,
            "--type-ms": `${SWITCH_LOG_TYPE_MS}ms`,
            "--erase-delay": `${switchLogEraseDelay(index, lines.length)}ms`,
            "--erase-ms": `${SWITCH_LOG_ERASE_MS}ms`,
          } as CSSProperties}
        >
          {line.tone === "prompt" ? <span className="switch-log-prompt">❯ </span> : "  "}
          {line.text}
        </span>
      ))}
      <span
        className="switch-log-caret-line"
        style={{
          "--caret-in": `${lastTyped}ms`,
          "--caret-out": `${SWITCH_LOG_ERASE_START_MS}ms`,
        } as CSSProperties}
      >
        <span className="switch-log-prompt">❯ </span>
        <span className="switch-log-caret" />
      </span>
    </pre>
  );
}
