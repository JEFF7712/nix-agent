export const SNOWFLAKE_SWITCH_EVENT = "nix-agent-snowflake-switch";

/** The flake is six lambda bodies; a generation turns the ring by one of them. */
export const BODY_COUNT = 6;
export const GENERATION_COUNT = BODY_COUNT;
/** The body sitting on the left (180 degrees), nearest the install prompt, at generation 0. */
export const LEFT_BODY = 3;

export const BUILD_BODY_STAGGER = 0.11;
export const BUILD_JITTER = 0.12;
export const BUILD_FLIGHT = 0.95;
export const BUILD_DURATION = BUILD_BODY_STAGGER * (BODY_COUNT - 1) + BUILD_JITTER + BUILD_FLIGHT;

export const FACE_WAKE_START = BUILD_DURATION - 0.35;
export const FACE_WAKE_LENGTH = 0.55;

export const SWITCH_BODY_STAGGER = 0.1;
export const SWITCH_SWEEP = SWITCH_BODY_STAGGER * (BODY_COUNT - 1);
export const SWITCH_FLIGHT = 0.9;
export const SWITCH_TAIL = 0.3;
export const SWITCH_DURATION = SWITCH_SWEEP + SWITCH_FLIGHT + SWITCH_TAIL;

export function triggerSnowflakeSwitch() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(SNOWFLAKE_SWITCH_EVENT));
}

/** Seconds after reveal at which a body's particles start flying in: one body after another. */
export function buildDelay(body: number, noise: number) {
  return body * BUILD_BODY_STAGGER + noise * BUILD_JITTER;
}

/** Position of a body in the switch sweep, starting from whichever body currently sits left. */
export function switchOrder(body: number, generation: number) {
  return (((body + generation - LEFT_BODY) % BODY_COUNT) + BODY_COUNT) % BODY_COUNT;
}

export function faceWake(buildAge: number) {
  return Math.min(1, Math.max(0, (buildAge - FACE_WAKE_START) / FACE_WAKE_LENGTH));
}

export interface SwitchState {
  readonly age: number;
  readonly generation: number;
}

export const IDLE_SWITCH: SwitchState = { age: -1, generation: 0 };

/** Start a generation switch unless one is already playing. */
export function startSwitch(state: SwitchState): SwitchState {
  return state.age >= 0 ? state : { ...state, age: 0 };
}

/** Advance a playing switch; on completion the next generation becomes current. */
export function advanceSwitch(state: SwitchState, dt: number): SwitchState {
  if (state.age < 0) return state;
  const age = state.age + dt;
  if (age < SWITCH_DURATION) return { ...state, age };
  return { age: -1, generation: (state.generation + 1) % GENERATION_COUNT };
}
