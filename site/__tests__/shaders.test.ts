import { describe, expect, it } from "vitest";

import { fragmentShader, vertexShader } from "../lib/shaders";

describe("glyph shaders", () => {
  it("implements autonomous rotation, breathing, and point sizing", () => {
    expect(vertexShader).toContain("uniform float uTime");
    expect(vertexShader).toContain("uniform vec2 uPointer");
    expect(vertexShader).toContain("attribute vec3 tint");
    expect(vertexShader).toContain("attribute float brightness");
    expect(vertexShader).toContain("attribute float phase");
    expect(vertexShader).toContain("attribute float baseSize");
    expect(vertexShader).toMatch(/rotationX|rotateX/);
    expect(vertexShader).toMatch(/rotationY|rotateY/);
    expect(vertexShader).toContain("uReducedMotion");
    expect(vertexShader).toContain("gl_PointSize");
    expect(vertexShader).not.toMatch(/\bfloat\s+active\b/);
    expect(vertexShader).toMatch(/float xAngle\s*=.*sin\(uTime/);
    expect(vertexShader).toMatch(/float yAngle\s*=.*sin\(uTime/);
  });

  it("projects the rotated base position before aspect-correct pointer influence", () => {
    const projection = vertexShader.indexOf("baseClipPosition");
    const distance = vertexShader.indexOf("pointerDistance");

    expect(vertexShader).toContain("uniform vec2 uResolution");
    expect(vertexShader).toMatch(/baseNdc[\s\S]*baseClipPosition\.xy\s*\/\s*baseClipPosition\.w/);
    expect(vertexShader).toMatch(/uResolution\.x\s*\/\s*(max\()?uResolution\.y/);
    expect(projection).toBeGreaterThan(0);
    expect(distance).toBeGreaterThan(projection);
  });

  it("draws soft dots and procedural lambdas from point coordinates and discards empty fragments", () => {
    expect(fragmentShader).toContain("gl_PointCoord");
    expect(fragmentShader).not.toContain("uAtlas");
    expect(fragmentShader).toMatch(/lambdaCoverage\(/);
    expect(fragmentShader).toMatch(/if\s*\(vLambda\s*>\s*0\.5\)/);
    expect(fragmentShader).toContain("discard");
    expect(fragmentShader).toContain("vBrightness");
    expect(fragmentShader).toContain("vRepel");
  });

  it("shoves flake glyphs away from the aspect-correct pointer position", () => {
    expect(vertexShader).toMatch(/pointerDelta\s*=\s*baseNdc\s*-\s*uPointer/);
    expect(vertexShader).toMatch(
      /pointerDistance\s*=\s*length\(pointerDelta\s*\*\s*vec2\(aspect,\s*1\.0\)\)/,
    );
    expect(vertexShader).toMatch(
      /repelField\s*=\s*exp\(-pointerDistance\s*\*\s*pointerDistance[\s\S]*motionEnabled/,
    );
    expect(vertexShader).toMatch(/repelDir\s*=\s*normalize\(pointerDelta/);
    expect(vertexShader).toMatch(/transformed\.xy\s*\+=\s*repelDir\s*\*\s*repel/);
  });

  it("applies the repulsion field to the agent face as well", () => {
    expect(vertexShader).toMatch(/isFace\s*=\s*step\(0\.25,\s*agent\)/);
    expect(vertexShader).toMatch(/float\s+repel\s*=\s*repelField\s*;/);
    expect(vertexShader).not.toMatch(/repelField\s*\*\s*\(1\.0\s*-\s*isFace\)/);
  });

  it("brightens the pushed rim without recoloring it", () => {
    expect(vertexShader).toContain("varying float vRepel");
    expect(fragmentShader).toContain("varying float vRepel");
    expect(fragmentShader).toMatch(/energy\s*=\s*1\.0\s*\+\s*vScan\s*\+\s*vRepel/);
    expect(fragmentShader).toMatch(/gl_FragColor\s*=\s*vec4\(color\s*\*\s*energy/);
  });

  it("sweeps a reduced-motion-gated scan pulse from screen-space rows into the fragment", () => {
    expect(vertexShader).toContain("varying float vScan");
    expect(fragmentShader).toContain("varying float vScan");
    expect(vertexShader).toMatch(/scanCoord\s*=[\s\S]*baseNdc\.y/);
    expect(vertexShader).toMatch(/float\s+scan\s*=[\s\S]*motionEnabled/);
    expect(vertexShader).toContain("vScan = scan");
    expect(fragmentShader).toMatch(/1\.0\s*\+\s*vScan/);
  });

  it("closes agent eyes with a lid curtain, squash, and expressive timing", () => {
    expect(vertexShader).toContain("attribute float agent");
    expect(vertexShader).toContain("attribute float eyeLocalY");
    expect(vertexShader).toMatch(/isEye\s*=\s*step\([\s\S]*agent/);
    expect(vertexShader).toMatch(/isPupil\s*=\s*step\([\s\S]*agent/);
    expect(vertexShader).toContain("uniform vec2 uFaceNdc");
    expect(vertexShader).toMatch(/pointerGaze[\s\S]*uPointer\s*-\s*faceNdc/);
    expect(vertexShader).toMatch(/gaze[\s\S]*pointerGaze/);
    expect(vertexShader).toMatch(/transformed\.xy\s*\+=\s*gaze[\s\S]*isPupil/);
    expect(vertexShader).toMatch(/blinkAmt|agentBlinkAmount/);
    expect(vertexShader).toMatch(/lidY/);
    expect(vertexShader).toMatch(/squash/);
    expect(vertexShader).toMatch(/eyeLocalY/);
    expect(vertexShader).toMatch(/motionEnabled/);
    expect(vertexShader).not.toMatch(/blinkDip/);
    expect(vertexShader).not.toMatch(/vAgentBright\s*=\s*\([\s\S]*\)\s*\*\s*blink\b/);
    expect(fragmentShader).toContain("varying float vAgent");
    expect(fragmentShader).toMatch(/color\s*=\s*mix\(surface,\s*vTint\s*\*\s*vAgentBright\s*\*\s*FACE_GAIN,\s*isAgent\)/);
    expect(fragmentShader).not.toMatch(/amber/i);
  });

  it("squashes sclera toward gaze and shades brows separately from the mouth", () => {
    expect(vertexShader).toContain("attribute float eyeLocalX");
    expect(vertexShader).toMatch(/interestLocal[\s\S]*isSclera/);
    expect(vertexShader).toMatch(/isBrow/);
    expect(vertexShader).toMatch(/isBrow\s*\*\s*1\.0/);
    expect(vertexShader).toMatch(/isMouth\s*\*\s*0\.42/);
  });

  it("morphs brows and mouth from anger and happy uniforms", () => {
    expect(vertexShader).toContain("uniform float uAnger");
    expect(vertexShader).toContain("uniform float uHappy");
    expect(vertexShader).toMatch(/innerBrow[\s\S]*anger/);
    expect(vertexShader).toMatch(/isMouth[\s\S]*happy/);
    expect(vertexShader).toMatch(/anger\s*=\s*clamp\(uAnger[\s\S]*uHappy/);
  });

  it("expands overlapping click pulse rings through the snowflake glyphs", () => {
    expect(vertexShader).toContain("uniform vec2 uPulseOrigins[8]");
    expect(vertexShader).toContain("uniform float uPulseAges[8]");
    expect(vertexShader).toContain("uniform float uPulseScales[8]");
    expect(vertexShader).toMatch(/for\s*\(\s*int\s+i\s*=\s*0;\s*i\s*<\s*8;\s*i\+\+\)/);
    expect(vertexShader).toMatch(/radius\s*=\s*pulseAge\s*\*\s*0\.7\s*\*\s*pulseScale/);
    expect(vertexShader).toMatch(/pulsePush\s*\+=\s*pulseDir/);
    expect(vertexShader).toMatch(/transformed\.xy\s*\+=\s*pulsePush/);
  });

  it("ripples clicks through the slab in depth with lambdas surfacing on the crest", () => {
    expect(vertexShader).toMatch(/const float PULSE_BASE_LIFE = 0\.9000;/);
    expect(vertexShader).toMatch(/wave\s*=\s*envelope\s*\*\s*cos\(x/);
    expect(vertexShader).toMatch(/pulseLift\s*\+=\s*wave/);
    expect(vertexShader).toMatch(/transformed\.z\s*\+=\s*pulseLift\s*\*\s*isFlake/);
    expect(vertexShader).toMatch(/lambdaVisible\s*=\s*max\(buildFlight,\s*crest\)\s*\*\s*isLambda/);
    expect(fragmentShader).toContain("varying float vPulse");
    expect(fragmentShader).toMatch(/vPulse/);
  });

  it("adds copy-happy sparkle and double-blink", () => {
    expect(vertexShader).toContain("uniform float uHappyBlink");
    expect(vertexShader).toMatch(/happyDoubleBlink/);
    expect(vertexShader).toMatch(/sparkle/);
    expect(vertexShader).toMatch(/glint/);
    expect(vertexShader).not.toMatch(/happyShimmer/);
    expect(fragmentShader).not.toMatch(/vHappyShimmer/);
  });

  it("supports idle gaze, curious tilt, sleepy lids, pulse wince, and wake-in", () => {
    expect(vertexShader).toContain("uniform float uSleepy");
    expect(vertexShader).toContain("uniform float uWake");
    expect(vertexShader).toContain("uniform float uPointerBlend");
    expect(vertexShader).toMatch(/idleGaze/);
    expect(vertexShader).toMatch(/tilt/);
    expect(vertexShader).toMatch(/wince/);
    expect(vertexShader).toContain("uniform float uWinceAge");
    expect(vertexShader).toContain("uniform float uBlinkPhase");
    expect(vertexShader).toMatch(/One-shot flinch|uWinceAge/);
    expect(vertexShader).toMatch(/winceActive/);
    expect(vertexShader).toMatch(/uTime\s*\+\s*uBlinkPhase/);
    expect(vertexShader).toMatch(/agentBlinkAmount\([\s\S]*sleepy/);
  });

  it("tints each particle in the site blue with hard tone bands and an on/off glint", () => {
    expect(vertexShader).toContain("vTint = tint");
    expect(vertexShader).toMatch(/band\s*=\s*floor\(tone/);
    expect(vertexShader).toMatch(/vGlint\s*=\s*step\(/);
    expect(fragmentShader).toMatch(/surface\s*=\s*mix\(vTint\s*\*\s*vLevel/);
  });

  it("places six weaved lambda bodies from a per-particle body index", () => {
    expect(vertexShader).toContain("attribute float body");
    expect(vertexShader).toMatch(/vec3 rotateAbout\(/);
    expect(vertexShader).toMatch(/roll\s*=\s*WEAVE_TILT/);
    expect(vertexShader).toMatch(/bodyPosition\s*=\s*rotateAbout\(position\s*-\s*bodyCenter,\s*rollAxis,\s*roll\)/);
    expect(vertexShader).toMatch(/bodyNormal\s*=\s*rotateAbout\(normal,\s*rollAxis,\s*roll\)/);
    expect(vertexShader).toMatch(/ring\s*=\s*rotate2d\(\(body\s*\+\s*uGen\s*\+\s*switchEase\)\s*\*\s*ARM_ANGLE\)/);
    // centroid is reserved in GLSL ES 3.00, which three compiles ShaderMaterial as on WebGL2.
    expect(vertexShader).not.toMatch(/\b(?:float|vec[234]|mat[234])\s+centroid\b/);
    expect(vertexShader).toMatch(/const vec2 LAMBDA_CENTROID = vec2\(-?\d+\.\d{4}, -?\d+\.\d{4}\);/);
  });

  it("stipples tone by particle density, keeps edges solid, and hides back faces", () => {
    expect(vertexShader).toMatch(/edge\s*=\s*\(1\.0\s*-\s*smoothstep\([^;]*abs\(normal\.z\)\)\)/);
    expect(vertexShader).toMatch(/density\s*=\s*mix\(1\.0,\s*max\(faceDensity,\s*edge\),\s*settled\)/);
    expect(vertexShader).toMatch(/stippleKeep\s*=\s*step\(hash11\([^;]*\),\s*density\)/);
    expect(vertexShader).toMatch(/frontFacing\s*=\s*mix\(step\([^;]*facing\)/);
    expect(vertexShader).toMatch(/flakeScale\s*=\s*\(dotScale\s*\*\s*stippleKeep/);
  });

  it("draws soft gaussian dots that glow additively, with fuzzed silhouettes", () => {
    expect(fragmentShader).toMatch(/alpha\s*=\s*exp\(-r\s*\*\s*r/);
    expect(fragmentShader).toMatch(/gl_FragColor\s*=\s*vec4\(color\s*\*\s*energy\s*\*\s*mix\(DOT_GAIN,\s*1\.0,\s*isAgent\),\s*alpha\)/);
    expect(vertexShader).toMatch(/bodyPosition\s*\+=\s*bodyNormal\s*\*\s*fuzz[^;]*SURFACE_FUZZ/);
    expect(vertexShader).not.toMatch(/uFocusDistance|\bblur\b/);
  });

  it("flies each body in and condenses its particles, gated by reduced motion", () => {
    expect(vertexShader).toContain("uniform float uBuildAge");
    expect(vertexShader).toContain("attribute float buildDelay");
    expect(vertexShader).toMatch(/bodyBuildT\s*=\s*mix\(1\.0,[\s\S]*body\s*\*\s*BUILD_BODY_STAGGER[\s\S]*flakeMotion\)/);
    expect(vertexShader).toMatch(/buildT\s*=\s*mix\(1\.0,[\s\S]*uBuildAge\s*-\s*buildDelay[\s\S]*flakeMotion\)/);
    expect(vertexShader).toMatch(/bodyPosition\s*\+=\s*scatterDir\s*\*\s*scatter/);
    expect(vertexShader).toMatch(/flakeMotion\s*=\s*isFlake\s*\*\s*motion/);
  });

  it("switches generations by rolling each body in a sweep while the ring turns one body", () => {
    expect(vertexShader).toContain("uniform float uSwitchAge");
    expect(vertexShader).toContain("uniform float uGen");
    expect(vertexShader).toMatch(/order\s*=\s*mod\(body\s*\+\s*uGen\s*-\s*LEFT_BODY/);
    expect(vertexShader).toMatch(/switchDelay\s*=\s*order\s*\*\s*SWITCH_BODY_STAGGER/);
    expect(vertexShader).toMatch(/roll\s*=[^;]*switchEase\s*\*\s*2\.0\s*\*\s*PI/);
    expect(vertexShader).toMatch(/vPulse\s*=\s*pulse\s*\+\s*buildFlash\s*\+\s*switchFlash/);
    expect(vertexShader).toMatch(/const float BUILD_FLIGHT = \d+\.\d{4};/);
  });

  it("surfaces lambda glyphs only in the build clouds or on a ripple crest", () => {
    expect(vertexShader).toContain("attribute float kind");
    expect(vertexShader).toMatch(/isLambda\s*=\s*step\(0\.5,\s*kind\)\s*\*\s*isFlake/);
    expect(vertexShader).toMatch(/lambdaScale\s*=\s*max\(buildFlight\s*\*\s*0\.5,\s*crest\s*\*\s*0\.5\)/);
    expect(vertexShader).not.toMatch(/\blens\b/);
  });

  it("parts the flake around the cursor while the face only flinches", () => {
    expect(vertexShader).toMatch(/repelRadius\s*=\s*mix\(0\.10,\s*0\.11,\s*isFlake\)/);
    expect(vertexShader).toMatch(/transformed\.xy\s*\+=\s*repelDir\s*\*\s*repel\s*\*\s*mix\(0\.02,\s*0\.045,\s*isFlake\)/);
  });
});
