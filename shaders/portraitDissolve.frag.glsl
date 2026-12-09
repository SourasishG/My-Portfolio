uniform vec3 uBoneWhite;
uniform vec3 uEmber;
uniform vec3 uEmberBright;
uniform vec3 uCyanRim;
uniform float uProgress;
uniform float uRestFadeIn;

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

void main() {
  // Soft anti-aliased circular dot mask per point sprite
  vec2 centered = gl_PointCoord - 0.5;
  float dist = length(centered);
  if (dist > 0.5) {
    discard;
  }
  float softDisc = 1.0 - smoothstep(0.22, 0.5, dist);

  if (vBgDot > 0.5) {
    float bgAlpha = 0.22 * softDisc * vGlobalFade * uRestFadeIn;
    if (bgAlpha <= 0.004) discard;
    gl_FragColor = vec4(uBoneWhite * 0.78, bgAlpha);
    return;
  }

  float tonalLum = smoothstep(0.03, 0.92, vLum);

  // Preserve real colour tones (skin, hair, charcoal blazer) as particles emerge from portrait
  vec3 trueColor = max(vColor, vec3(0.03));
  trueColor += uCyanRim * vEdgeRim * 0.14 * (1.0 - smoothstep(0.08, 0.35, uProgress));
  trueColor = mix(trueColor, trueColor * 1.12, vPointerFocus * 0.35);

  // Dissolving energy curve:
  // - Early release keeps natural photo skin/hair tones
  // - Mid-dissolve center face brightens cleanly toward bone white
  // - Drifting outer hair/shoulders/wave tint into warm copper & ember
  float outerTravel = clamp(vTravel * (1.35 - 0.65 * vCoreWeight), 0.0, 1.0);
  vec3 copperTint = mix(vec3(1.0, 0.62, 0.36), uEmberBright * 1.25 + vec3(0.0, 0.14, 0.04), 0.65);
  vec3 deepEmber = mix(uEmberBright, uEmber, 0.45) + vec3(0.0, 0.12, 0.02);
  vec3 emberTone = mix(copperTint, deepEmber, smoothstep(0.25, 0.95, outerTravel));

  float centerClusterGlow =
    vCoreWeight *
    smoothstep(0.14, 0.44, uProgress) *
    (1.0 - smoothstep(0.55, 0.88, uProgress));

  vec3 dissolvingColor = mix(trueColor, emberTone, smoothstep(0.14, 0.76, outerTravel));
  dissolvingColor = mix(dissolvingColor, uBoneWhite * 1.12, centerClusterGlow * 0.74);

  // Wave field settles into luminous warm copper lines
  vec3 waveColor = mix(vec3(1.0, 0.60, 0.32), copperTint, 0.6);
  vec3 finalColor = mix(dissolvingColor, waveColor, vWaveMix);

  // Smooth opacity: emerges cleanly over static portrait as scroll begins (0.02 -> 0.13)
  float emergeAlpha = mix(0.76, 0.96, pow(tonalLum, 0.65)) * vAlphaMask;
  float dissolveAlpha = mix(
    emergeAlpha,
    0.86 * (0.48 + 0.52 * tonalLum) + centerClusterGlow * 0.3,
    smoothstep(0.08, 0.55, vTravel)
  );
  float waveAlpha = 0.46 * (0.48 + 0.52 * tonalLum);
  float finalAlpha = mix(dissolveAlpha, waveAlpha, vWaveMix) * softDisc * vGlobalFade * uRestFadeIn;

  if (finalAlpha <= 0.004) {
    discard;
  }

  gl_FragColor = vec4(finalColor, min(finalAlpha, 0.96));
}
