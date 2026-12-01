import { describe, expect, it, vi } from "vitest";

import {
  BODY_COUNT,
  BUILD_BODY_STAGGER,
  BUILD_DURATION,
  BUILD_FLIGHT,
  FACE_WAKE_LENGTH,
  FACE_WAKE_START,
  GENERATION_COUNT,
  IDLE_SWITCH,
  LEFT_BODY,
  SNOWFLAKE_SWITCH_EVENT,
  SWITCH_DURATION,
  SWITCH_FLIGHT,
  SWITCH_SWEEP,
  advanceSwitch,
  buildDelay,
  faceWake,
  startSwitch,
  switchOrder,
  triggerSnowflakeSwitch,
} from "../lib/snowflakeTimeline";

describe("build timeline", () => {
  it("flies the bodies in one after another", () => {
    expect(buildDelay(0, 0)).toBe(0);
    expect(buildDelay(3, 0)).toBeCloseTo(3 * BUILD_BODY_STAGGER);
    expect(buildDelay(2, 0)).toBeLessThan(buildDelay(3, 0));
  });

  it("lands every particle before the build finishes", () => {
    expect(buildDelay(BODY_COUNT - 1, 0.999) + BUILD_FLIGHT).toBeLessThanOrEqual(BUILD_DURATION + 1e-9);
  });

  it("wakes the face as the build lands", () => {
    expect(faceWake(0)).toBe(0);
    expect(faceWake(FACE_WAKE_START)).toBe(0);
    expect(faceWake(FACE_WAKE_START + FACE_WAKE_LENGTH / 2)).toBeCloseTo(0.5);
    expect(faceWake(BUILD_DURATION + 1)).toBe(1);
    expect(FACE_WAKE_START).toBeLessThan(BUILD_DURATION);
  });
});

describe("switch sweep", () => {
  it("starts from whichever body currently sits on the left and goes around once", () => {
    expect(switchOrder(LEFT_BODY, 0)).toBe(0);
    expect(switchOrder(LEFT_BODY - 1, 1)).toBe(0);
    for (let generation = 0; generation < GENERATION_COUNT; generation += 1) {
      const orders = Array.from({ length: BODY_COUNT }, (_, body) => switchOrder(body, generation));
      expect([...orders].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    }
  });

  it("finishes every body's roll inside the switch", () => {
    expect(SWITCH_SWEEP + SWITCH_FLIGHT).toBeLessThan(SWITCH_DURATION);
  });
});

describe("generation switch", () => {
  it("plays once per trigger and advances to the next generation", () => {
    let state = startSwitch(IDLE_SWITCH);
    expect(state).toEqual({ age: 0, generation: 0 });
    state = advanceSwitch(state, SWITCH_DURATION / 2);
    expect(state.generation).toBe(0);
    expect(startSwitch(state)).toBe(state);
    state = advanceSwitch(state, SWITCH_DURATION / 2);
    expect(state).toEqual({ age: -1, generation: 1 });
    expect(advanceSwitch(state, 1)).toBe(state);
  });

  it("wraps generations at the flake's six-fold symmetry", () => {
    let state = IDLE_SWITCH;
    for (let i = 0; i < GENERATION_COUNT; i += 1) {
      state = advanceSwitch(startSwitch(state), SWITCH_DURATION);
    }
    expect(state.generation).toBe(0);
  });

  it("dispatches the switch event on window", () => {
    const handler = vi.fn();
    window.addEventListener(SNOWFLAKE_SWITCH_EVENT, handler);
    triggerSnowflakeSwitch();
    window.removeEventListener(SNOWFLAKE_SWITCH_EVENT, handler);
    expect(handler).toHaveBeenCalledOnce();
  });
});
