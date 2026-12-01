import { PULSE_BASE_LIFE } from "./faceMood";
import { FACE_DROP, LAMBDA_CENTROID, SITE_BLUE } from "./snowflakeGeometry";
import {
  BODY_COUNT,
  BUILD_BODY_STAGGER,
  BUILD_FLIGHT,
  LEFT_BODY,
  SWITCH_BODY_STAGGER,
  SWITCH_FLIGHT,
  SWITCH_SWEEP,
} from "./snowflakeTimeline";

const glslFloat = (value: number) => value.toFixed(4);

/** Radians each lambda body tilts about its radial axis to weave over and under its neighbors. */
export const WEAVE_TILT = 0.14;

export const vertexShader = /* glsl */ `
const float PI = 3.14159265;
const float ARM_ANGLE = 1.04719755;
const float BODY_COUNT = ${glslFloat(BODY_COUNT)};
const float LEFT_BODY = ${glslFloat(LEFT_BODY)};
const float BUILD_BODY_STAGGER = ${glslFloat(BUILD_BODY_STAGGER)};
const float BUILD_FLIGHT = ${glslFloat(BUILD_FLIGHT)};
const float SWITCH_BODY_STAGGER = ${glslFloat(SWITCH_BODY_STAGGER)};
const float SWITCH_FLIGHT = ${glslFloat(SWITCH_FLIGHT)};
const float SWITCH_SWEEP = ${glslFloat(SWITCH_SWEEP)};
const float PULSE_BASE_LIFE = ${glslFloat(PULSE_BASE_LIFE)};
const vec2 LAMBDA_CENTROID = vec2(${glslFloat(LAMBDA_CENTROID[0])}, ${glslFloat(LAMBDA_CENTROID[1])});
const float WEAVE_TILT = ${glslFloat(WEAVE_TILT)};
const float STIPPLE_FLOOR = 0.12;
const float SURFACE_FUZZ = 0.015;
const float FACE_DROP = ${glslFloat(FACE_DROP)};
const float SITE_BLUE_B = ${glslFloat(SITE_BLUE[2])};

uniform float uTime;
uniform vec2 uPointer;
uniform vec2 uFaceNdc;
uniform float uReducedMotion;
uniform float uPointScale;
uniform vec2 uResolution;
uniform float uAnger;
uniform float uHappy;
uniform float uHappyBlink;
uniform float uSleepy;
uniform float uWake;
uniform float uPointerBlend;
uniform float uWinceAge;
uniform float uBlinkPhase;
uniform vec2 uPulseOrigins[8];
uniform float uPulseAges[8];
uniform float uPulseScales[8];
uniform float uBuildAge;
uniform float uSwitchAge;
uniform float uGen;

attribute vec3 tint;
attribute float body;
attribute float angle;
attribute float kind;
attribute float buildDelay;
attribute float brightness;
attribute float phase;
attribute float baseSize;
attribute float agent;
attribute float eyeLocalX;
attribute float eyeLocalY;

varying vec3 vTint;
varying float vLambda;
varying float vAngle;
varying float vPointSize;
varying float vBrightness;
varying float vLevel;
varying float vGlint;
varying float vScan;
varying float vAgent;
varying float vAgentBright;
varying float vRepel;
varying float vPulse;

mat3 rotationX(float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return mat3(1.0, 0.0, 0.0, 0.0, c, -s, 0.0, s, c);
}

mat3 rotationY(float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return mat3(c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c);
}

float hash11(float n) {
  return fract(sin(n) * 43758.5453123);
}

// Rodrigues rotation of v about the unit axis k.
vec3 rotateAbout(vec3 v, vec3 k, float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
}

mat2 rotate2d(float angle) {
  float c = cos(angle);
  float s = sin(angle);
  return mat2(c, s, -s, c);
}

float easeInOutCubic(float t) {
  return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) * 0.5;
}

float blinkShape(float x) {
  float close = smoothstep(0.0, 0.28, x);
  float open = 1.0 - smoothstep(0.42, 1.0, x);
  return min(close, open);
}

float agentBlinkAmount(float time, float sleepy, float motionEnabled) {
  float rate = mix(0.19, 0.08, sleepy);
  float epoch = floor(time * rate);
  float cycle = fract(time * rate);
  float openStart = mix(0.88, 0.78, sleepy) + hash11(epoch) * 0.05;
  float x = clamp((cycle - openStart) / max(1e-3, 1.0 - openStart), 0.0, 1.0);
  float primary = blinkShape(x) * step(openStart, cycle);

  float fireDouble = step(0.72, hash11(epoch + 17.0)) * (1.0 - sleepy);
  float doubleStart = openStart - 0.07;
  float xDouble = clamp((cycle - doubleStart) / 0.07, 0.0, 1.0);
  float secondary = blinkShape(xDouble) * step(doubleStart, cycle) * step(cycle, openStart + 0.02) * fireDouble;

  return max(primary, secondary) * motionEnabled;
}

float happyDoubleBlink(float age, float motionEnabled) {
  if (age < 0.0) return 0.0;
  float first = blinkShape(clamp(age / 0.15, 0.0, 1.0)) * step(age, 0.15);
  float second = blinkShape(clamp((age - 0.2) / 0.17, 0.0, 1.0)) * step(0.2, age) * step(age, 0.4);
  return max(first, second) * motionEnabled;
}

void main() {
  float motionEnabled = (1.0 - uReducedMotion) * clamp(uWake, 0.0, 1.0);
  float sleepy = clamp(uSleepy, 0.0, 1.0) * motionEnabled;
  float isEye = step(0.9, agent) * (1.0 - step(2.5, agent));
  float isPupil = step(1.5, agent) * (1.0 - step(2.5, agent));
  float isSclera = isEye * (1.0 - isPupil);
  float isBrow = step(2.5, agent);
  float isMouth = step(0.25, agent) * (1.0 - step(0.9, agent));
  float isFace = step(0.25, agent);
  float isFlake = 1.0 - isFace;
  float isLambda = step(0.5, kind) * isFlake;
  float motion = 1.0 - uReducedMotion;

  // One-shot flinch driven by JS (refractory so stacked clicks don't chop).
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 faceNdc = uFaceNdc;
  float wince = 0.0;
  float winceActive = 0.0;
  if (uWinceAge >= 0.0 && uWinceAge < 0.42) {
    float t = uWinceAge / 0.42;
    wince = smoothstep(0.0, 0.06, t) * (1.0 - smoothstep(0.32, 0.88, t)) * 0.7 * motionEnabled;
    winceActive = 1.0;
  }
  // Mute idle/happy blinks during a wince; JS also phase-shifts so the next blink is deferred.
  float blinkAmt = max(
    agentBlinkAmount(uTime + uBlinkPhase, sleepy, motionEnabled),
    happyDoubleBlink(uHappyBlink, motionEnabled)
  ) * (1.0 - winceActive);
  blinkAmt = max(blinkAmt, sleepy * 0.28 * (1.0 - winceActive));
  blinkAmt = max(blinkAmt, wince * 0.55);
  // Load: the eyes stay shut while the face condenses, then open as it wakes.
  float bootLid = (1.0 - smoothstep(0.45, 1.0, clamp(uWake, 0.0, 1.0))) * motion;
  blinkAmt = max(blinkAmt, bootLid);
  float squash = mix(1.0, 0.18, blinkAmt * blinkAmt);

  float pulse = 0.0;
  float pulseCrest = 0.0;
  vec2 pulsePush = vec2(0.0);
  float pulseLift = 0.0;

  float anger = clamp(uAnger, 0.0, 1.0) * (1.0 - clamp(uHappy, 0.0, 1.0)) * motionEnabled;
  float happy = clamp(uHappy, 0.0, 1.0) * motionEnabled;
  float arcT = eyeLocalX;
  float innerBrow = clamp(mix(arcT, -arcT, step(0.0, position.x)), 0.0, 1.0);
  float outerBrow = clamp(mix(-arcT, arcT, step(0.0, position.x)), 0.0, 1.0);

  vec3 facePosition = position;
  facePosition.y += eyeLocalY * (squash - 1.0) * isEye;
  facePosition.y += isBrow * (
    anger * (-0.028 * innerBrow + 0.01 * outerBrow)
    + happy * (0.028 + 0.018 * (1.0 - arcT * arcT))
    + sleepy * (-0.01 * (1.0 - abs(arcT)))
    + wince * (-0.035 * innerBrow - 0.012 * (1.0 - abs(arcT)))
  );
  facePosition.y += isMouth * (
    anger * (0.045 * (1.0 - arcT * arcT) - 0.012)
    + happy * (-0.042 * (1.0 - arcT * arcT))
    + wince * (0.022 * (1.0 - arcT * arcT) + 0.005)
  );
  // Soft cheek pinch / eye pull-in so stacked pulses read as a flinch, not just a blink.
  facePosition.x += isEye * wince * (-0.008 * sign(position.x + 1e-5));
  facePosition.y += isEye * wince * 0.004;

  float pointerBlend = clamp(uPointerBlend, 0.0, 1.0);
  float pointerInRange = step(max(abs(uPointer.x), abs(uPointer.y)), 1.45);
  float pointerLive = pointerInRange * pointerBlend;
  float faceDist = length((uPointer - faceNdc) * vec2(aspect, 1.0));
  float nearFace = pointerLive * (1.0 - smoothstep(0.22, 0.58, faceDist));
  vec2 idleGaze = vec2(
    sin(uTime * 0.22) * 0.28 + sin(uTime * 0.09 + 1.7) * 0.12,
    sin(uTime * 0.17 + 0.8) * 0.18 + sin(uTime * 0.07 + 2.1) * 0.06
  ) * motionEnabled * (1.0 - sleepy * 0.55);
  // Gaze from face→pointer, not absolute NDC (face sits right of center on desktop).
  vec2 pointerGaze = clamp((uPointer - faceNdc) * vec2(aspect, 1.0), -1.0, 1.0) * motionEnabled;
  // Softly crossfade to idle after the cursor leaves the window.
  vec2 gaze = mix(idleGaze, pointerGaze, pointerBlend);
  // Switch: the eyes follow each lambda around the ring as it rolls, then the face bounces as the
  // last one lands.
  float switchWatch = 0.0;
  float faceBounce = 0.0;
  if (uSwitchAge >= 0.0) {
    float watched = clamp((uSwitchAge - SWITCH_FLIGHT * 0.5) / SWITCH_BODY_STAGGER, 0.0, BODY_COUNT - 1.0);
    float watchAngle = (LEFT_BODY + watched + 0.5) * ARM_ANGLE;
    switchWatch = smoothstep(0.0, 0.2, uSwitchAge)
      * (1.0 - smoothstep(SWITCH_SWEEP + SWITCH_FLIGHT, SWITCH_SWEEP + SWITCH_FLIGHT + 0.25, uSwitchAge))
      * motionEnabled;
    gaze = mix(gaze, vec2(cos(watchAngle), sin(watchAngle)) * 0.85, switchWatch);
    float landed = (uSwitchAge - SWITCH_SWEEP - SWITCH_FLIGHT) / 0.12;
    faceBounce = exp(-landed * landed) * 0.08 * motionEnabled;
  }
  float gazeStrength = length(gaze) * (1.0 - blinkAmt);
  vec2 gazeDir = normalize(gaze + vec2(1e-5, 1e-5));
  vec2 eyeLocal = vec2(eyeLocalX, eyeLocalY);
  float along = dot(eyeLocal, gazeDir);
  float perp = dot(eyeLocal, vec2(-gazeDir.y, gazeDir.x));
  float alongScale = mix(1.0, 1.05, gazeStrength * mix(0.55, 1.0, pointerBlend));
  float perpScale = mix(1.0, 0.92, gazeStrength * mix(0.55, 1.0, pointerBlend));
  vec2 interestLocal = gazeDir * along * alongScale + vec2(-gazeDir.y, gazeDir.x) * perp * perpScale;
  facePosition.xy += (interestLocal - eyeLocal) * isSclera;

  float tilt = gaze.x * 0.078 * nearFace * (1.0 - sleepy) * motionEnabled;
  vec2 faceCenter = vec2(0.0, 0.08 - FACE_DROP);
  vec2 faceDelta = facePosition.xy - faceCenter;
  float tiltC = cos(tilt);
  float tiltS = sin(tilt);
  facePosition.xy = faceCenter + vec2(
    tiltC * faceDelta.x - tiltS * faceDelta.y,
    tiltS * faceDelta.x + tiltC * faceDelta.y
  ) * isFace + facePosition.xy * (1.0 - isFace);
  facePosition.xy += vec2(gaze.x, gaze.y) * 0.007 * isFace * nearFace * (1.0 - sleepy) * motionEnabled;
  facePosition.xy += (facePosition.xy - faceCenter) * faceBounce * isFace;
  // Load: the face condenses out of a scatter of its own particles as it wakes, like the lambdas.
  float faceGather = (1.0 - clamp(uWake, 0.0, 1.0)) * motion * isFace;
  vec3 faceScatter = vec3(hash11(phase * 3.1), hash11(phase * 5.7), hash11(phase * 9.3)) - 0.5;
  facePosition += faceScatter * faceGather * faceGather * 0.6;

  float flakeMotion = isFlake * motion;

  // Build: the bodies fly in one after another, each condensing out of a scatter of its particles.
  float bodyBuildT = mix(1.0, clamp((uBuildAge - body * BUILD_BODY_STAGGER) / BUILD_FLIGHT, 0.0, 1.0), flakeMotion);
  float bodyBuildEase = 1.0 - pow(1.0 - bodyBuildT, 3.0);
  float buildT = mix(1.0, clamp((uBuildAge - buildDelay) / BUILD_FLIGHT, 0.0, 1.0), flakeMotion);
  float buildEase = 1.0 - pow(1.0 - buildT, 3.0);
  float buildFlight = sin(buildT * PI);
  float arrived = smoothstep(0.0, 0.12, buildT);
  float buildLand = (uBuildAge - buildDelay - BUILD_FLIGHT) / 0.12;
  float buildFlash = exp(-buildLand * buildLand) * flakeMotion;

  // Switch: body by body from the left, each lambda barrel-rolls about its own axis while the
  // ring turns one body, so light and dark trade places for the next generation.
  float switchT = 0.0;
  float switchFlash = 0.0;
  if (uSwitchAge >= 0.0) {
    float order = mod(body + uGen - LEFT_BODY + BODY_COUNT, BODY_COUNT);
    float switchDelay = order * SWITCH_BODY_STAGGER;
    switchT = clamp((uSwitchAge - switchDelay) / SWITCH_FLIGHT, 0.0, 1.0) * flakeMotion;
    float switchLand = (uSwitchAge - switchDelay - SWITCH_FLIGHT) / 0.1;
    switchFlash = exp(-switchLand * switchLand) * flakeMotion;
  }
  float switchEase = easeInOutCubic(switchT);
  float switchFlight = sin(switchT * PI);

  // Weave: each body tilts about the radial axis through its centroid, riding over its neighbor
  // on one side and under it on the other. The build tumble and switch roll share that axis.
  vec3 bodyCenter = vec3(LAMBDA_CENTROID, 0.0);
  vec3 rollAxis = normalize(bodyCenter);
  float roll = WEAVE_TILT + switchEase * 2.0 * PI - (1.0 - bodyBuildEase) * 1.5 * PI;
  vec3 bodyPosition = rotateAbout(position - bodyCenter, rollAxis, roll) + bodyCenter;
  vec3 bodyNormal = rotateAbout(normal, rollAxis, roll);
  mat2 ring = rotate2d((body + uGen + switchEase) * ARM_ANGLE);
  bodyPosition.xy = ring * bodyPosition.xy;
  bodyNormal.xy = ring * bodyNormal.xy;
  vec2 outward = ring * normalize(LAMBDA_CENTROID);
  float away = 1.0 - bodyBuildEase;
  bodyPosition += vec3(outward * 1.2, 0.6) * away;
  bodyPosition.z += switchFlight * 0.3;
  vec3 scatterDir = vec3(hash11(phase * 3.1), hash11(phase * 5.7), hash11(phase * 9.3)) - 0.5;
  // Surface fuzz: particles drift off the solid along their normal and a little sideways, so the
  // silhouettes dissolve into a haze instead of cutting a hard line.
  float fuzz = hash11(phase * 7.7) - 0.5;
  bodyPosition += bodyNormal * fuzz * fuzz * sign(fuzz) * SURFACE_FUZZ * 4.0 + scatterDir * SURFACE_FUZZ * 0.6;
  float scatter = (1.0 - buildEase) * (1.0 - buildEase);
  bodyPosition += scatterDir * scatter * 0.9;
  vec3 localPosition = mix(facePosition, bodyPosition, isFlake);
  vec3 localNormal = mix(vec3(0.0, 0.0, 1.0), bodyNormal, isFlake);

  float xAngle = 0.42 + sin(uTime * 0.19) * 0.14 * motionEnabled;
  // No phase offset — keeps orientation continuous when the local clock starts at 0.
  float yAngle = -0.32 + sin(uTime * 0.16) * 0.26 * motionEnabled;
  mat3 flakeRotation = rotationY(yAngle) * rotationX(xAngle);
  vec3 rotatedPosition = flakeRotation * localPosition;
  float breathing = 1.0 + sin(uTime * 0.42) * 0.01 * motionEnabled;
  vec3 basePosition = rotatedPosition * breathing;
  vec4 baseViewPosition = modelViewMatrix * vec4(basePosition, 1.0);
  vec4 baseClipPosition = projectionMatrix * baseViewPosition;
  vec2 baseNdc = baseClipPosition.xy / baseClipPosition.w;
  float scanCoord = baseNdc.y * -0.5 + 0.5;
  float scanHead = fract(uTime * 0.16);
  float scanGap = abs(scanCoord - scanHead);
  scanGap = min(scanGap, 1.0 - scanGap);
  float scan = exp(-(scanGap * scanGap) / (0.11 * 0.11)) * 0.3 * motionEnabled;

  // Stipple shading, like a terminal render: tone comes from how many pixels survive, not from
  // blending. Lit faces stay dense, faces turned from the key light thin out, and the side walls
  // and bevels always draw at full brightness so every solid keeps a crisp outline.
  vec3 surfaceNormal = normalize(flakeRotation * localNormal);
  vec3 viewDir = normalize(-baseViewPosition.xyz);
  vec3 keyDir = normalize(vec3(-0.45, 0.65, 0.6));
  float facing = dot(surfaceNormal, viewDir);
  float diffuse = max(dot(surfaceNormal, keyDir), 0.0);
  float specular = pow(max(dot(surfaceNormal, normalize(keyDir + viewDir)), 0.0), 40.0);
  float edge = (1.0 - smoothstep(0.55, 0.85, abs(normal.z))) * isFlake;
  float tone = clamp(0.2 + 0.85 * diffuse, 0.0, 1.0);
  float settled = 1.0 - clamp(scatter * 4.0, 0.0, 1.0);
  // Dark bodies also print sparser, so the logo's alternation reads as halftone density too.
  float bodyShade = clamp(tint.b / SITE_BLUE_B, 0.0, 1.0);
  float faceDensity = mix(STIPPLE_FLOOR, 1.0, tone) * mix(0.45, 1.0, smoothstep(0.55, 1.0, bodyShade));
  float density = mix(1.0, max(faceDensity, edge), settled);
  float stippleKeep = step(hash11(phase * 13.7 + 0.31), density);
  // Back-facing surface particles drop out once a body has condensed, so each solid reads opaque.
  float frontFacing = mix(step(0.02, facing), 1.0, 1.0 - settled);

  vec2 pointerDelta = baseNdc - uPointer;
  float pointerDistance = length(pointerDelta * vec2(aspect, 1.0));
  // The flake parts around the cursor; the face only flinches a little.
  float repelRadius = mix(0.10, 0.11, isFlake);
  float repelField = exp(-pointerDistance * pointerDistance / (repelRadius * repelRadius)) * motionEnabled * pointerLive;
  vec2 repelDir = normalize(pointerDelta + vec2(1e-5, 1e-5));
  float repel = repelField;

  // Click ripple: a damped wave packet runs outward across the bodies, lifting particles toward
  // the camera on its crest (where tiny lambdas surface) and sinking them in its trough.
  for (int i = 0; i < 8; i++) {
    float pulseAge = uPulseAges[i];
    float pulseScale = max(uPulseScales[i], 1.0);
    float stack = clamp((pulseScale - 1.0) / 5.0, 0.0, 1.0);
    float pulseLife = PULSE_BASE_LIFE * mix(1.0, 1.35, stack);
    if (pulseAge >= 0.0 && pulseAge < pulseLife) {
      vec2 pulseOrigin = uPulseOrigins[i];
      float t = pulseAge / pulseLife;
      float radius = pulseAge * 0.7 * pulseScale;
      float pulseDist = length((baseNdc - pulseOrigin) * vec2(aspect, 1.0));
      float x = pulseDist - radius;
      float packetWidth = 0.07 * mix(1.0, 1.5, stack);
      float envelope = exp(-x * x / (packetWidth * packetWidth));
      float decay = (1.0 - t) * (1.0 - t);
      float wave = envelope * cos(x * 34.0) * decay * motionEnabled;
      vec2 pulseDir = normalize(baseNdc - pulseOrigin + vec2(1e-5, 1e-5));
      float amp = mix(1.0, 1.6, stack);
      pulse += max(wave, 0.0);
      pulseCrest = max(pulseCrest, wave);
      pulsePush += pulseDir * wave * 0.012 * amp;
      pulseLift += wave * 0.11 * amp;
    }
  }

  vec3 transformed = basePosition;
  transformed.xy += repelDir * repel * mix(0.02, 0.045, isFlake);
  transformed.xy += pulsePush;
  transformed.z += pulseLift * isFlake;
  transformed.xy += gaze * mix(0.032, 0.024, pointerBlend) * isPupil;

  float openLid = mix(0.055, 0.018, sleepy);
  float lidY = mix(openLid, -0.05, blinkAmt);
  float lidVisible = 1.0 - isEye + isEye * smoothstep(lidY + 0.008, lidY - 0.006, eyeLocalY);
  float glint = happy * isPupil * smoothstep(0.012, 0.0, length(eyeLocal - vec2(0.007, 0.009)));
  float sparkle = happy * isPupil * (0.35 + 0.65 * (0.5 + 0.5 * sin(uTime * 16.0 + phase * 8.0)));
  sparkle = max(sparkle, glint * 1.4);

  vec4 viewPosition = modelViewMatrix * vec4(transformed, 1.0);
  gl_Position = projectionMatrix * viewPosition;
  float wake = clamp(uWake, 0.0, 1.0);
  float faceScale = lidVisible * (1.0 + sparkle * 0.4) * step(0.001, wake);
  // Lambda glyphs only surface in the scattered build clouds and, small, on a ripple crest.
  float crest = clamp(pulseCrest, 0.0, 1.0);
  float lambdaVisible = max(buildFlight, crest) * isLambda;
  float lambdaScale = max(buildFlight * 0.5, crest * 0.5) * isLambda;
  float dotScale = (1.0 - isLambda) * (1.0 + crest * 0.5);
  float flakeScale = (dotScale * stippleKeep + lambdaScale) * arrived * frontFacing;
  float sizeScale = mix(faceScale, flakeScale, isFlake);
  float pointSize = baseSize * uPointScale * (2.25 / max(0.5, -viewPosition.z)) * sizeScale;
  gl_PointSize = sizeScale > 0.001 ? max(pointSize, 1.0) : 0.0;
  vPointSize = gl_PointSize;
  vTint = tint;
  vLambda = isLambda;
  // Flying lambda glyphs tumble and land upright.
  float tumble = (1.0 - buildEase) * (hash11(phase * 5.3) - 0.5) * 2.0 * PI;
  vAngle = angle + tumble;
  float flakeBright = mix(1.0, lambdaVisible, isLambda);
  vBrightness = brightness * mix(mix(0.15, 1.0, wake), flakeBright, isFlake);
  // Three hard tone bands, edges on top, and a glint that is either on or off.
  float band = floor(tone * 2.999) / 2.0;
  vLevel = mix(1.0, max(mix(0.5, 1.0, band), edge * 0.95), isFlake);
  vGlint = step(0.6, specular) * settled * isFlake;
  vScan = scan;
  vAgent = agent;
  vAgentBright =
    (isPupil * 1.25 + isSclera * 0.4) * mix(1.0, 0.9, blinkAmt) * lidVisible
    + isPupil * sparkle * 1.1 * lidVisible
    + isBrow * 1.0
    + isMouth * 0.42;
  vRepel = repel;
  vPulse = pulse + buildFlash + switchFlash * 1.4;
}
`;

export const fragmentShader = /* glsl */ `
const float FACE_GAIN = 1.25;
// Additive dots stack where they overlap, so each one contributes only part of the final tone.
const float DOT_GAIN = 0.95;

varying vec3 vTint;
varying float vLambda;
varying float vAngle;
varying float vPointSize;
varying float vBrightness;
varying float vLevel;
varying float vGlint;
varying float vScan;
varying float vAgent;
varying float vAgentBright;
varying float vRepel;
varying float vPulse;

float sdSegment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}

// Upright lambda in [-0.5, 0.5]: long leg, short leg, and the top hook.
float lambdaCoverage(vec2 p, float aa) {
  float d = sdSegment(p, vec2(-0.2, 0.4), vec2(0.28, -0.4));
  d = min(d, sdSegment(p, vec2(0.04, 0.0), vec2(-0.26, -0.4)));
  d = min(d, sdSegment(p, vec2(-0.2, 0.4), vec2(-0.3, 0.4)));
  return 1.0 - smoothstep(0.065 - aa, 0.065 + aa, d);
}

void main() {
  vec2 p = gl_PointCoord - 0.5;
  p.y = -p.y;
  float alpha;
  if (vLambda > 0.5) {
    float c = cos(vAngle);
    float s = sin(vAngle);
    vec2 q = vec2(c * p.x + s * p.y, -s * p.x + c * p.y) * 1.15;
    alpha = lambdaCoverage(q, 1.2 / max(vPointSize, 1.0));
  } else {
    // A small bright core with a gaussian falloff, so neighbors bleed into a soft phosphor glow.
    float r = length(p) * 2.0;
    alpha = exp(-r * r * 2.2);
  }
  if (alpha < 0.03) discard;
  float isAgent = step(0.25, vAgent);
  float energy = 1.0 + vScan + vRepel * 0.15 + vPulse * 0.55;
  vec3 surface = mix(vTint * vLevel * vBrightness, vec3(0.86, 0.95, 1.0), vGlint);
  surface = mix(surface, vec3(0.86, 0.94, 1.0) * vBrightness, vLambda * 0.5);
  // Opaque dots no longer stack into a glow, so the face needs its own gain to read.
  vec3 color = mix(surface, vTint * vAgentBright * FACE_GAIN, isAgent);
  gl_FragColor = vec4(color * energy * mix(DOT_GAIN, 1.0, isAgent), alpha);
}
`;
