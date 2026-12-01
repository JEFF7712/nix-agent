import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  FIRST_GENERATION,
  SWITCH_LOG_VISIBLE_MS,
  SwitchLog,
  switchLogLines,
} from "../components/SwitchLog";
import { SWITCH_DURATION, triggerSnowflakeSwitch } from "../lib/snowflakeTimeline";

describe("switchLogLines", () => {
  it("reports the new generation and the one to roll back to, in order", () => {
    const lines = switchLogLines(43);
    const delays = lines.map((line) => line.delayMs);

    expect(lines[0]).toMatchObject({ text: "switch()", tone: "prompt", delayMs: 0 });
    expect(lines.map((line) => line.text)).toContain("activating generation 43...");
    expect(lines.map((line) => line.text)).toContain("rollback_generation: 42");
    expect(delays).toEqual([...delays].sort((a, b) => a - b));
    expect(Math.max(...delays)).toBeLessThan(SWITCH_DURATION * 1000);
  });
});

describe("SwitchLog", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("stays hidden until a switch, then shows the output and clears itself", () => {
    vi.useFakeTimers();
    render(<SwitchLog />);
    expect(screen.queryByTestId("switch-log")).not.toBeInTheDocument();

    act(() => triggerSnowflakeSwitch());
    expect(screen.getByTestId("switch-log")).toHaveTextContent(
      `activating generation ${FIRST_GENERATION + 1}...`,
    );

    act(() => vi.advanceTimersByTime(SWITCH_LOG_VISIBLE_MS));
    expect(screen.queryByTestId("switch-log")).not.toBeInTheDocument();
  });

  it("ignores a switch while one is still playing, like the flake", () => {
    vi.useFakeTimers();
    render(<SwitchLog />);

    act(() => triggerSnowflakeSwitch());
    act(() => vi.advanceTimersByTime(SWITCH_DURATION * 500));
    act(() => triggerSnowflakeSwitch());
    expect(screen.getByTestId("switch-log")).toHaveTextContent(`generation ${FIRST_GENERATION + 1}.`);

    act(() => vi.advanceTimersByTime(SWITCH_DURATION * 1000));
    act(() => triggerSnowflakeSwitch());
    expect(screen.getByTestId("switch-log")).toHaveTextContent(`generation ${FIRST_GENERATION + 2}.`);
  });
});
