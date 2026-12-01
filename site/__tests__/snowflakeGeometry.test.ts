import { describe, expect, it } from "vitest";

import {
  AGENT_BROW,
  AGENT_EYE,
  AGENT_MOUTH,
  AGENT_PUPIL,
  DARK_BODY_SHADE,
  DENSITY_TIERS,
  KIND_DOT,
  KIND_LAMBDA,
  LAMBDA_BEVEL,
  LAMBDA_CENTROID,
  LAMBDA_DEPTH,
  LAMBDA_GLYPH_EVERY,
  LAMBDA_OUTLINE,
  LAMBDA_SCALE,
  SNOWFLAKE_BASE_DISTANCE,
  SNOWFLAKE_DESIRED_OFFSET,
  SNOWFLAKE_EDGE_LIMIT,
  SNOWFLAKE_FLAKE_RADIUS,
  SNOWFLAKE_FOV_DEGREES,
  SITE_BLUE,
  bodyIsLight,
  buildAgentFacePoints,
  buildLambdaBodies,
  concatParticleData,
  lambdaTint,
  seededNoise,
  selectDensityTier,
  snowflakeCameraDistance,
  snowflakeHorizontalOffset,
} from "../lib/snowflakeGeometry";
import { BODY_COUNT, BUILD_BODY_STAGGER, BUILD_JITTER } from "../lib/snowflakeTimeline";

describe("snowflake density", () => {
  it("selects bounded tiers for representative mobile, desktop, and high-density widths", () => {
    expect(selectDensityTier(390)).toBe(DENSITY_TIERS.mobile);
    expect(selectDensityTier(1280)).toBe(DENSITY_TIERS.desktop);
    expect(selectDensityTier(2200)).toBe(DENSITY_TIERS.high);
    expect(selectDensityTier(2200, 2)).toBe(DENSITY_TIERS.mobile);
    expect(selectDensityTier(2200, 4)).toBe(DENSITY_TIERS.desktop);
  });
});

describe("snowflake framing", () => {
  it("centers the mobile composition and shifts the desktop composition right", () => {
    expect(snowflakeHorizontalOffset(390)).toBe(0);
    expect(snowflakeHorizontalOffset(1280)).toBe(SNOWFLAKE_DESIRED_OFFSET);
  });

  it("keeps wide desktop compositions at the base camera distance and desired offset", () => {
    expect(snowflakeHorizontalOffset(2560)).toBe(SNOWFLAKE_DESIRED_OFFSET);
    expect(snowflakeCameraDistance(2560, 1080)).toBe(SNOWFLAKE_BASE_DISTANCE);
    expect(snowflakeHorizontalOffset(1920)).toBe(SNOWFLAKE_DESIRED_OFFSET);
  });

  it.each([[390, 844], [1920, 1080], [1600, 1000], [1280, 800], [800, 1000]])(
    "fits the snowflake within a %i by %i canvas", (width, height) => {
    const tanHalfFov = Math.tan(((SNOWFLAKE_FOV_DEGREES * Math.PI) / 360));
    const offset = snowflakeHorizontalOffset(width);
    const distance = snowflakeCameraDistance(width, height);
    const aspect = width / height;
    const halfWidth = tanHalfFov * (distance - DENSITY_TIERS.high.zDepth) * aspect;
    expect(distance).toBeGreaterThanOrEqual(SNOWFLAKE_BASE_DISTANCE);
    expect(offset + SNOWFLAKE_FLAKE_RADIUS).toBeLessThanOrEqual(
      halfWidth * SNOWFLAKE_EDGE_LIMIT + 1e-9,
    );
  });

  it("falls back to the base distance for invalid viewports", () => {
    expect(snowflakeCameraDistance(0, 800)).toBe(SNOWFLAKE_BASE_DISTANCE);
    expect(snowflakeCameraDistance(1280, 0)).toBe(SNOWFLAKE_BASE_DISTANCE);
    expect(snowflakeCameraDistance(Number.NaN, 800)).toBe(SNOWFLAKE_BASE_DISTANCE);
  });
});

describe("seededNoise", () => {
  it("is deterministic and bounded", () => {
    expect(seededNoise(17, 29, 41)).toBe(seededNoise(17, 29, 41));
    expect(seededNoise(17, 29, 41)).toBeGreaterThanOrEqual(0);
    expect(seededNoise(17, 29, 41)).toBeLessThan(1);
    expect(seededNoise(17, 29, 41)).not.toBe(seededNoise(17, 29, 42));
  });

  it("stays bounded across a representative hash sweep", () => {
    for (let seed = 0; seed < 10_000; seed += 1) {
      expect(seededNoise(seed, seed * 31, seed * 101)).toBeGreaterThanOrEqual(0);
      expect(seededNoise(seed, seed * 31, seed * 101)).toBeLessThan(1);
    }
    expect(seededNoise(0xdcd1bff9, 0, 0)).toBeLessThan(1);
  });
});

describe("buildLambdaBodies", () => {
  const tier = { ...DENSITY_TIERS.mobile, pointCap: 1_200 };
  const bodies = buildLambdaBodies({ tier, seed: 7 });

  it("splits the point budget evenly across six bodies", () => {
    expect(bodies.count).toBe(1_200);
    for (let body = 0; body < BODY_COUNT; body += 1) {
      expect(Array.from(bodies.body).filter((value) => value === body)).toHaveLength(200);
    }
    expect(bodies.positions).toHaveLength(bodies.count * 3);
    expect(bodies.normals).toHaveLength(bodies.count * 3);
    expect(bodies.tint).toHaveLength(bodies.count * 3);
  });

  it("is deterministic for a given seed", () => {
    expect(buildLambdaBodies({ tier, seed: 7 })).toEqual(bodies);
    expect(buildLambdaBodies({ tier, seed: 8 }).positions).not.toEqual(bodies.positions);
  });

  it("samples the surface of a beveled solid lambda inside the flake radius", () => {
    let front = 0;
    let back = 0;
    for (let i = 0; i < bodies.count; i += 1) {
      const [x, y, z] = bodies.positions.subarray(i * 3, i * 3 + 3);
      const [nx, ny, nz] = bodies.normals.subarray(i * 3, i * 3 + 3);
      expect(Math.hypot(x, y)).toBeLessThanOrEqual(SNOWFLAKE_FLAKE_RADIUS + LAMBDA_BEVEL * 2);
      expect(Math.abs(z)).toBeLessThanOrEqual(LAMBDA_DEPTH / 2 + 1e-6);
      expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 4);
      if (nz > 0.9) front += 1;
      if (nz < -0.9) back += 1;
    }
    expect(front).toBeGreaterThan(bodies.count * 0.2);
    expect(back).toBeGreaterThan(bodies.count * 0.2);
    expect(front + back).toBeLessThan(bodies.count);
  });

  it("alternates dark and light bodies in the site's single blue", () => {
    const luminance = (i: number) => bodies.tint[i * 3] + bodies.tint[i * 3 + 1] + bodies.tint[i * 3 + 2];
    const mean = (body: number) => {
      const indices = Array.from({ length: bodies.count }, (_, i) => i).filter((i) => bodies.body[i] === body);
      return indices.reduce((sum, i) => sum + luminance(i), 0) / indices.length;
    };
    expect(bodyIsLight(0)).toBe(false);
    expect(bodyIsLight(1)).toBe(true);
    expect(mean(1)).toBeGreaterThan(mean(0));
    expect(lambdaTint(1, -42.7, -164.5)).toEqual([...SITE_BLUE]);
    const dark = lambdaTint(0, -42.7, -164.5);
    dark.forEach((channel, i) => expect(channel).toBeCloseTo(SITE_BLUE[i] * DARK_BODY_SHADE));
    expect(lambdaTint(1, -131.4, -9.4)[2]).toBeLessThan(SITE_BLUE[2]);
  });

  it("mixes in a sparse set of lambda glyphs and staggers the build body by body", () => {
    const glyphs = Array.from(bodies.kind).filter((kind) => kind === KIND_LAMBDA).length;
    expect(glyphs).toBeGreaterThan(bodies.count / LAMBDA_GLYPH_EVERY / 2);
    expect(glyphs).toBeLessThan((bodies.count / LAMBDA_GLYPH_EVERY) * 2);
    expect(Array.from(bodies.kind).every((kind) => kind === KIND_DOT || kind === KIND_LAMBDA)).toBe(true);
    for (let i = 0; i < bodies.count; i += 1) {
      expect(bodies.buildDelay[i]).toBeGreaterThanOrEqual(bodies.body[i] * BUILD_BODY_STAGGER);
      expect(bodies.buildDelay[i]).toBeLessThan(bodies.body[i] * BUILD_BODY_STAGGER + BUILD_JITTER);
    }
  });

  it("places the outline's centroid at the published lambda centroid", () => {
    let area = 0;
    let cx = 0;
    let cy = 0;
    LAMBDA_OUTLINE.forEach(([x0, y0], i) => {
      const [x1, y1] = LAMBDA_OUTLINE[(i + 1) % LAMBDA_OUTLINE.length];
      const cross = x0 * y1 - x1 * y0;
      area += cross / 2;
      cx += (x0 + x1) * cross;
      cy += (y0 + y1) * cross;
    });
    expect((cx / (6 * area)) * LAMBDA_SCALE).toBeCloseTo(LAMBDA_CENTROID[0], 3);
    expect((cy / (6 * area)) * LAMBDA_SCALE).toBeCloseTo(LAMBDA_CENTROID[1], 3);
  });

  it.each([2.5, -1, Number.NaN, Number.POSITIVE_INFINITY])("rejects invalid pointCap %s", (pointCap) => {
    expect(() => buildLambdaBodies({ tier: { ...DENSITY_TIERS.mobile, pointCap } })).toThrowError(RangeError);
  });

  it.each([2.5, Number.NaN, Number.POSITIVE_INFINITY])("rejects invalid seed %s", (seed) => {
    expect(() => buildLambdaBodies({ tier: DENSITY_TIERS.mobile, seed })).toThrowError(RangeError);
  });
});

describe("buildAgentFacePoints", () => {
  it("emits symmetric eyes and a dimmer mouth within the flake center", () => {
    const face = buildAgentFacePoints(0x4e4958);
    const flags = Array.from(face.agent);
    const eyeXs = Array.from({ length: face.count }, (_, i) => i)
      .filter((i) => face.agent[i] === AGENT_EYE)
      .map((i) => face.positions[i * 3]);

    expect(face.count).toBeGreaterThan(0);
    expect(flags).toContain(AGENT_EYE);
    expect(flags).toContain(AGENT_BROW);
    expect(flags).toContain(AGENT_MOUTH);
    expect(eyeXs.some((x) => x < 0)).toBe(true);
    expect(eyeXs.some((x) => x > 0)).toBe(true);
    expect(Math.max(...face.positions.map((v) => Math.abs(v)))).toBeLessThan(1);
    expect(face.agent).toHaveLength(face.count);
    expect(face.positions).toHaveLength(face.count * 3);
  });

  it("is deterministic for a given seed", () => {
    expect(buildAgentFacePoints(7).positions).toEqual(buildAgentFacePoints(7).positions);
    expect(buildAgentFacePoints(7).phase).toEqual(buildAgentFacePoints(7).phase);
  });

  it("records eye-local Y for eyes and zeroes it for the mouth", () => {
    const face = buildAgentFacePoints(0x4e4958);
    expect(face.eyeLocalY).toHaveLength(face.count);
    expect(face.eyeLocalX).toHaveLength(face.count);

    const eyeLocals = Array.from({ length: face.count }, (_, i) => i)
      .filter((i) => face.agent[i] === AGENT_EYE || face.agent[i] === AGENT_PUPIL)
      .map((i) => face.eyeLocalY[i]);
    const mouthLocals = Array.from({ length: face.count }, (_, i) => i)
      .filter((i) => face.agent[i] === AGENT_MOUTH)
      .map((i) => ({ x: face.eyeLocalX[i], y: face.eyeLocalY[i] }));
    const browLocals = Array.from({ length: face.count }, (_, i) => i)
      .filter((i) => face.agent[i] === AGENT_BROW)
      .map((i) => ({ x: face.eyeLocalX[i], y: face.eyeLocalY[i] }));

    expect(mouthLocals.every(({ y }) => y === 0)).toBe(true);
    expect(mouthLocals.some(({ x }) => x < 0)).toBe(true);
    expect(mouthLocals.some(({ x }) => x > 0)).toBe(true);
    expect(browLocals.every(({ y }) => y === 0)).toBe(true);
    expect(browLocals.some(({ x }) => x < 0)).toBe(true);
    expect(browLocals.some(({ x }) => x > 0)).toBe(true);
    expect(eyeLocals.some((y) => y < 0)).toBe(true);
    expect(eyeLocals.some((y) => y > 0)).toBe(true);
    expect(Math.max(...eyeLocals.map(Math.abs))).toBeLessThanOrEqual(0.05 + 1e-6);
  });

  it("places thin brows above both eyes", () => {
    const face = buildAgentFacePoints(0x4e4958);
    const brows = Array.from({ length: face.count }, (_, i) => i)
      .filter((i) => face.agent[i] === AGENT_BROW)
      .map((i) => ({ x: face.positions[i * 3], y: face.positions[i * 3 + 1] }));
    const eyeYs = Array.from({ length: face.count }, (_, i) => i)
      .filter((i) => face.agent[i] === AGENT_EYE)
      .map((i) => face.positions[i * 3 + 1]);

    expect(brows.length).toBeGreaterThan(0);
    expect(brows.some((p) => p.x < 0)).toBe(true);
    expect(brows.some((p) => p.x > 0)).toBe(true);
    expect(Math.min(...brows.map((p) => p.y))).toBeGreaterThan(Math.min(...eyeYs));
  });
});

describe("concatParticleData", () => {
  it("appends face points after the flake and zeroes the flake agent flags", () => {
    const flake = buildLambdaBodies({ tier: { ...DENSITY_TIERS.mobile, pointCap: 60 } });
    const face = buildAgentFacePoints(3);
    const merged = concatParticleData(flake, face);

    expect(merged.count).toBe(flake.count + face.count);
    expect(merged.positions).toHaveLength(merged.count * 3);
    expect(merged.normals).toHaveLength(merged.count * 3);
    expect(Array.from(merged.agent.subarray(0, flake.count)).every((v) => v === 0)).toBe(true);
    expect(merged.agent.subarray(flake.count)).toEqual(face.agent);
    expect(merged.eyeLocalY.subarray(flake.count)).toEqual(face.eyeLocalY);
    expect(merged.eyeLocalX.subarray(flake.count)).toEqual(face.eyeLocalX);
    expect(merged.positions.subarray(flake.count * 3)).toEqual(face.positions);
    expect(merged.normals.subarray(0, flake.count * 3)).toEqual(flake.normals);
    expect(merged.body.subarray(0, flake.count)).toEqual(flake.body);
    expect(merged.buildDelay.subarray(0, flake.count)).toEqual(flake.buildDelay);
  });

  it("gives face points a camera-facing normal", () => {
    const face = buildAgentFacePoints(3);
    for (let i = 0; i < face.count; i += 1) {
      expect(Array.from(face.normals.subarray(i * 3, i * 3 + 3))).toEqual([0, 0, 1]);
    }
  });
});
