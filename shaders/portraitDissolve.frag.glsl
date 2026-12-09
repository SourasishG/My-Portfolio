uniform vec3 uBoneWhite;
uniform vec3 uEmber;
uniform vec3 uEmberBright;
uniform vec3 uCyanRim;
uniform float uProgress;

varying float vLum;
varying float vAlphaMask;
varying float vTravel;
varying float vCoreWeight;
varying float vWaveMix;
varying float vPointerFocus;
varying float vEdgeRim;
varying float vGlobalFade;
varying float vBgDot;

void main() {
  // Soft anti-aliased circular dot mask per point sprite
  vec2 centered = gl_PointCoord - 0.5;
  float dist = length(centered);
  if (dist > 0.5) {
    discard;
  }
  float softDisc = 1.0 - smoothstep(0.22, 0.5, dist);

  if (vBgDot > 0.5) {
    float bgAlpha = 0.24 * softDisc * vGlobalFade;
    if (bgAlpha <= 0.004) discard;
    gl_FragColor = vec4(uBoneWhite * 0.78, bgAlpha);
    return;
  }

  // Subtle luminance contrast at rest so dark hair/jacket stay deep & face features stay crisp
  float tonalLum = smoothstep(0.03, 0.92, vLum);

  // Subtle cool rim only at rest on portrait silhouette edges (never washing out skin)
  float restWeight = 1.0 - smoothstep(0.08, 0.35, uProgress);
  vec3 restColor = mix(vec3(0.18), uBoneWhite, tonalLum);
  restColor += uCyanRim * vEdgeRim * 0.22 * restWeight;
  restColor = mix(restColor, uBoneWhite * (0.65 + 0.35 * tonalLum), vPointerFocus * 0.55);

  // Dissolving energy curve:
  // - Central face cluster stays additive bright white while breaking late (0.20-0.65)
  // - Outer shoulders, hair, and wave ribbons glow warm copper/amber ember (never dark crimson)
  float outerTravel = clamp(vTravel * (1.35 - 0.65 * vCoreWeight), 0.0, 1.0);
  vec3 copperTint = mix(vec3(1.0, 0.62, 0.36), uEmberBright * 1.25 + vec3(0.0, 0.14, 0.04), 0.65);
  vec3 deepEmber = mix(uEmberBright, uEmber, 0.45) + vec3(0.0, 0.12, 0.02);
  vec3 emberTone = mix(copperTint, deepEmber, smoothstep(0.25, 0.95, outerTravel));

  // Add subtle luminous white bloom specifically to center face cluster mid-dissolve
  float centerClusterGlow =
    vCoreWeight *
    smoothstep(0.14, 0.42, uProgress) *
    (1.0 - smoothstep(0.55, 0.88, uProgress));
  vec3 dissolvingColor = mix(restColor, emberTone, smoothstep(0.12, 0.72, outerTravel));
  dissolvingColor = mix(dissolvingColor, uBoneWhite * 1.15, centerClusterGlow * 0.78);

  // Wave field settles cleanly to luminous warm copper lines
  vec3 waveColor = mix(vec3(1.0, 0.60, 0.32), copperTint, 0.6);
  vec3 finalColor = mix(dissolvingColor, waveColor, vWaveMix);

  // Alpha budget:
  // - Rest: clean halftone dot density scaled smoothly by luminance + subtle focus boost near pointer
  // - Mid-dissolve: brighter energetic specks (strong white center + warm copper halo)
  // - Wave field: delicate visible copper wave lines -> fades cleanly to 0 before #about
  float restAlpha = mix(0.14, 0.88, pow(tonalLum, 0.82)) * vAlphaMask;
  restAlpha = mix(restAlpha, min(0.95, restAlpha * 1.24), vPointerFocus * 0.7);
  float dissolveAlpha = mix(restAlpha, 0.82 * (0.45 + 0.55 * tonalLum) + centerClusterGlow * 0.32, smoothstep(0.08, 0.55, vTravel));
  float waveAlpha = 0.38 * (0.45 + 0.55 * tonalLum);
  float finalAlpha = mix(dissolveAlpha, waveAlpha, vWaveMix) * softDisc * vGlobalFade;

  if (finalAlpha <= 0.004) {
    discard;
  }

  gl_FragColor = vec4(finalColor, min(finalAlpha, 0.95));
}
