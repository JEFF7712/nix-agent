import { ExtrudeGeometry, Mesh, Shape, Vector2, Vector3 } from "three";
import { MeshSurfaceSampler } from "three/addons/math/MeshSurfaceSampler.js";

import { BODY_COUNT, buildDelay } from "./snowflakeTimeline";

export interface DensityTier {
  readonly name: "mobile" | "desktop" | "high";
  readonly pointCap: number;
  readonly zDepth: number;
}

export const DENSITY_TIERS = {
  mobile: { name: "mobile", pointCap: 60_000, zDepth: 0.045 },
  desktop: { name: "desktop", pointCap: 150_000, zDepth: 0.06 },
  high: { name: "high", pointCap: 220_000, zDepth: 0.075 },
} as const satisfies Record<string, DensityTier>;

export function selectDensityTier(
  viewportWidth: number,
  deviceMemory?: number,
): DensityTier {
  if (viewportWidth < 768 || (deviceMemory !== undefined && deviceMemory <= 2)) {
    return DENSITY_TIERS.mobile;
  }
  if (viewportWidth < 1_920 || (deviceMemory !== undefined && deviceMemory <= 4)) {
    return DENSITY_TIERS.desktop;
  }
  return DENSITY_TIERS.high;
}

export const SNOWFLAKE_FOV_DEGREES = 34;
export const SNOWFLAKE_BASE_DISTANCE = 3.15;
export const SNOWFLAKE_DESIRED_OFFSET = 0.7;
export const SNOWFLAKE_FLAKE_RADIUS = 0.94;
export const SNOWFLAKE_EDGE_LIMIT = 0.96;

export function snowflakeHorizontalOffset(viewportWidth: number): number {
  return viewportWidth < 768 ? 0 : SNOWFLAKE_DESIRED_OFFSET;
}

export function snowflakeCameraDistance(
  viewportWidth: number,
  viewportHeight: number,
): number {
  if (
    !Number.isFinite(viewportWidth) ||
    !Number.isFinite(viewportHeight) ||
    viewportWidth <= 0 ||
    viewportHeight <= 0
  ) {
    return SNOWFLAKE_BASE_DISTANCE;
  }
  const offset = snowflakeHorizontalOffset(viewportWidth);
  const aspect = viewportWidth / viewportHeight;
  const tanHalfFov = Math.tan(((SNOWFLAKE_FOV_DEGREES * Math.PI) / 360));
  const needed = (offset + SNOWFLAKE_FLAKE_RADIUS) / (tanHalfFov * aspect * SNOWFLAKE_EDGE_LIMIT)
    + DENSITY_TIERS.high.zDepth;
  return Math.max(SNOWFLAKE_BASE_DISTANCE, needed);
}

export function seededNoise(x: number, y: number, seed: number): number {
  let value = Math.imul(x | 0, 0x1f123bb5) ^ Math.imul(y | 0, 0x5f356495);
  value ^= Math.imul(seed | 0, 0x6c8e9cf5);
  value ^= value >>> 16;
  value = Math.imul(value, 0x45d9f3b);
  value ^= value >>> 16;
  return (value >>> 0) / 0x100000000;
}

export const KIND_DOT = 0;
export const KIND_LAMBDA = 1;

export const AGENT_FLAKE = 0;
export const AGENT_MOUTH = 0.5;
export const AGENT_EYE = 1;
export const AGENT_PUPIL = 2;
export const AGENT_BROW = 3;

export interface ParticleData {
  readonly count: number;
  /** Flake particles: lambda-body-local position (body 0 frame). Face particles: flake-local. */
  readonly positions: Float32Array;
  /** Outward surface normal in the same frame as `positions`. */
  readonly normals: Float32Array;
  readonly tint: Float32Array;
  readonly body: Float32Array;
  readonly angle: Float32Array;
  readonly kind: Float32Array;
  readonly buildDelay: Float32Array;
  readonly brightness: Float32Array;
  readonly phase: Float32Array;
  readonly baseSize: Float32Array;
  readonly agent: Float32Array;
  readonly eyeLocalX: Float32Array;
  readonly eyeLocalY: Float32Array;
}

export const DOT_SIZE = 0.12;
export const LAMBDA_SIZE = 0.5;
export const LAMBDA_TILT_JITTER = 0.1;
/** Roughly one sampled particle in this many renders as a tiny flying lambda glyph. */
export const LAMBDA_GLYPH_EVERY = 60;
/** The site's `--blue` (#5fb8f2). */
export const SITE_BLUE = [0x5f / 255, 0xb8 / 255, 0xf2 / 255] as const;

function allocateParticles(count: number): ParticleData {
  return {
    count,
    positions: new Float32Array(count * 3),
    normals: new Float32Array(count * 3),
    tint: new Float32Array(count * 3),
    body: new Float32Array(count),
    angle: new Float32Array(count),
    kind: new Float32Array(count),
    buildDelay: new Float32Array(count),
    brightness: new Float32Array(count),
    phase: new Float32Array(count),
    baseSize: new Float32Array(count),
    agent: new Float32Array(count),
    eyeLocalX: new Float32Array(count),
    eyeLocalY: new Float32Array(count),
  };
}

// Face geometry in flake-local space (origin = flake center, +y up, extent ~[-1, 1]).
// Tunable: nudge these to reposition the eyes/mouth over the rendered flake.
/** How far the face sits below the flake center in the original layout, in flake units. */
export const FACE_DROP = 0.04;
const EYE_RADIUS = 0.05;
const EYE_Z = 0.06;
const EYE_CENTERS: readonly (readonly [number, number])[] = [
  [-0.15, 0.14 - FACE_DROP],
  [0.15, 0.14 - FACE_DROP],
];
const PUPIL_RADIUS = 0.022;
const BROW_HALF_WIDTH = 0.048;
const BROW_Y_OFFSET = 0.078;
const BROW_ARCH = 0.012;
const MOUTH_HALF_WIDTH = 0.13;
const MOUTH_Y = -0.07 - FACE_DROP;
const MOUTH_CURVE = 0.045;

// The face is printed in the same scattered particles as the flake: eyes are a dense rim around a
// sparse interior, pupils a tight bright cluster, and brows and mouth hand-drawn particle strokes.
export const FACE_COUNTS = {
  eyeRim: 260,
  eyeFill: 110,
  pupil: 200,
  brow: 150,
  mouth: 230,
} as const;
const EYE_RIM_INNER = 0.8;
const STROKE_JITTER = 0.003;
const FACE_DEPTH_JITTER = 0.006;

interface FaceSamples {
  xs: number[];
  ys: number[];
  zs: number[];
  flags: number[];
  localXs: number[];
  localYs: number[];
}

function pushFacePoint(
  samples: FaceSamples,
  x: number,
  y: number,
  z: number,
  flag: number,
  localX: number,
  localY: number,
) {
  samples.xs.push(x);
  samples.ys.push(y);
  samples.zs.push(z);
  samples.flags.push(flag);
  samples.localXs.push(localX);
  samples.localYs.push(localY);
}

/** Roughly gaussian offset from the sum of three uniforms, scaled to about one sigma. */
function jitter(random: () => number, sigma: number) {
  return (random() + random() + random() - 1.5) * sigma * 2;
}

function pushScatteredDisc(
  samples: FaceSamples,
  random: () => number,
  cx: number,
  cy: number,
  radius: number,
  innerFraction: number,
  count: number,
  z: number,
  flag: number,
) {
  for (let i = 0; i < count; i += 1) {
    const angle = random() * 2 * Math.PI;
    const u = random();
    const r = radius * Math.sqrt(innerFraction ** 2 + (1 - innerFraction ** 2) * u);
    const localX = Math.cos(angle) * r;
    const localY = Math.sin(angle) * r;
    pushFacePoint(samples, cx + localX, cy + localY, z + jitter(random, FACE_DEPTH_JITTER), flag, localX, localY);
  }
}

function pushStroke(
  samples: FaceSamples,
  random: () => number,
  count: number,
  flag: number,
  z: number,
  curve: (t: number) => readonly [number, number],
) {
  for (let i = 0; i < count; i += 1) {
    const t = random() * 2 - 1;
    const [x, y] = curve(t);
    pushFacePoint(
      samples,
      x + jitter(random, STROKE_JITTER * 0.5),
      y + jitter(random, STROKE_JITTER),
      z + jitter(random, FACE_DEPTH_JITTER),
      flag,
      t,
      0,
    );
  }
}

export function buildAgentFacePoints(seed = 0): ParticleData {
  const samples: FaceSamples = { xs: [], ys: [], zs: [], flags: [], localXs: [], localYs: [] };
  const random = mulberry32(seed ^ 0x5eed);

  for (const [cx, cy] of EYE_CENTERS) {
    pushScatteredDisc(samples, random, cx, cy, EYE_RADIUS, EYE_RIM_INNER, FACE_COUNTS.eyeRim, EYE_Z, AGENT_EYE);
    pushScatteredDisc(samples, random, cx, cy, EYE_RADIUS * EYE_RIM_INNER, 0, FACE_COUNTS.eyeFill, EYE_Z, AGENT_EYE);
    pushScatteredDisc(samples, random, cx, cy, PUPIL_RADIUS, 0, FACE_COUNTS.pupil, EYE_Z + 0.01, AGENT_PUPIL);
    pushStroke(samples, random, FACE_COUNTS.brow, AGENT_BROW, EYE_Z, (t) => [
      cx + t * BROW_HALF_WIDTH,
      cy + BROW_Y_OFFSET + BROW_ARCH * (1 - t * t) - 0.006 * Math.abs(t),
    ]);
  }

  pushStroke(samples, random, FACE_COUNTS.mouth, AGENT_MOUTH, EYE_Z * 0.8, (t) => [
    t * MOUTH_HALF_WIDTH,
    MOUTH_Y + MOUTH_CURVE * t * t,
  ]);

  const data = allocateParticles(samples.xs.length);
  for (let i = 0; i < data.count; i += 1) {
    data.positions[i * 3] = samples.xs[i];
    data.positions[i * 3 + 1] = samples.ys[i];
    data.positions[i * 3 + 2] = samples.zs[i];
    data.tint.set(SITE_BLUE, i * 3);
    data.normals[i * 3 + 2] = 1;
    data.brightness[i] = 1;
    data.phase[i] = random() * 2 * Math.PI;
    data.baseSize[i] = DOT_SIZE;
    data.agent[i] = samples.flags[i];
    data.eyeLocalX[i] = samples.localXs[i];
    data.eyeLocalY[i] = samples.localYs[i];
  }
  return data;
}

export function concatParticleData(...parts: readonly ParticleData[]): ParticleData {
  const merged = allocateParticles(parts.reduce((sum, part) => sum + part.count, 0));
  let offset = 0;
  for (const part of parts) {
    for (const key of ["positions", "normals", "tint"] as const) {
      merged[key].set(part[key].subarray(0, part.count * 3), offset * 3);
    }
    for (const key of [
      "body", "angle", "kind", "buildDelay", "brightness", "phase", "baseSize", "agent", "eyeLocalX", "eyeLocalY",
    ] as const) {
      merged[key].set(part[key].subarray(0, part.count), offset);
    }
    offset += part.count;
  }
  return merged;
}

/**
 * One lambda of the Nix snowflake (nixos-artwork `path3336-6`), in SVG units relative to the
 * flake's rotation center with +y up. The logo places it six times at 60 degree steps.
 */
export const LAMBDA_OUTLINE: readonly (readonly [number, number])[] = [
  [-97.751, -5.412],
  [24.446, -217.087],
  [-31.711, -217.614],
  [-64.335, -160.744],
  [-97.191, -217.31],
  [-125.094, -217.299],
  [-139.385, -192.609],
  [-92.574, -112.119],
  [-125.804, -54.293],
];
const SVG_FLAKE_RADIUS = 250.733;
export const LAMBDA_SCALE = SNOWFLAKE_FLAKE_RADIUS / SVG_FLAKE_RADIUS;
/** Area centroid of the outline (SVG units); the weave tilts each body about the axis through it. */
const SVG_LAMBDA_CENTROID = [-69.432, -137.294] as const;
export const LAMBDA_CENTROID = [
  SVG_LAMBDA_CENTROID[0] * LAMBDA_SCALE,
  SVG_LAMBDA_CENTROID[1] * LAMBDA_SCALE,
] as const;
export const LAMBDA_DEPTH = 0.09;
export const LAMBDA_BEVEL = 0.024;

// The logo's linear gradients run down each lambda's long leg; endpoints in SVG units. The site
// renders them in its single terminal blue, keeping the dark/light alternation as intensity.
const GRADIENT_START = [-131.4, -9.4] as const;
const GRADIENT_END = [-42.7, -164.5] as const;
export const DARK_BODY_SHADE = 0.6;
const GRADIENT_FLOOR = 0.8;

/** Bodies alternate dark and light around the ring, starting dark at 0 degrees. */
export function bodyIsLight(body: number) {
  return body % 2 === 1;
}

export function lambdaTint(body: number, svgX: number, svgY: number): [number, number, number] {
  const gx = GRADIENT_END[0] - GRADIENT_START[0];
  const gy = GRADIENT_END[1] - GRADIENT_START[1];
  const t = Math.min(1, Math.max(0,
    ((svgX - GRADIENT_START[0]) * gx + (svgY - GRADIENT_START[1]) * gy) / (gx * gx + gy * gy),
  ));
  const shade = (bodyIsLight(body) ? 1 : DARK_BODY_SHADE) * (GRADIENT_FLOOR + (1 - GRADIENT_FLOOR) * t);
  return [SITE_BLUE[0] * shade, SITE_BLUE[1] * shade, SITE_BLUE[2] * shade];
}

export function createLambdaGeometry() {
  const shape = new Shape(
    LAMBDA_OUTLINE.map(([x, y]) => new Vector2(x * LAMBDA_SCALE, y * LAMBDA_SCALE)),
  );
  const geometry = new ExtrudeGeometry(shape, {
    depth: LAMBDA_DEPTH - LAMBDA_BEVEL * 2,
    bevelEnabled: true,
    bevelThickness: LAMBDA_BEVEL,
    bevelSize: LAMBDA_BEVEL,
    bevelSegments: 5,
    curveSegments: 1,
  });
  geometry.translate(0, 0, -(LAMBDA_DEPTH - LAMBDA_BEVEL * 2) / 2);
  return geometry;
}

function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 0x100000000;
  };
}

type SeedableSampler = MeshSurfaceSampler & {
  setRandomGenerator(random: () => number): MeshSurfaceSampler;
};

export interface LambdaBodyInput {
  readonly tier: DensityTier;
  readonly seed?: number;
}

/**
 * Sample the surface of six extruded, beveled lambdas. Positions and normals stay in the body-0
 * frame; the shader places, weaves, and animates each body from its `body` index.
 */
export function buildLambdaBodies({ tier, seed = 0 }: LambdaBodyInput): ParticleData {
  if (!Number.isInteger(tier.pointCap) || tier.pointCap < 0) {
    throw new RangeError("tier.pointCap must be a finite nonnegative integer");
  }
  if (!Number.isInteger(seed)) {
    throw new RangeError("seed must be a finite integer");
  }
  const perBody = Math.floor(tier.pointCap / BODY_COUNT);
  const data = allocateParticles(perBody * BODY_COUNT);
  const geometry = createLambdaGeometry();
  // @types/three lags the runtime here: setRandomGenerator exists but is undeclared.
  const sampler = (new MeshSurfaceSampler(new Mesh(geometry)) as SeedableSampler)
    .setRandomGenerator(mulberry32(seed))
    .build();
  const position = new Vector3();
  const normal = new Vector3();

  for (let point = 0; point < data.count; point += 1) {
    const body = Math.floor(point / perBody);
    sampler.sample(position, normal);
    data.positions.set([position.x, position.y, position.z], point * 3);
    data.normals.set([normal.x, normal.y, normal.z], point * 3);
    data.tint.set(lambdaTint(body, position.x / LAMBDA_SCALE, position.y / LAMBDA_SCALE), point * 3);
    data.body[point] = body;
    const glyph = seededNoise(point, 41, seed) * LAMBDA_GLYPH_EVERY < 1;
    data.kind[point] = glyph ? KIND_LAMBDA : KIND_DOT;
    data.angle[point] = (seededNoise(point, 37, seed) * 2 - 1) * LAMBDA_TILT_JITTER;
    data.buildDelay[point] = buildDelay(body, seededNoise(point, 19, seed));
    data.brightness[point] = 0.85 + seededNoise(point, 23, seed) * 0.15;
    data.phase[point] = seededNoise(point, 29, seed) * 2 * Math.PI;
    data.baseSize[point] = glyph
      ? LAMBDA_SIZE
      : DOT_SIZE * (0.8 + seededNoise(point, 31, seed) * 0.4);
  }

  geometry.dispose();
  return data;
}
