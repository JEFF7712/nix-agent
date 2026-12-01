import type { CSSProperties } from "react";

import type { TypedRun } from "../lib/heroTimeline";

export type TerminalTextProps = TypedRun;

/**
 * Types text out one character at a time with a block caret riding the front, in CSS only so it
 * renders without JavaScript. Screen readers get the whole string at once.
 */
export function TerminalText({ text, startMs, msPerChar }: TerminalTextProps) {
  return (
    <>
      <span aria-hidden="true" className="type-run" style={{ "--type-step": `${msPerChar}ms` } as CSSProperties}>
        {Array.from(text, (char, index) => (
          <span
            className="type-char"
            key={index}
            style={{ "--type-at": `${startMs + index * msPerChar}ms` } as CSSProperties}
          >
            {char}
          </span>
        ))}
      </span>
      <span className="sr-only">{text}</span>
    </>
  );
}
