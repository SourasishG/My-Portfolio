uniform sampler2D uColorMap;
uniform sampler2D uLuminanceMap;
uniform sampler2D uAlphaMap;
uniform sampler2D uWeightMap;

uniform float uProgress;
uniform float uTime;
uniform vec2 uPointer;
uniform float uPointerStrength;
uniform float uPointSizeBase;
uniform float uPixelRatio;
uniform float uDotPitchPx;
uniform float uBaseCamZ;

uniform float uPhaseIdleEnd;
uniform float uPhaseDissolveEnd;
uniform float uPhaseWaveEnd;
uniform float uWaveSpreadX;
uniform float uWaveSpreadY;
uniform float uEnableWave;
uniform float uCurlScale;
uniform float uShearAmp;

attribute vec2 aGridUv;
attribute vec3 aSeed;
attribute float aIsBgGrid;

varying vec3 vColor;
varying float vLum;
varying float vAlphaMask;
varying float vTravel;
varying float vCoreWeight;
varying float vWaveMix;
varying float vPointerFocus;
varying float vEdgeRim;
varying float vGlobalFade;
varying float vBgDot;

// 3D Simplex Noise (self-contained single-draw-call GPU noise)
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(
             i.z + vec4(0.0, i1.z, i2.z, 1.0))
           + i.y + vec4(0.0, i1.y, i2.y, 1.0))
           + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x;
  p1 *= norm.y;
  p2 *= norm.z;
  p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

void main() {
  // Match circular aperture framing from Hero compass dial (scale 1.02 + slight downward centering)
  vec2 framedUv = (aGridUv - vec2(0.5, 0.47)) / 1.02 + vec2(0.5, 0.5);
  float inBounds =
    step(0.0, framedUv.x) *
    step(framedUv.x, 1.0) *
    step(0.0, framedUv.y) *
    step(framedUv.y, 1.0);
  vec2 clampedUv = clamp(framedUv, 0.0, 1.0);

  float rawAlpha = texture2D(uAlphaMap, clampedUv).r * inBounds;
  float distFromCircleCenter = length(aGridUv - 0.5);
  float circleClip = 1.0 - smoothstep(0.468, 0.494, distFromCircleCenter);
  float activeMask = rawAlpha * circleClip;

  // Background regular fine dot grid inside compass circle ONLY at rest (fades out softly on scroll)
  if (activeMask < 0.08) {
    float bgFade = (1.0 - smoothstep(0.08, 0.30, uProgress)) * (1.0 - smoothstep(0.28, 0.475, distFromCircleCenter));
    if (aIsBgGrid > 0.5 && circleClip > 0.35 && bgFade > 0.01) {
      vec4 mvBg = modelViewMatrix * vec4(aGridUv.x - 0.5, aGridUv.y - 0.5, 0.0, 1.0);
      gl_Position = projectionMatrix * mvBg;
      gl_PointSize = clamp(uDotPitchPx * 0.72 * uPixelRatio, 1.2, 4.5);
      vBgDot = 1.0;
      vGlobalFade = bgFade;
      vColor = vec3(0.95);
      vLum = 0.0;
      vAlphaMask = 1.0;
      vTravel = 0.0;
      vCoreWeight = 0.0;
      vWaveMix = 0.0;
      vPointerFocus = 0.0;
      vEdgeRim = 0.0;
      return;
    }
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vBgDot = 0.0;
    return;
  }
  vBgDot = 0.0;

  vec3 photoColor = texture2D(uColorMap, clampedUv).rgb;
  float lum = texture2D(uLuminanceMap, clampedUv).r;
  float weight = texture2D(uWeightMap, clampedUv).r;

  // Slightly lift silhouette rim highlight along hair/shoulder edges at rest
  float alphaLeft = texture2D(uAlphaMap, clamp(clampedUv - vec2(0.012, 0.0), 0.0, 1.0)).r;
  float edgeRim = clamp((rawAlpha - alphaLeft) * 1.8, 0.0, 1.0);

  // Per-point ordered break delay:
  // Outer edges/shoulders (weight ~ 0) release right after idleEnd (~0.10-0.18).
  // Core face features (weight ~ 1) release last (~0.42-0.56).
  float jitter = (aSeed.x - 0.5) * 0.08;
  float delay = mix(uPhaseIdleEnd * 0.85, uPhaseDissolveEnd * 0.92, weight) + jitter;
  delay = clamp(delay, 0.04, 0.72);
  float breakWidth = mix(0.24, 0.34, weight);

  float localBreak = smoothstep(delay, delay + breakWidth, uProgress);
  float waveMix = uEnableWave > 0.5
    ? smoothstep(0.52, 0.80, uProgress)
    : 0.0;
  float endFade = 1.0 - smoothstep(
    uEnableWave > 0.5 ? uPhaseWaveEnd : 0.58,
    uEnableWave > 0.5 ? 0.99 : 0.86,
    uProgress
  );

  // If completely faded at bottom, short-circuit GPU work cleanly
  if (endFade <= 0.002) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    return;
  }

  // Base resting position in normalized [-0.5, 0.5]^2 plane
  vec3 pos = vec3(aGridUv.x - 0.5, aGridUv.y - 0.5, weight * 0.065);

  // Subtle idle breathing pulse at rest
  float idleWeight = 1.0 - waveMix;
  pos.xy *= 1.0 + sin(uTime * 0.8 + aGridUv.y * 2.5) * 0.003 * idleWeight;

  // Subtle fine-pointer reaction: gentle 3-4 px ripple + denser clarity boost (never punching a hole)
  float pointerGate = smoothstep(0.01, 0.06, length(uPointer)) * (1.0 - waveMix);
  vec2 deltaPointer = pos.xy - uPointer;
  float distPointer = length(deltaPointer);
  float pushInfluence = (1.0 - smoothstep(0.0, 0.17, distPointer)) * uPointerStrength * pointerGate;
  vec2 pushDir = normalize(deltaPointer + vec2(0.0001, 0.0001));
  pos.xy += pushDir * pushInfluence * 0.011;
  pos.z += pushInfluence * 0.028;

  // Curl-like 3D turbulent noise drift vector during dissolve
  float tFlow = uTime * 0.16;
  float nX = snoise(vec3(pos.xy * uCurlScale + vec2(0.0, tFlow), aSeed.y * 1.4));
  float nY = snoise(vec3(pos.yx * uCurlScale + vec2(17.3, -tFlow), aSeed.z * 1.4));
  float nZ = snoise(vec3(pos.xy * (uCurlScale * 0.85) + vec2(31.7, tFlow * 0.6), aSeed.x * 2.0));
  vec3 swirlOffset = vec3(
    nX * 0.44 + (aGridUv.x - 0.5) * 0.24 + (aSeed.y - 0.5) * 0.14,
    nY * 0.36 - 0.24 * localBreak + (aSeed.z - 0.5) * 0.12,
    nZ * 0.48 + (weight - 0.5) * 0.14
  );

  vec3 dissolvedPos = pos + swirlOffset * localBreak;

  // Shear + vertical-axis twist so the portrait smears diagonally/sideways while dissolving
  float shearProfile = (aGridUv.y - 0.36) * 0.36 + 0.16 * sin(aGridUv.y * 4.5 + uProgress * 2.6);
  float twistAngle = localBreak * uShearAmp * (0.45 + 0.85 * aGridUv.y);
  float cosA = cos(twistAngle);
  float sinA = sin(twistAngle);
  vec3 shearedPos = vec3(
    dissolvedPos.x * cosA - dissolvedPos.z * sinA + localBreak * uShearAmp * shearProfile,
    dissolvedPos.y + localBreak * 0.06 * sin(aGridUv.x * 4.2 + uProgress * 2.0),
    dissolvedPos.x * sinA + dissolvedPos.z * cosA
  );

  // Wave field target (0.52 - 0.85 -> 1.00): crisp sinusoidal ribbon lattice drifting downward & flat in Z
  float waveX = (aGridUv.x - 0.5) * uWaveSpreadX;
  float waveBaseY = -0.32 + (aGridUv.y - 0.5) * uWaveSpreadY;
  float ripple =
    sin(waveX * 3.1 + uTime * 1.1) * 0.095 +
    cos(waveX * 1.65 - aGridUv.y * 5.2 + uTime * 0.72) * 0.048;
  vec3 wavePos = vec3(
    waveX,
    waveBaseY + ripple,
    cos(waveX * 2.4 + uTime * 0.8) * 0.028
  );

  vec3 finalPos = mix(shearedPos, wavePos, waveMix);

  vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
  gl_Position = projectionMatrix * mvPosition;

  // Point size choreography:
  // - Intact (localBreak=0): screen-pitch calibrated halftone discs form crisp tonal face without additive washout
  // - Mid-dissolve: dots slightly swell as they break into 3D vortex, then settle into fine crisp wave dots
  float lumSized = mix(0.40, 1.62, pow(lum, 0.68));
  float breakPulse = 1.0 + 0.42 * sin(localBreak * 3.14159) * (1.0 - waveMix);
  float waveScale = mix(1.0, 0.56, waveMix);
  float cursorBoost = 1.0 - pushInfluence * 0.14;

  // Perspective distance scaling relative to rest plane depth uBaseCamZ
  float perspectiveScale = clamp(uBaseCamZ / max(1.2, -mvPosition.z), 0.55, 2.2);
  float sizePx = uDotPitchPx * uPointSizeBase * lumSized * breakPulse * waveScale * cursorBoost * perspectiveScale * endFade;
  gl_PointSize = clamp(sizePx, 0.0, 26.0 * uPixelRatio);

  vColor = photoColor;
  vLum = lum;
  vAlphaMask = activeMask;
  vTravel = localBreak;
  vCoreWeight = weight;
  vWaveMix = waveMix;
  vPointerFocus = pushInfluence;
  vEdgeRim = edgeRim;
  vGlobalFade = endFade;
}
