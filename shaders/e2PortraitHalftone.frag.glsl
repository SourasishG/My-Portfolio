uniform sampler2D uTexture;
uniform sampler2D uDepthMap;
uniform vec2 uResolution;
uniform vec2 uPointer;
uniform float uRevealRadius;
uniform float uDotScale;
uniform float uDotMinRadius;
uniform float uDotMaxRadius;
uniform float uDissolve;
uniform vec3 uInkColor;
uniform vec3 uDotColor;
uniform vec3 uRimColor;
uniform float uRimStrength;
uniform float uTime;

varying vec2 vUv;
varying vec3 vNormal;
varying vec3 vViewPosition;
varying float vDepth;

void main() {
  // Match circular aperture lens centered in 1:1 UV space
  float distFromCenter = length(vUv - 0.5);
  float circleMask = 1.0 - smoothstep(0.478, 0.496, distFromCenter);
  if (circleMask <= 0.001) {
    discard;
  }

  // Slight downward & scale centering matching DOM PortraitFallback (shoulders cropped cleanly, crown unclipped)
  vec2 sampleUv = (vUv - vec2(0.5, 0.47)) / 1.02 + vec2(0.5, 0.5);
  float inBounds =
    step(0.0, sampleUv.x) *
    step(sampleUv.x, 1.0) *
    step(0.0, sampleUv.y) *
    step(sampleUv.y, 1.0);
  vec2 clampedUv = clamp(sampleUv, 0.0, 1.0);

  // Sample crisp B&W portrait with alpha channel
  vec4 tex = texture2D(uTexture, clampedUv);
  float silhouetteAlpha = tex.a * inBounds;

  // Calm dark interior with faint regular background dot grid ONLY behind the person
  vec3 bgBase = mix(
    vec3(0.068, 0.082, 0.114),
    vec3(0.024, 0.028, 0.038),
    smoothstep(0.08, 0.49, distFromCenter)
  );
  vec2 bgGrid = fract(vUv * 40.0) - 0.5;
  float bgDot = 1.0 - smoothstep(0.085, 0.135, length(bgGrid));
  float bgGridFade = 1.0 - smoothstep(0.28, 0.475, distFromCenter);
  vec3 bgWithDots = bgBase + vec3(0.92, 0.91, 0.89) * bgDot * 0.13 * bgGridFade;

  // Sharp, clean portrait photograph on the foreground (avoid murky/pixelated halftone on the face)
  vec3 photo = pow(max(tex.rgb, vec3(0.0001)), vec3(1.04)) * 1.06;
  float luminance = dot(photo, vec3(0.299, 0.587, 0.114));

  // Subtle fine micro-raster accent (extremely light, preserves crisp eyes/glasses/expression)
  vec2 gridCoord = vUv * uDotScale;
  vec2 cellFraction = fract(gridCoord) - 0.5;
  float distToCenter = length(cellFraction);
  float targetRadius = mix(uDotMinRadius, uDotMaxRadius, luminance);
  if (uDissolve > 0.0) {
    targetRadius *= max(0.0, 1.0 - uDissolve * 1.3);
  }
  float fw = clamp(fwidth(distToCenter), 0.008, 0.038);
  float dotMask = 1.0 - smoothstep(targetRadius - fw, targetRadius + fw, distToCenter);
  vec3 dotTint = mix(uDotColor, photo, 0.65);
  vec3 microRaster = mix(uInkColor, dotTint, dotMask);
  vec3 sharpPerson = mix(photo, microRaster, 0.06);

  // Interactive cursor clarity boost on hover (preserves pointer responsiveness)
  float pointerActive = smoothstep(0.015, 0.08, length(uPointer - 0.5));
  float distToPointer = length(vUv - uPointer);
  float lensFactor = (1.0 - smoothstep(uRevealRadius * 0.45, uRevealRadius, distToPointer)) * pointerActive;
  float haloWidth = 0.03;
  float lensHalo =
    smoothstep(uRevealRadius - haloWidth, uRevealRadius, distToPointer) *
    (1.0 - smoothstep(uRevealRadius, uRevealRadius + haloWidth, distToPointer)) *
    pointerActive;

  // Subtle depth-derived silhouette rim lighting (T2)
  vec2 texel = 1.0 / max(uResolution, vec2(1.0));
  float dLeft = texture2D(uDepthMap, clampedUv - vec2(texel.x * 2.0, 0.0)).r;
  float dRight = texture2D(uDepthMap, clampedUv + vec2(texel.x * 2.0, 0.0)).r;
  float dDown = texture2D(uDepthMap, clampedUv - vec2(0.0, texel.y * 2.0)).r;
  float dUp = texture2D(uDepthMap, clampedUv + vec2(0.0, texel.y * 2.0)).r;
  vec3 surfaceNormal = normalize(vec3(dLeft - dRight, dDown - dUp, 0.34));
  vec3 lightDir = normalize(vec3(-0.7, 0.6, 0.5));
  float rim = pow(max(0.0, dot(surfaceNormal, lightDir)), 3.4) * uRimStrength * 0.5 * (1.0 - uDissolve);

  vec3 personColor = mix(sharpPerson, photo * 1.04, lensFactor * 0.85);
  personColor += uRimColor * rim;
  personColor += vec3(0.75, 0.88, 1.0) * lensHalo * 0.16;

  // Composite sharp portrait over the fine background dot grid
  vec3 finalColor = mix(bgWithDots, personColor, silhouetteAlpha);

  // Soft perimeter glow inside circle edge
  float edgeGlow = smoothstep(0.415, 0.488, distFromCenter) * circleMask;
  finalColor += vec3(0.28, 0.42, 0.64) * edgeGlow * 0.16;

  float finalAlpha = circleMask * (1.0 - smoothstep(0.7, 1.0, uDissolve));
  gl_FragColor = vec4(finalColor, finalAlpha);
}
