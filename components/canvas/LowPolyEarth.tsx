"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { EARTH_DATA, EarthLodPayload } from "@/content/earth/earthData";
import { EARTH_BIOME_IDS, EARTH_LOD_SPEC, EARTH_PALETTE } from "@/content/earth/earthPalette";
import { GpuTierLevel, useSceneStore } from "@/lib/store";

export interface EarthLabOverrides {
  rotationSpeed?: number;
  axialTiltDeg?: number;
  overheadPitchDeg?: number;
  initialYawDeg?: number;
  lightAzimuthDeg?: number;
  lightElevationDeg?: number;
  lightIntensity?: number;
  ambientIntensity?: number;
  rimIntensity?: number;
  treeCount?: number;
  cloudCount?: number;
  freezeForCapture?: boolean;
}

export interface LowPolyEarthProps {
  tier?: GpuTierLevel;
  isMobile?: boolean;
  reducedMotion?: boolean;
  visible?: boolean;
  /** CSS selector for card container inside the single persistent Canvas (e.g. `#aspirations-s5-stage`) */
  viewportSelector?: string;
  /** Optional dev-lab overrides (`leva`) */
  labOverrides?: EarthLabOverrides;
  /** Fires once meshes finish uploading cleanly */
  onReady?: () => void;
  /** Fires on unmount so fallback reappears cleanly */
  onDispose?: () => void;
}

const UP_VEC = new THREE.Vector3(0, 1, 0);
const UNIT_Z = new THREE.Vector3(0, 0, 1);

function decodeB64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function deterministicHash(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function quantizeKey(x: number, y: number, z: number): string {
  return `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
}

function edgeKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function getBiomeBaseColor(biomeId: number): THREE.Color {
  switch (biomeId) {
    case EARTH_BIOME_IDS.OCEAN_DEEP:
      return new THREE.Color(EARTH_PALETTE.oceanDeep);
    case EARTH_BIOME_IDS.OCEAN_MID:
      return new THREE.Color(EARTH_PALETTE.oceanMid);
    case EARTH_BIOME_IDS.OCEAN_SHALLOW:
      return new THREE.Color(EARTH_PALETTE.oceanLight);
    case EARTH_BIOME_IDS.GRASS:
      return new THREE.Color(EARTH_PALETTE.grass);
    case EARTH_BIOME_IDS.FOREST:
      return new THREE.Color(EARTH_PALETTE.forest);
    case EARTH_BIOME_IDS.SAND:
      return new THREE.Color(EARTH_PALETTE.sand);
    case EARTH_BIOME_IDS.MOUNTAIN:
      return new THREE.Color(EARTH_PALETTE.mountain);
    case EARTH_BIOME_IDS.ICE:
      return new THREE.Color(EARTH_PALETTE.ice);
    case EARTH_BIOME_IDS.TUNDRA:
      return new THREE.Color(EARTH_PALETTE.tundra);
    default:
      return new THREE.Color(EARTH_PALETTE.oceanMid);
  }
}

function getBiomeElevation(biomeId: number): number {
  switch (biomeId) {
    case EARTH_BIOME_IDS.ICE:
      return 1.02;
    case EARTH_BIOME_IDS.MOUNTAIN:
      return 1.022;
    case EARTH_BIOME_IDS.SAND:
      return 1.014;
    case EARTH_BIOME_IDS.GRASS:
    case EARTH_BIOME_IDS.FOREST:
    case EARTH_BIOME_IDS.TUNDRA:
      return 1.012;
    default:
      return 1.0;
  }
}

/**
 * Builds a single watertight flat-shaded low-poly Earth BufferGeometry with:
 * - Faceted ocean wave depth jitter (`±0.0045` for sparkling low-poly sea triangles)
 * - Raised continental plateau blocks (`1.018..1.034`)
 * - Outward-wound coastal brown cliff wall triangles connecting land/ocean edge steps
 * - Per-triangle saturated vertex colors with deterministic `±5%` lightness variation
 */
function buildGlobeGeometry(lod: EarthLodPayload): THREE.BufferGeometry {
  const raw = new THREE.IcosahedronGeometry(1, lod.detail);
  const baseGeo = raw.index ? raw.toNonIndexed() : raw;
  const basePos = baseGeo.getAttribute("position").array as Float32Array;
  const biomes = decodeB64Bytes(lod.biomesB64);
  const seeds = decodeB64Bytes(lod.seedsB64);
  const faceCount = lod.faceCount;

  // 1. Track per-vertex ocean/land heights & edge adjacency to guarantee crack-free raised coasts
  const seaVertRadius = new Map<string, number>();
  const landVertAccum = new Map<string, { sum: number; count: number; noise: number }>();
  const edgeAdjacentFaces = new Map<
    string,
    Array<{ faceIdx: number; kA: string; kB: string; vA: [number, number, number]; vB: [number, number, number] }>
  >();

  for (let f = 0; f < faceCount; f++) {
    const b = f * 9;
    const verts: [number, number, number][] = [
      [basePos[b], basePos[b + 1], basePos[b + 2]],
      [basePos[b + 3], basePos[b + 4], basePos[b + 5]],
      [basePos[b + 6], basePos[b + 7], basePos[b + 8]],
    ];
    const keys = verts.map((v) => quantizeKey(v[0], v[1], v[2]));
    const biome = biomes[f];
    const isLand = biome >= 3;
    const baseElev = getBiomeElevation(biome);

    for (let i = 0; i < 3; i++) {
      const k = keys[i];
      if (!seaVertRadius.has(k)) {
        const j = deterministicHash(verts[i][0] * 31.7 + verts[i][1] * 17.3 + verts[i][2] * 47.9);
        seaVertRadius.set(k, 1.0 + (j - 0.5) * 0.0086);
      }
      if (isLand) {
        const existing = landVertAccum.get(k);
        if (existing) {
          existing.sum += baseElev;
          existing.count += 1;
        } else {
          const jLand = deterministicHash(verts[i][0] * 73.1 + verts[i][1] * 29.3 + verts[i][2] * 19.7);
          const mtnJ = biome === EARTH_BIOME_IDS.MOUNTAIN ? (jLand - 0.35) * 0.018 : (jLand - 0.5) * 0.0075;
          landVertAccum.set(k, { sum: baseElev, count: 1, noise: mtnJ });
        }
      }
    }

    const pairs: [number, number][] = [
      [0, 1],
      [1, 2],
      [2, 0],
    ];
    for (const [i0, i1] of pairs) {
      const ek = edgeKey(keys[i0], keys[i1]);
      let list = edgeAdjacentFaces.get(ek);
      if (!list) {
        list = [];
        edgeAdjacentFaces.set(ek, list);
      }
      list.push({
        faceIdx: f,
        kA: keys[i0],
        kB: keys[i1],
        vA: verts[i0],
        vB: verts[i1],
      });
    }
  }

  const getSeaPos = (k: string, v: [number, number, number]): [number, number, number] => {
    const r = seaVertRadius.get(k) ?? 1.0;
    return [v[0] * r, v[1] * r, v[2] * r];
  };

  const getLandPos = (k: string, v: [number, number, number]): [number, number, number] => {
    const acc = landVertAccum.get(k);
    const r = acc ? acc.sum / acc.count + acc.noise : 1.018;
    return [v[0] * r, v[1] * r, v[2] * r];
  };

  // 2. Count coastline cliff walls cleanly before allocating final buffers
  const cliffEdges: Array<{
    vA: [number, number, number];
    vB: [number, number, number];
    kA: string;
    kB: string;
    landCenter: [number, number, number];
    biome: number;
  }> = [];

  for (const entries of edgeAdjacentFaces.values()) {
    if (entries.length !== 2) continue;
    const [e0, e1] = entries;
    const isLand0 = biomes[e0.faceIdx] >= 3;
    const isLand1 = biomes[e1.faceIdx] >= 3;
    if (isLand0 === isLand1) continue;

    const landEntry = isLand0 ? e0 : e1;
    const fb = landEntry.faceIdx * 9;
    const lc: [number, number, number] = [
      (basePos[fb] + basePos[fb + 3] + basePos[fb + 6]) / 3,
      (basePos[fb + 1] + basePos[fb + 4] + basePos[fb + 7]) / 3,
      (basePos[fb + 2] + basePos[fb + 5] + basePos[fb + 8]) / 3,
    ];
    cliffEdges.push({
      vA: landEntry.vA,
      vB: landEntry.vB,
      kA: landEntry.kA,
      kB: landEntry.kB,
      landCenter: lc,
      biome: biomes[landEntry.faceIdx],
    });
  }

  const totalTriangles = faceCount + cliffEdges.length * 2;
  const outPositions = new Float32Array(totalTriangles * 9);
  const outColors = new Float32Array(totalTriangles * 9);
  const tempColor = new THREE.Color();

  let pPtr = 0;
  let cPtr = 0;

  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    col: THREE.Color
  ) => {
    outPositions[pPtr++] = a[0];
    outPositions[pPtr++] = a[1];
    outPositions[pPtr++] = a[2];
    outPositions[pPtr++] = b[0];
    outPositions[pPtr++] = b[1];
    outPositions[pPtr++] = b[2];
    outPositions[pPtr++] = c[0];
    outPositions[pPtr++] = c[1];
    outPositions[pPtr++] = c[2];

    for (let k = 0; k < 3; k++) {
      outColors[cPtr++] = col.r;
      outColors[cPtr++] = col.g;
      outColors[cPtr++] = col.b;
    }
  };

  // Emit all primary globe triangles
  for (let f = 0; f < faceCount; f++) {
    const b = f * 9;
    const biome = biomes[f];
    const seed = seeds[f] / 255;
    const isLand = biome >= 3;

    const verts: [number, number, number][] = [
      [basePos[b], basePos[b + 1], basePos[b + 2]],
      [basePos[b + 3], basePos[b + 4], basePos[b + 5]],
      [basePos[b + 6], basePos[b + 7], basePos[b + 8]],
    ];
    const keys = verts.map((v) => quantizeKey(v[0], v[1], v[2]));
    const displaced = verts.map((v, idx) => (isLand ? getLandPos(keys[idx], v) : getSeaPos(keys[idx], v)));

    tempColor.copy(getBiomeBaseColor(biome));
    const isUniformSurface =
      biome === EARTH_BIOME_IDS.ICE || biome === EARTH_BIOME_IDS.SAND;
    const jitterAmt = isUniformSurface
      ? (seed - 0.5) * 0.018
      : isLand
        ? (seed - 0.5) * 0.036
        : (seed - 0.5) * 0.026;
    tempColor.offsetHSL((seed - 0.5) * 0.008, 0.015, jitterAmt);

    pushTri(displaced[0], displaced[1], displaced[2], tempColor);
  }

  // Emit watertight coastal cliff wall triangles tinted from adjacent land biome
  const tmpAB = new THREE.Vector3();
  const tmpAC = new THREE.Vector3();
  const tmpCross = new THREE.Vector3();
  const tmpOutDir = new THREE.Vector3();

  for (let i = 0; i < cliffEdges.length; i++) {
    const ce = cliffEdges[i];
    const lA = getLandPos(ce.kA, ce.vA);
    const lB = getLandPos(ce.kB, ce.vB);
    const sA = getSeaPos(ce.kA, ce.vA);
    const sB = getSeaPos(ce.kB, ce.vB);

    const midX = (ce.vA[0] + ce.vB[0]) * 0.5;
    const midY = (ce.vA[1] + ce.vB[1]) * 0.5;
    const midZ = (ce.vA[2] + ce.vB[2]) * 0.5;
    tmpOutDir.set(midX - ce.landCenter[0], midY - ce.landCenter[1], midZ - ce.landCenter[2]);

    tmpAB.set(lB[0] - lA[0], lB[1] - lA[1], lB[2] - lA[2]);
    tmpAC.set(sB[0] - lA[0], sB[1] - lA[1], sB[2] - lA[2]);
    tmpCross.crossVectors(tmpAB, tmpAC);

    tempColor
      .copy(getBiomeBaseColor(ce.biome))
      .offsetHSL(0, -0.06, -0.10 + (deterministicHash(i * 4.3) - 0.5) * 0.03);
    if (tmpCross.dot(tmpOutDir) >= 0) {
      pushTri(lA, lB, sB, tempColor);
      pushTri(lA, sB, sA, tempColor);
    } else {
      pushTri(lA, sB, lB, tempColor);
      pushTri(lA, sA, sB, tempColor);
    }
  }

  baseGeo.dispose();

  const finalGeo = new THREE.BufferGeometry();
  finalGeo.setAttribute("position", new THREE.BufferAttribute(outPositions, 3));
  finalGeo.setAttribute("color", new THREE.BufferAttribute(outColors, 3));
  finalGeo.computeVertexNormals();
  finalGeo.computeBoundingSphere();
  return finalGeo;
}

/**
 * Merges static BufferGeometries cleanly into a single non-indexed BufferGeometry
 * (used for stacked 2-tier pine cone trees and clustered low-poly cloud marshmallows).
 */
function mergePartGeometries(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const nonIdx = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  let totalVerts = 0;
  for (const g of nonIdx) {
    totalVerts += g.getAttribute("position").count;
  }

  const pos = new Float32Array(totalVerts * 3);
  let offset = 0;
  for (const g of nonIdx) {
    const arr = g.getAttribute("position").array as Float32Array;
    pos.set(arr, offset);
    offset += arr.length;
    g.dispose();
  }

  const merged = new THREE.BufferGeometry();
  merged.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  merged.computeVertexNormals();
  return merged;
}

/** Cute plump 2-tier 6-sided low-poly evergreen cone geometry matching the reference poster. */
function buildPineTreeGeometry(): THREE.BufferGeometry {
  const lower = new THREE.ConeGeometry(0.0205, 0.032, 6);
  lower.translate(0, 0.015, 0);
  const upper = new THREE.ConeGeometry(0.0155, 0.028, 6);
  upper.rotateY(Math.PI / 6);
  upper.translate(0, 0.031, 0);
  return mergePartGeometries([lower, upper]);
}

/** Soft chunky low-poly pillow cloud cluster (`detail=1` 80-tri bumps, never spiky). */
function buildCloudClusterGeometry(): THREE.BufferGeometry {
  const puffs = [
    { pos: [0, 0.008, 0] as const, scale: [0.068, 0.030, 0.044] as const, rot: 0.25 },
    { pos: [-0.048, 0.002, 0.004] as const, scale: [0.046, 0.022, 0.034] as const, rot: 0.85 },
    { pos: [0.049, 0.003, -0.003] as const, scale: [0.048, 0.023, 0.035] as const, rot: 1.45 },
    { pos: [0.014, 0.012, 0.022] as const, scale: [0.040, 0.022, 0.030] as const, rot: 2.05 },
    { pos: [-0.016, 0.010, -0.018] as const, scale: [0.038, 0.020, 0.028] as const, rot: 2.75 },
  ];
  const parts = puffs.map((p) => {
    const g = new THREE.IcosahedronGeometry(1, 1);
    g.rotateY(p.rot);
    g.scale(p.scale[0], p.scale[1], p.scale[2]);
    g.translate(p.pos[0], p.pos[1], p.pos[2]);
    return g;
  });
  return mergePartGeometries(parts);
}

const RIM_VERT = `
varying vec2 vLocalPos;

void main() {
  vLocalPos = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const RIM_FRAG = `
uniform vec3 uSunDir;
uniform vec3 uRimColor;
uniform float uRimIntensity;

varying vec2 vLocalPos;

void main() {
  float r = length(vLocalPos);
  if (r < 0.94 || r > 1.35) discard;
  float distOut = max(0.0, r - 0.985);
  float glow = exp(-distOut * 14.0) * smoothstep(1.34, 1.01, r);
  vec2 sun2D = normalize(uSunDir.xy + vec2(0.0001, 0.0));
  float sunAlign = smoothstep(-0.22, 0.85, dot(normalize(vLocalPos), sun2D));
  float alpha = glow * sunAlign * uRimIntensity * 0.72;
  if (alpha <= 0.003) discard;
  gl_FragColor = vec4(uRimColor, min(alpha, 0.55));
}
`;

const STAR_VERT = `
uniform float uTime;
uniform float uPixelRatio;
uniform float uMotionActive;

attribute float aSize;
attribute float aPhase;
attribute vec3 aColor;

varying float vAlpha;
varying vec3 vColor;

void main() {
  float twinkle = 0.72 + 0.28 * sin(uTime * 1.15 + aPhase);
  vAlpha = mix(0.88, twinkle, uMotionActive);
  vColor = aColor;
  vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPos;
  gl_PointSize = aSize * uPixelRatio;
}
`;

const STAR_FRAG = `
varying float vAlpha;
varying vec3 vColor;

void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float disc = 1.0 - smoothstep(0.18, 0.5, d);
  gl_FragColor = vec4(vColor, disc * vAlpha);
}
`;

export function LowPolyEarth({
  tier = "high",
  isMobile = false,
  reducedMotion = false,
  visible = true,
  viewportSelector,
  labOverrides,
  onReady,
  onDispose,
}: LowPolyEarthProps) {
  const rootGroupRef = useRef<THREE.Group>(null);
  const planetSpinGroupRef = useRef<THREE.Group>(null);
  const cloudsSpinGroupRef = useRef<THREE.Group>(null);
  const treesInstancedRef = useRef<THREE.InstancedMesh>(null);
  const cloudsInstancedRef = useRef<THREE.InstancedMesh>(null);
  const keyLightRef = useRef<THREE.DirectionalLight>(null);
  const ambientLightRef = useRef<THREE.AmbientLight>(null);
  const starFieldGroupRef = useRef<THREE.Group>(null);
  const starMatRef = useRef<THREE.ShaderMaterial>(null);
  const rimMeshRef = useRef<THREE.Mesh>(null);
  const rimMatRef = useRef<THREE.ShaderMaterial>(null);
  const cardBackdropRef = useRef<THREE.Mesh>(null);
  const anchorElRef = useRef<HTMLElement | null>(null);

  const onReadyRef = useRef(onReady);
  const onDisposeRef = useRef(onDispose);
  useEffect(() => {
    onReadyRef.current = onReady;
    onDisposeRef.current = onDispose;
  }, [onReady, onDispose]);

  // Interactive spin & drag-inertia state (no React state re-renders)
  const spinOffsetRef = useRef(0);
  const dragVelYawRef = useRef(0);
  const dragPitchRef = useRef(0);
  const dragVelPitchRef = useRef(0);
  const hoverTiltRef = useRef({ x: 0, y: 0 });
  const entranceScaleRef = useRef(reducedMotion ? 1 : 0.92);
  const wasVisibleRef = useRef(false);
  const readySignaledRef = useRef(false);

  const dragStateRef = useRef({
    dragging: false,
    pointerId: -1,
    pointerType: "mouse",
    axisLock: "none" as "none" | "spin" | "scroll",
    startX: 0,
    startY: 0,
    lastX: 0,
    lastY: 0,
    hovering: false,
  });

  const lodKey: "high" | "mid" | "low" =
    isMobile || tier === "low" ? "low" : tier === "mid" ? "mid" : "high";
  const lodData = EARTH_DATA[lodKey];
  const lodSpec = EARTH_LOD_SPEC[lodKey];

  const globeGeo = useMemo(() => buildGlobeGeometry(lodData), [lodData]);
  const treeGeo = useMemo(() => buildPineTreeGeometry(), []);
  const cloudGeo = useMemo(() => buildCloudClusterGeometry(), []);

  // Static card starfield inside [-0.5, 0.5]^2 plane scaled cleanly to stage viewport
  const starGeo = useMemo(() => {
    const count = lodSpec.starCount;
    const pos = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const colors = new Float32Array(count * 3);
    const cWhite = new THREE.Color("#F7FAFF");
    const cWarm = new THREE.Color("#FFE9C2");
    const cCool = new THREE.Color("#CFE3FF");
    const tmp = new THREE.Color();

    for (let i = 0; i < count; i++) {
      pos[i * 3] = (deterministicHash(i * 3.1 + 1) - 0.5) * 0.94;
      pos[i * 3 + 1] = (deterministicHash(i * 3.7 + 2) - 0.5) * 0.94;
      pos[i * 3 + 2] = -deterministicHash(i * 4.3 + 3) * 0.16;

      const sizeSeed = deterministicHash(i * 5.9 + 4);
      sizes[i] = sizeSeed > 0.9 ? 2.4 : sizeSeed > 0.55 ? 1.75 : 1.2;
      phases[i] = deterministicHash(i * 7.1 + 5) * Math.PI * 2;

      const hueSeed = deterministicHash(i * 9.3 + 6);
      tmp.copy(hueSeed > 0.88 ? cWarm : hueSeed > 0.72 ? cCool : cWhite);
      const bScale = 0.55 + sizeSeed * 0.45;
      colors[i * 3] = tmp.r * bScale;
      colors[i * 3 + 1] = tmp.g * bScale;
      colors[i * 3 + 2] = tmp.b * bScale;
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    g.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
    g.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    return g;
  }, [lodSpec.starCount]);

  const rimUniforms = useMemo(
    () => ({
      uSunDir: { value: new THREE.Vector3(3.6, 1.4, 2.1).normalize() },
      uRimColor: { value: new THREE.Color(EARTH_PALETTE.rimWarm) },
      uRimIntensity: { value: 0.52 },
    }),
    []
  );

  const starUniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uPixelRatio: { value: 1.5 },
      uMotionActive: { value: reducedMotion ? 0 : 1 },
    }),
    [reducedMotion]
  );

  // Populate static InstancedMesh transforms once per LOD change (zero per-frame uploads!)
  useEffect(() => {
    const tMesh = treesInstancedRef.current;
    if (tMesh) {
      const dummy = new THREE.Object3D();
      const normal = new THREE.Vector3();
      const upQuat = new THREE.Quaternion();
      const spinQuat = new THREE.Quaternion();
      const colorLight = new THREE.Color(EARTH_PALETTE.tree);
      const colorDark = new THREE.Color(EARTH_PALETTE.treeDark);
      const instCol = new THREE.Color();

      for (let i = 0; i < lodData.treeCount; i++) {
        const b = i * 5;
        const nx = lodData.trees[b];
        const ny = lodData.trees[b + 1];
        const nz = lodData.trees[b + 2];
        const s = lodData.trees[b + 3];
        const cMix = lodData.trees[b + 4];

        normal.set(nx, ny, nz).normalize();
        const surfaceR = 1.017;
        dummy.position.copy(normal).multiplyScalar(surfaceR);
        upQuat.setFromUnitVectors(UP_VEC, normal);
        spinQuat.setFromAxisAngle(UP_VEC, deterministicHash(i * 11.3) * Math.PI * 2);
        dummy.quaternion.copy(upQuat).multiply(spinQuat);
        dummy.scale.set(s * 0.96, s * 1.12, s * 0.96);
        dummy.updateMatrix();
        tMesh.setMatrixAt(i, dummy.matrix);

        instCol.copy(colorDark).lerp(colorLight, cMix);
        instCol.offsetHSL((cMix - 0.5) * 0.025, 0.03, (cMix - 0.5) * 0.06);
        tMesh.setColorAt(i, instCol);
      }
      tMesh.instanceMatrix.needsUpdate = true;
      if (tMesh.instanceColor) tMesh.instanceColor.needsUpdate = true;
    }

    const cMesh = cloudsInstancedRef.current;
    if (cMesh) {
      const dummy = new THREE.Object3D();
      const normal = new THREE.Vector3();
      const upQuat = new THREE.Quaternion();
      const spinQuat = new THREE.Quaternion();

      for (let i = 0; i < lodData.cloudCount; i++) {
        const b = i * 6;
        const nx = lodData.clouds[b];
        const ny = lodData.clouds[b + 1];
        const nz = lodData.clouds[b + 2];
        const alt = lodData.clouds[b + 3];
        const s = lodData.clouds[b + 4];

        normal.set(nx, ny, nz).normalize();
        dummy.position.copy(normal).multiplyScalar(alt);
        upQuat.setFromUnitVectors(UP_VEC, normal);
        spinQuat.setFromAxisAngle(UP_VEC, deterministicHash(i * 17.9) * Math.PI * 2);
        dummy.quaternion.copy(upQuat).multiply(spinQuat);
        dummy.scale.set(s * 1.15, s * 0.92, s * 1.02);
        dummy.updateMatrix();
        cMesh.setMatrixAt(i, dummy.matrix);
      }
      cMesh.instanceMatrix.needsUpdate = true;
    }
  }, [lodData]);

  // Attach interactive drag-to-spin (mouse/pen + horizontal touch swipe that never blocks page scroll)
  useEffect(() => {
    const targetEl = viewportSelector
      ? document.querySelector<HTMLElement>(viewportSelector)
      : window;
    if (!targetEl || reducedMotion || !visible) return;

    const dragState = dragStateRef.current;

    const onPointerEnter = () => {
      dragState.hovering = true;
    };
    const onPointerLeave = () => {
      dragState.hovering = false;
      dragState.dragging = false;
      dragState.axisLock = "none";
      dragState.pointerId = -1;
    };
    const onPointerDown = (e: Event) => {
      const pe = e as PointerEvent;
      if (pe.pointerType === "mouse" && pe.button !== 0) return;
      dragState.dragging = true;
      dragState.pointerId = pe.pointerId;
      dragState.pointerType = pe.pointerType || "mouse";
      dragState.axisLock = dragState.pointerType === "touch" ? "none" : "spin";
      dragState.startX = pe.clientX;
      dragState.startY = pe.clientY;
      dragState.lastX = pe.clientX;
      dragState.lastY = pe.clientY;
    };
    const onPointerMove = (e: Event) => {
      if (!dragState.dragging) return;
      const pe = e as PointerEvent;
      if (dragState.pointerId !== -1 && pe.pointerId !== dragState.pointerId) return;

      if (dragState.axisLock === "scroll") return;
      if (dragState.axisLock === "none") {
        const totalDx = Math.abs(pe.clientX - dragState.startX);
        const totalDy = Math.abs(pe.clientY - dragState.startY);
        if (totalDx < 5 && totalDy < 5) return;
        if (totalDy > totalDx * 1.1) {
          dragState.axisLock = "scroll";
          dragState.dragging = false;
          return;
        }
        dragState.axisLock = "spin";
        dragState.lastX = pe.clientX;
        dragState.lastY = pe.clientY;
        return;
      }

      const dx = pe.clientX - dragState.lastX;
      const dy = pe.clientY - dragState.lastY;
      dragState.lastX = pe.clientX;
      dragState.lastY = pe.clientY;

      const deltaYaw = dx * 0.0085;
      const deltaPitch = dragState.pointerType === "touch" ? 0 : dy * 0.0065;
      spinOffsetRef.current += deltaYaw;
      dragPitchRef.current = THREE.MathUtils.clamp(dragPitchRef.current + deltaPitch, -0.45, 0.45);
      dragVelYawRef.current = THREE.MathUtils.clamp(dx * 0.14, -4.5, 4.5);
      dragVelPitchRef.current =
        dragState.pointerType === "touch" ? 0 : THREE.MathUtils.clamp(dy * 0.09, -2.5, 2.5);
    };
    const onPointerUp = (e: Event) => {
      const pe = e as PointerEvent;
      if (dragState.pointerId !== -1 && pe.pointerId !== dragState.pointerId) return;
      dragState.dragging = false;
      dragState.axisLock = "none";
      dragState.pointerId = -1;
    };

    targetEl.addEventListener("pointerenter", onPointerEnter, { passive: true });
    targetEl.addEventListener("pointerleave", onPointerLeave, { passive: true });
    targetEl.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("pointercancel", onPointerUp, { passive: true });

    return () => {
      dragState.dragging = false;
      dragState.hovering = false;
      dragState.axisLock = "none";
      dragState.pointerId = -1;
      targetEl.removeEventListener("pointerenter", onPointerEnter);
      targetEl.removeEventListener("pointerleave", onPointerLeave);
      targetEl.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };
  }, [viewportSelector, reducedMotion, visible]);

  // Clean GPU resource disposal on unmount
  useEffect(() => {
    return () => {
      readySignaledRef.current = false;
      globeGeo.dispose();
      treeGeo.dispose();
      cloudGeo.dispose();
      starGeo.dispose();
      onDisposeRef.current?.();
    };
  }, [globeGeo, treeGeo, cloudGeo, starGeo]);

  useFrame((state, delta) => {
    const root = rootGroupRef.current;
    const spinGroup = planetSpinGroupRef.current;
    const cloudsGroup = cloudsSpinGroupRef.current;
    if (!root || !spinGroup || !cloudsGroup) return;

    if (!readySignaledRef.current) {
      readySignaledRef.current = true;
      onReadyRef.current?.();
    }

    if (!visible || reducedMotion) {
      root.visible = false;
      wasVisibleRef.current = false;
      return;
    }

    const store = useSceneStore.getState();
    const clampedDelta = Math.min(delta, 0.05);

    // 1. Align inside DOM container (`#aspirations-s5-stage`) or center inside `/lab/earth`
    let worldX = 0;
    let worldY = 0;
    let cardW = state.viewport.width;
    let cardH = state.viewport.height;

    if (viewportSelector) {
      if (!anchorElRef.current || !anchorElRef.current.isConnected) {
        anchorElRef.current = document.querySelector<HTMLElement>(viewportSelector);
      }
      const el = anchorElRef.current;
      if (!el) {
        root.visible = false;
        return;
      }
      const rect = el.getBoundingClientRect();
      const vw = Math.max(1, window.innerWidth);
      const vh = Math.max(1, window.innerHeight);

      if (rect.width <= 0 || rect.height <= 0 || rect.bottom <= 0 || rect.top >= vh) {
        root.visible = false;
        wasVisibleRef.current = false;
        return;
      }

      const normX = (rect.left + rect.width * 0.5) / vw - 0.5;
      const normY = 0.5 - (rect.top + rect.height * 0.5) / vh;
      worldX = normX * state.viewport.width;
      worldY = normY * state.viewport.height;
      cardW = (rect.width / vw) * state.viewport.width;
      cardH = (rect.height / vh) * state.viewport.height;
    }

    // Globe fills ~74% of frame height (clouds reach ~1.085 radius -> diameter ~2.17)
    const globeScale = (Math.min(cardW, cardH) * 0.74) / 2.12;

    // Subtle 0.92 -> 1.0 entrance transition when scrolling section into frame
    if (!wasVisibleRef.current) {
      wasVisibleRef.current = true;
      entranceScaleRef.current = labOverrides?.freezeForCapture ? 1.0 : 0.92;
    }
    entranceScaleRef.current = THREE.MathUtils.lerp(
      entranceScaleRef.current,
      1.0,
      1 - Math.exp(-5.2 * clampedDelta)
    );

    root.visible = true;
    root.position.set(worldX, worldY, 0);

    // Compensate perspective ray offset so globe appears centered/straight-on at off-center column
    const camZ = Math.max(2, state.camera.position.z);
    const compensateYaw = viewportSelector ? -Math.atan2(worldX, camZ) : 0;
    const compensatePitch = viewportSelector ? Math.atan2(worldY, camZ) * 0.55 : 0;

    // 2. Fit dark card backdrop (#030407) & twinkling stars cleanly at z = -1.35 behind globe
    // Offset backdrop center radially by (perspectiveExpand - 1) so off-axis left column projects identically to z=0.
    const backZ = -1.35;
    const perspectiveExpand = (camZ - backZ) / camZ;
    const backOffsetX = viewportSelector ? worldX * (perspectiveExpand - 1) : 0;
    const backOffsetY = viewportSelector ? worldY * (perspectiveExpand - 1) : 0;
    if (cardBackdropRef.current && starFieldGroupRef.current) {
      const bgW = cardW * perspectiveExpand * 0.996;
      const bgH = cardH * perspectiveExpand * 0.996;
      cardBackdropRef.current.position.set(backOffsetX, backOffsetY, backZ);
      cardBackdropRef.current.scale.set(bgW, bgH, 1);

      starFieldGroupRef.current.position.set(backOffsetX, backOffsetY, backZ + 0.04);
      starFieldGroupRef.current.scale.set(bgW, bgH, 1);
    }

    if (starMatRef.current) {
      const su = starMatRef.current.uniforms;
      su.uTime.value = (su.uTime.value as number) + clampedDelta;
      su.uPixelRatio.value = Math.min(state.gl.getPixelRatio(), 1.5);
      su.uMotionActive.value = labOverrides?.freezeForCapture ? 0 : 1;
    }

    // 3. Tree & Cloud count controls (`leva` sliders in Lab)
    if (treesInstancedRef.current) {
      treesInstancedRef.current.count =
        labOverrides?.treeCount !== undefined
          ? Math.min(lodData.treeCount, Math.max(0, Math.round(labOverrides.treeCount)))
          : lodData.treeCount;
    }
    if (cloudsInstancedRef.current) {
      cloudsInstancedRef.current.count =
        labOverrides?.cloudCount !== undefined
          ? Math.min(lodData.cloudCount, Math.max(0, Math.round(labOverrides.cloudCount)))
          : lodData.cloudCount;
    }

    // 4. Key sunlight from RIGHT + cool navy shadow fill + warm Fresnel rim uniform
    const azDeg = labOverrides?.lightAzimuthDeg ?? 32;
    const elDeg = labOverrides?.lightElevationDeg ?? 22;
    const azRad = THREE.MathUtils.degToRad(azDeg);
    const elRad = THREE.MathUtils.degToRad(elDeg);
    const lx = Math.cos(elRad) * Math.cos(azRad);
    const ly = Math.sin(elRad);
    const lz = Math.cos(elRad) * Math.sin(azRad);

    if (keyLightRef.current) {
      keyLightRef.current.position.set(lx * 6.0, ly * 6.0, lz * 6.0);
      keyLightRef.current.intensity = labOverrides?.lightIntensity ?? 3.55;
    }
    if (ambientLightRef.current) {
      ambientLightRef.current.intensity = labOverrides?.ambientIntensity ?? 0.92;
    }
    if (rimMatRef.current) {
      const ru = rimMatRef.current.uniforms;
      (ru.uSunDir.value as THREE.Vector3).set(lx, ly, lz).normalize();
      ru.uRimIntensity.value = labOverrides?.rimIntensity ?? 0.5;
    }

    // 5. Constant West -> East rotation + pointer hover tilt + drag inertia
    const baseSpeed =
      labOverrides?.rotationSpeed !== undefined
        ? labOverrides.rotationSpeed
        : (Math.PI * 2) / lodSpec.rotationSeconds;
    const hoverSpeedBoost = dragStateRef.current.hovering ? 1.24 : 1.0;

    if (!labOverrides?.freezeForCapture) {
      if (!dragStateRef.current.dragging) {
        spinOffsetRef.current += dragVelYawRef.current * clampedDelta;
        dragPitchRef.current = THREE.MathUtils.clamp(
          dragPitchRef.current + dragVelPitchRef.current * clampedDelta,
          -0.45,
          0.45
        );
        const inertiaDecay = Math.exp(-clampedDelta * 3.4);
        dragVelYawRef.current *= inertiaDecay;
        dragVelPitchRef.current *= inertiaDecay;
        dragPitchRef.current *= Math.exp(-clampedDelta * 0.9);
      }

      spinOffsetRef.current += clampedDelta * baseSpeed * hoverSpeedBoost;
      cloudsGroup.rotation.y += clampedDelta * baseSpeed * (lodSpec.cloudDriftRatio - 1.0);
    }

    const targetHoverX = !isMobile && store.pointer ? store.pointer.x * 0.09 : 0; // <= ~5.2 deg
    const targetHoverY = !isMobile && store.pointer ? -store.pointer.y * 0.08 : 0;
    hoverTiltRef.current.x = THREE.MathUtils.lerp(
      hoverTiltRef.current.x,
      targetHoverX,
      1 - Math.exp(-5 * clampedDelta)
    );
    hoverTiltRef.current.y = THREE.MathUtils.lerp(
      hoverTiltRef.current.y,
      targetHoverY,
      1 - Math.exp(-5 * clampedDelta)
    );

    const overheadPitch = THREE.MathUtils.degToRad(labOverrides?.overheadPitchDeg ?? 32);
    const axialTilt = THREE.MathUtils.degToRad(labOverrides?.axialTiltDeg ?? 10);
    const initYaw = THREE.MathUtils.degToRad(labOverrides?.initialYawDeg ?? 12);

    spinGroup.parent!.rotation.set(
      overheadPitch + compensatePitch + hoverTiltRef.current.y + dragPitchRef.current,
      compensateYaw,
      -axialTilt * 0.45
    );
    spinGroup.parent!.scale.setScalar(globeScale * entranceScaleRef.current);
    if (rimMeshRef.current) {
      rimMeshRef.current.scale.setScalar(globeScale * entranceScaleRef.current);
    }

    spinGroup.rotation.y = initYaw + spinOffsetRef.current;

    void UNIT_Z;
  });

  return (
    <group ref={rootGroupRef} visible={false}>
      {/* Pure dark card backdrop & distant space stars behind the globe */}
      <mesh ref={cardBackdropRef} renderOrder={-2}>
        <planeGeometry args={[1, 1]} />
        <meshBasicMaterial color={EARTH_PALETTE.spaceCardBg} depthWrite={false} />
      </mesh>

      <group ref={starFieldGroupRef} renderOrder={-1}>
        <points geometry={starGeo} frustumCulled={false}>
          <shaderMaterial
            ref={starMatRef}
            vertexShader={STAR_VERT}
            fragmentShader={STAR_FRAG}
            uniforms={starUniforms}
            transparent
            depthWrite={false}
          />
        </points>
      </group>

      {/* Low-key cool navy night fill + directional warm sunlight from the right */}
      <ambientLight
        ref={ambientLightRef}
        color={EARTH_PALETTE.ambientNight}
        intensity={0.92}
        visible={visible}
      />
      <hemisphereLight
        args={["#5C8AE0", "#132D6B", 0.50]}
        visible={visible}
      />
      <directionalLight
        ref={keyLightRef}
        color={EARTH_PALETTE.sunWarm}
        intensity={3.55}
        visible={visible}
      />

      {/* Subtle warm sunlight atmospheric corona behind the sunlit limb (no dark halo ring) */}
      <mesh ref={rimMeshRef} position={[0, 0, -0.02]} frustumCulled={false}>
        <planeGeometry args={[2.72, 2.72]} />
        <shaderMaterial
          ref={rimMatRef}
          vertexShader={RIM_VERT}
          fragmentShader={RIM_FRAG}
          uniforms={rimUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>

      {/* Tilted Earth pivot */}
      <group>
        <group ref={planetSpinGroupRef}>
          {/* Faceted flat-shaded continents + ocean + coastline cliff walls */}
          <mesh geometry={globeGeo} frustumCulled={false}>
            <meshLambertMaterial vertexColors flatShading />
          </mesh>

          {/* Forest evergreen cone instances */}
          <instancedMesh
            ref={treesInstancedRef}
            args={[treeGeo, undefined, lodData.treeCount]}
            frustumCulled={false}
          >
            <meshLambertMaterial
              flatShading
              emissive="#092114"
              emissiveIntensity={0.35}
            />
          </instancedMesh>

          {/* Drifting white flat-shaded cloud clusters */}
          <group ref={cloudsSpinGroupRef}>
            <instancedMesh
              ref={cloudsInstancedRef}
              args={[cloudGeo, undefined, lodData.cloudCount]}
              frustumCulled={false}
            >
              <meshLambertMaterial
                color={EARTH_PALETTE.cloud}
                flatShading
                emissive="#1D3668"
                emissiveIntensity={0.42}
              />
            </instancedMesh>
          </group>
        </group>
      </group>
    </group>
  );
}
