import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import sharp from "sharp";

const ROOT = process.cwd();
const GEOJSON_PATH = path.join(ROOT, "assets", "geo", "ne_50m_land.geojson");
const OUT_TS = path.join(ROOT, "content", "earth", "earthData.ts");
const ARTIFACT_MAP = path.join(
  "C:/Users/Sourasish/.gemini/antigravity/brain/648c1b41-1a13-44d9-a8a5-84ae6b3b9000",
  "earth-biome-map.png"
);

/**
 * Deterministic low-poly Earth build generator.
 *
 * Reads public-domain Natural Earth 1:50m physical land polygons (`ne_50m_land.geojson`),
 * rasterizes a 1024x512 equirectangular land/sea mask with interior holes, computes coastal
 * shelf distance, classifies spherical icosahedron faces across 3 LODs (High detail=22,
 * Mid detail=15, Mobile detail=10), places low-poly pine forest trees and floating cloud
 * clusters, writes compact base64 typed arrays into `content/earth/earthData.ts`, and
 * renders a visual equirectangular biome map PNG for inspection.
 */

export const BIOME = {
  OCEAN_DEEP: 0,
  OCEAN_MID: 1,
  OCEAN_SHALLOW: 2,
  GRASS: 3,
  FOREST: 4,
  SAND: 5,
  MOUNTAIN: 6,
  ICE: 7,
  TUNDRA: 8,
};

function hash2(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function hash3(x, y, z) {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

function fbm3(x, y, z) {
  const a = Math.sin(x * 6.3 + y * 4.1) * Math.cos(z * 5.7 - x * 2.9);
  const b = Math.sin(y * 13.7 - z * 11.3) * Math.cos(x * 12.1 + y * 9.4) * 0.5;
  return a * 0.67 + b * 0.33;
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if ((yi > lat) !== (yj > lat)) {
      const intersectLon = ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
      if (lon < intersectLon) inside = !inside;
    }
  }
  return inside;
}

function computeRingBBox(ring) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < ring.length; i++) {
    const x = ring[i][0];
    const y = ring[i][1];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY, ring };
}

function rasterizeLandMask(geojson, width, height) {
  const polys = [];
  for (const feature of geojson.features) {
    const geom = feature.geometry;
    if (!geom) continue;
    const rawPolys = geom.type === "Polygon" ? [geom.coordinates] : geom.coordinates;
    for (const rings of rawPolys) {
      if (!rings || rings.length === 0) continue;
      const outer = computeRingBBox(rings[0]);
      const holes = rings.slice(1).map(computeRingBBox);
      polys.push({ outer, holes });
    }
  }

  const landMask = new Uint8Array(width * height);
  for (let py = 0; py < height; py++) {
    const lat = 90 - ((py + 0.5) / height) * 180;
    for (let px = 0; px < width; px++) {
      const lon = -180 + ((px + 0.5) / width) * 360;
      let hit = false;
      for (let i = 0; i < polys.length; i++) {
        const { outer, holes } = polys[i];
        if (
          lon < outer.minX ||
          lon > outer.maxX ||
          lat < outer.minY ||
          lat > outer.maxY
        ) {
          continue;
        }
        if (pointInRing(lon, lat, outer.ring)) {
          let inHole = false;
          for (let h = 0; h < holes.length; h++) {
            const hole = holes[h];
            if (
              lon >= hole.minX &&
              lon <= hole.maxX &&
              lat >= hole.minY &&
              lat <= hole.maxY &&
              pointInRing(lon, lat, hole.ring)
            ) {
              inHole = true;
              break;
            }
          }
          if (!inHole) {
            hit = true;
            break;
          }
        }
      }
      landMask[py * width + px] = hit ? 1 : 0;
    }
  }
  return landMask;
}

function computeSeaDistanceField(landMask, width, height) {
  const dist = new Float32Array(width * height);
  for (let i = 0; i < landMask.length; i++) {
    dist[i] = landMask[i] ? 0 : 999;
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      if (dist[i] === 0) continue;
      let d = dist[i];
      const xm = x === 0 ? width - 1 : x - 1;
      if (y > 0) {
        d = Math.min(d, dist[(y - 1) * width + x] + 1);
        d = Math.min(d, dist[(y - 1) * width + xm] + 1.414);
        const xp = x === width - 1 ? 0 : x + 1;
        d = Math.min(d, dist[(y - 1) * width + xp] + 1.414);
      }
      d = Math.min(d, dist[y * width + xm] + 1);
      dist[i] = d;
    }
  }

  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      if (dist[i] === 0) continue;
      let d = dist[i];
      const xp = x === width - 1 ? 0 : x + 1;
      if (y < height - 1) {
        d = Math.min(d, dist[(y + 1) * width + x] + 1);
        d = Math.min(d, dist[(y + 1) * width + xp] + 1.414);
        const xm = x === 0 ? width - 1 : x - 1;
        d = Math.min(d, dist[(y + 1) * width + xm] + 1.414);
      }
      d = Math.min(d, dist[y * width + xp] + 1);
      dist[i] = d;
    }
  }

  return dist;
}

function sampleEquirect(arr, width, height, lon, lat) {
  const u = (((lon + 180) % 360) + 360) % 360 / 360;
  const v = Math.max(0, Math.min(0.99999, (90 - lat) / 180));
  const px = Math.min(width - 1, Math.floor(u * width));
  const py = Math.min(height - 1, Math.floor(v * height));
  return arr[py * width + px];
}

function inOrganicOval(lon, lat, cLon, cLat, rLon, rLat, noise, rotDeg = 0) {
  let dx = (lon - cLon) / rLon;
  let dy = (lat - cLat) / rLat;
  if (rotDeg !== 0) {
    const rad = (rotDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const rx = dx * cos - dy * sin;
    const ry = dx * sin + dy * cos;
    dx = rx;
    dy = ry;
  }
  return dx * dx + dy * dy <= 1.0 + noise * 0.34;
}

/**
 * Classifies land biome from latitude + organic warped ellipses tuned to match
 * the reference poster's chunky white Greenland/polar caps, tan Sahara & Arabia deserts,
 * warm mountain/Sahel browns, and vibrant green forests/grasslands.
 */
function classifyLandBiome(lon, lat, nx, ny, nz) {
  const n = fbm3(nx, ny, nz);

  // Polar ice caps: Antarctica + Greenland + High Arctic islands
  if (lat <= -64 + n * 3.0) return BIOME.ICE;
  if (
    lat >= 58.5 &&
    (inOrganicOval(lon, lat, -41, 72, 22, 13, n, 18) ||
      inOrganicOval(lon, lat, -26, 77, 14, 7, n, 0))
  ) {
    return BIOME.ICE; // Organic Greenland ice dome without cutting Baffin Island squarely
  }
  if (lat >= 74.5 + n * 2.5) return BIOME.ICE; // High Arctic archipelago ice
  if (inOrganicOval(lon, lat, -18.5, 64.9, 5.5, 1.8, n) && n > 0.15) return BIOME.ICE;

  // Major mountain belts (Andes, Rockies, Alps, Ethiopian Highlands, Atlas, Himalaya/Tibet)
  if (inOrganicOval(lon, lat, -69.5, -22, 5.2, 27, n, -8)) {
    return BIOME.MOUNTAIN; // Andes spine
  }
  if (inOrganicOval(lon, lat, -114, 46, 8.5, 15, n, 24)) {
    return BIOME.MOUNTAIN; // Rockies
  }
  if (inOrganicOval(lon, lat, 13, 46.2, 8.5, 2.3, n, -10)) {
    return BIOME.MOUNTAIN; // Alps / Carpathians
  }
  if (inOrganicOval(lon, lat, 40, 8.5, 7.5, 7.2, n, -15)) {
    return BIOME.MOUNTAIN; // Ethiopian highlands / East African Rift
  }
  if (inOrganicOval(lon, lat, 86, 33.5, 15, 6.2, n, -8)) {
    if (n > 0.42 && lat < 35.5) return BIOME.ICE; // High Himalayan snow peaks
    return BIOME.MOUNTAIN; // Himalaya & Tibetan plateau
  }
  if (inOrganicOval(lon, lat, -3.5, 32.5, 7.2, 3.0, n, -18)) {
    return BIOME.MOUNTAIN; // Atlas ridge
  }

  // Major deserts (Sahara, Arabia, Iran/Central Asia, Gobi, Australian Outback, Kalahari/Namib, Sonora)
  if (
    inOrganicOval(lon, lat, 9, 24, 24, 10.5, n, -4) ||
    inOrganicOval(lon, lat, -7, 22, 13, 8.5, n, 12)
  ) {
    return BIOME.SAND; // Sahara
  }
  if (inOrganicOval(lon, lat, 46, 23.5, 13.5, 10.5, n, -22)) {
    return BIOME.SAND; // Arabian Peninsula & Levant
  }
  if (inOrganicOval(lon, lat, 60, 35, 10.5, 8.5, n, 15)) {
    return BIOME.SAND; // Iranian / Kyzylkum
  }
  if (inOrganicOval(lon, lat, 98, 41.5, 14, 5.0, n, 10)) {
    return BIOME.SAND; // Gobi / Taklamakan
  }
  if (inOrganicOval(lon, lat, 131, -24.5, 13, 6.2, n, 6)) {
    return BIOME.SAND; // Australian Outback
  }
  if (inOrganicOval(lon, lat, 18, -23.5, 6.2, 6.0, n, -12)) {
    return BIOME.SAND; // Namib / Kalahari
  }
  if (inOrganicOval(lon, lat, -110, 30.5, 7.0, 6.5, n, 18)) {
    return BIOME.SAND; // Sonora / Mojave
  }

  // Soft Sahel semi-arid scrub pockets along Sahara southern fringe
  if (inOrganicOval(lon, lat, 14, 13.5, 25, 3.2, n, -3) && n > 0.08) {
    return BIOME.MOUNTAIN;
  }

  // Northern boreal tundra transition belt
  if (lat >= 62.5 + n * 3.0) return BIOME.TUNDRA;

  // Forest vs Grass across temperate, boreal, and tropical belts
  const isTropicalForest =
    inOrganicOval(lon, lat, -61, -3.5, 16, 11.5, n, 10) || // Amazon
    inOrganicOval(lon, lat, 20, 0, 12.5, 8.5, n) || // Congo Basin
    inOrganicOval(lon, lat, 112, 5, 24, 15, n, -15); // SE Asia
  const isNorthernForest =
    inOrganicOval(lon, lat, 68, 56, 62, 8.5, n) || // Eurasian taiga / Europe
    inOrganicOval(lon, lat, -96, 52, 42, 10, n, -6); // North America boreal

  if (isTropicalForest) {
    return n > -0.28 ? BIOME.FOREST : BIOME.GRASS;
  }
  if (isNorthernForest) {
    return n > -0.06 ? BIOME.FOREST : BIOME.GRASS;
  }
  if (Math.abs(lat) < 22) {
    return n > 0.14 ? BIOME.FOREST : BIOME.GRASS;
  }
  return n > 0.28 ? BIOME.FOREST : BIOME.GRASS;
}

function classifyOceanBiome(seaDistPx, jitter) {
  if (seaDistPx <= 7.0 + jitter * 1.5) return BIOME.OCEAN_SHALLOW;
  if (seaDistPx <= 22.0 + jitter * 3.5) return BIOME.OCEAN_MID;
  return BIOME.OCEAN_DEEP;
}

function dirToLatLon(x, y, z) {
  const lat = Math.asin(Math.max(-1, Math.min(1, y))) * (180 / Math.PI);
  // x = sin(lon)*cos(lat), z = cos(lon)*cos(lat) -> lon=0 faces +Z toward viewer!
  const lon = Math.atan2(x, z) * (180 / Math.PI);
  return { lon, lat };
}

function buildLodData(detail, landMask, seaDist, maskW, maskH, targetTreeCount, targetCloudCount) {
  const rawGeo = new THREE.IcosahedronGeometry(1, detail);
  const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo;
  const pos = geo.getAttribute("position").array;
  const faceCount = pos.length / 9;

  const biomes = new Uint8Array(faceCount);
  const faceSeeds = new Uint8Array(faceCount);
  const candidateTrees = [];

  for (let f = 0; f < faceCount; f++) {
    const b = f * 9;
    const ax = pos[b];
    const ay = pos[b + 1];
    const az = pos[b + 2];
    const bx = pos[b + 3];
    const by = pos[b + 4];
    const bz = pos[b + 5];
    const cx = pos[b + 6];
    const cy = pos[b + 7];
    const cz = pos[b + 8];

    const mx = (ax + bx + cx) / 3;
    const my = (ay + by + cy) / 3;
    const mz = (az + bz + cz) / 3;
    const mLen = Math.hypot(mx, my, mz) || 1;
    const nx = mx / mLen;
    const ny = my / mLen;
    const nz = mz / mLen;

    // Sample centroid + 3 biased corner-midpoints to preserve narrow channels & islands cleanly
    const samples = [
      [nx, ny, nz],
      [(mx * 0.55 + ax * 0.45), (my * 0.55 + ay * 0.45), (mz * 0.55 + az * 0.45)],
      [(mx * 0.55 + bx * 0.45), (my * 0.55 + by * 0.45), (mz * 0.55 + bz * 0.45)],
      [(mx * 0.55 + cx * 0.45), (my * 0.55 + cy * 0.45), (mz * 0.55 + cz * 0.45)],
    ];
    let landHits = 0;
    for (let s = 0; s < samples.length; s++) {
      const sx = samples[s][0];
      const sy = samples[s][1];
      const sz = samples[s][2];
      const sl = Math.hypot(sx, sy, sz) || 1;
      const { lon, lat } = dirToLatLon(sx / sl, sy / sl, sz / sl);
      landHits += sampleEquirect(landMask, maskW, maskH, lon, lat);
    }

    const { lon, lat } = dirToLatLon(nx, ny, nz);
    const seed = hash3(nx * 19.3, ny * 23.7, nz * 17.1);
    faceSeeds[f] = Math.round(seed * 255);

    if (landHits >= 2) {
      const biome = classifyLandBiome(lon, lat, nx, ny, nz);
      biomes[f] = biome;
      const inGreenlandNeighborhood = lon > -62 && lon < -10 && lat > 58;
      if (
        (biome === BIOME.FOREST || (biome === BIOME.GRASS && seed > 0.65)) &&
        lat >= -54 &&
        lat <= 60.5 &&
        !inGreenlandNeighborhood
      ) {
        candidateTrees.push({
          nx,
          ny,
          nz,
          isForest: biome === BIOME.FOREST,
          weight: (biome === BIOME.FOREST ? 1.0 : 0.42) * (0.6 + 0.4 * seed),
          seed,
        });
      }
    } else {
      const dSea = sampleEquirect(seaDist, maskW, maskH, lon, lat);
      biomes[f] = classifyOceanBiome(dSea, seed - 0.5);
    }
  }

  geo.dispose();

  // Select well-spaced low-poly pine tree instances across forests & grassy highlands
  candidateTrees.sort((a, b) => b.weight - a.weight);
  const selectedTrees = [];
  const minAngularDot = Math.cos(detail >= 18 ? 0.068 : detail >= 13 ? 0.078 : 0.095);
  for (let i = 0; i < candidateTrees.length && selectedTrees.length < targetTreeCount; i++) {
    const t = candidateTrees[i];
    let tooClose = false;
    for (let j = Math.max(0, selectedTrees.length - 140); j < selectedTrees.length; j++) {
      const o = selectedTrees[j];
      const dot = t.nx * o.nx + t.ny * o.ny + t.nz * o.nz;
      if (dot > minAngularDot * (t.isForest ? 1.0005 : 0.9992)) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) {
      // Encode surface normal [nx, ny, nz] + scale + tone mix cleanly
      selectedTrees.push({
        nx: Number(t.nx.toFixed(4)),
        ny: Number(t.ny.toFixed(4)),
        nz: Number(t.nz.toFixed(4)),
        s: Number((0.84 + hash2(i * 3.1 + 7) * 0.46).toFixed(2)),
        c: Number(hash2(i * 5.7 + 11).toFixed(2)),
      });
    }
  }

  // Generate scattered fluffy cloud cluster coordinates via Fibonacci sphere + deterministic perturbation
  const clouds = [];
  const goldenRatio = (1 + Math.sqrt(5)) / 2;
  for (let i = 0; i < targetCloudCount; i++) {
    const t = (i + 0.5) / targetCloudCount;
    const y = 1 - 2 * t;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = (2 * Math.PI * i) / goldenRatio + (hash2(i * 11.3 + 2) - 0.5) * 0.42;
    const px = Math.cos(theta) * r;
    const py = y * 0.92 + (hash2(i * 7.9 + 5) - 0.5) * 0.14;
    const pz = Math.sin(theta) * r;
    const len = Math.hypot(px, py, pz) || 1;
    clouds.push({
      nx: Number((px / len).toFixed(4)),
      ny: Number((py / len).toFixed(4)),
      nz: Number((pz / len).toFixed(4)),
      alt: Number((1.046 + hash2(i * 4.3 + 9) * 0.024).toFixed(3)),
      scale: Number((0.92 + hash2(i * 6.1 + 3) * 0.48).toFixed(2)),
      variant: i % 3,
    });
  }

  const packedTrees = [];
  for (const t of selectedTrees) {
    packedTrees.push(t.nx, t.ny, t.nz, t.s, t.c);
  }
  const packedClouds = [];
  for (const c of clouds) {
    packedClouds.push(c.nx, c.ny, c.nz, c.alt, c.scale, c.variant);
  }

  return {
    detail,
    faceCount,
    biomesB64: Buffer.from(biomes).toString("base64"),
    seedsB64: Buffer.from(faceSeeds).toString("base64"),
    treeCount: selectedTrees.length,
    trees: packedTrees,
    cloudCount: clouds.length,
    clouds: packedClouds,
  };
}

async function exportBiomePreviewMap(landMask, seaDist, width, height) {
  const paletteRgb = {
    [BIOME.OCEAN_DEEP]: [11, 70, 158],
    [BIOME.OCEAN_MID]: [21, 112, 204],
    [BIOME.OCEAN_SHALLOW]: [34, 174, 232],
    [BIOME.GRASS]: [92, 191, 63],
    [BIOME.FOREST]: [46, 143, 46],
    [BIOME.SAND]: [215, 178, 110],
    [BIOME.MOUNTAIN]: [140, 110, 69],
    [BIOME.ICE]: [247, 250, 253],
    [BIOME.TUNDRA]: [74, 145, 69],
  };

  const img = Buffer.alloc(width * height * 3);
  for (let py = 0; py < height; py++) {
    const lat = 90 - ((py + 0.5) / height) * 180;
    const phi = (lat * Math.PI) / 180;
    for (let px = 0; px < width; px++) {
      const lon = -180 + ((px + 0.5) / width) * 360;
      const theta = (lon * Math.PI) / 180;
      const idx = py * width + px;
      let b;
      if (landMask[idx]) {
        const nx = Math.sin(theta) * Math.cos(phi);
        const ny = Math.sin(phi);
        const nz = Math.cos(theta) * Math.cos(phi);
        b = classifyLandBiome(lon, lat, nx, ny, nz);
      } else {
        b = classifyOceanBiome(seaDist[idx], 0);
      }
      const col = paletteRgb[b];
      img[idx * 3] = col[0];
      img[idx * 3 + 1] = col[1];
      img[idx * 3 + 2] = col[2];
    }
  }

  fs.mkdirSync(path.dirname(ARTIFACT_MAP), { recursive: true });
  await sharp(img, { raw: { width, height, channels: 3 } }).png().toFile(ARTIFACT_MAP);
}

async function main() {
  if (!fs.existsSync(GEOJSON_PATH)) {
    throw new Error(`Missing Natural Earth land GeoJSON at ${GEOJSON_PATH}`);
  }
  const geojson = JSON.parse(fs.readFileSync(GEOJSON_PATH, "utf8"));
  const W = 1024;
  const H = 512;
  const landMask = rasterizeLandMask(geojson, W, H);
  const seaDist = computeSeaDistanceField(landMask, W, H);

  await exportBiomePreviewMap(landMask, seaDist, W, H);

  const high = buildLodData(19, landMask, seaDist, W, H, 310, 22);
  const mid = buildLodData(14, landMask, seaDist, W, H, 230, 18);
  const low = buildLodData(10, landMask, seaDist, W, H, 160, 14);

  const fileContent = `// AUTO-GENERATED by \`scripts/build-earth.mjs\`. Do not edit manually.
// Source: Natural Earth 1:50m Physical Land Polygons (Public Domain, ne_50m_land.geojson).

export interface EarthLodPayload {
  detail: number;
  faceCount: number;
  biomesB64: string;
  seedsB64: string;
  treeCount: number;
  trees: readonly number[];
  cloudCount: number;
  clouds: readonly number[];
}

export const EARTH_DATA: Record<"high" | "mid" | "low", EarthLodPayload> = {
  high: ${JSON.stringify(high)},
  mid: ${JSON.stringify(mid)},
  low: ${JSON.stringify(low)},
};
`;

  fs.mkdirSync(path.dirname(OUT_TS), { recursive: true });
  fs.writeFileSync(OUT_TS, fileContent, "utf8");

  const sizeKb = (Buffer.byteLength(fileContent, "utf8") / 1024).toFixed(1);
  console.log(`Generated ${OUT_TS} (${sizeKb} KB raw)`);
  console.log("HIGH:", high.faceCount, "faces,", high.treeCount, "trees,", high.cloudCount, "clouds");
  console.log("MID:", mid.faceCount, "faces,", mid.treeCount, "trees,", mid.cloudCount, "clouds");
  console.log("LOW:", low.faceCount, "faces,", low.treeCount, "trees,", low.cloudCount, "clouds");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
