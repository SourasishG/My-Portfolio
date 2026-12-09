import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = process.cwd();
const SRC_CUTOUT = path.join(ROOT, "assets", "source-portraits", "portrait-cutout.png");
const OUT_DIR = path.join(ROOT, "public", "images", "profile");

/**
 * Natural, non-destructive studio portrait processor for Sourasish Ghosh's
 * Hero compass portrait (`SIGNAL` portfolio).
 *
 * Strictly read-only on `/assets/source-portraits/portrait-cutout.png` (kept
 * untouched outside `/public`). Strips slate-blue backdrop fringe across the
 * outer hair & lapel boundary by anchoring border spill removal to deeper
 * interior non-skin foreground pixels (6-11 px inside silhouette), protects
 * skin tones (warm R-B channels stay untouched), applies subtle tone/clarity,
 * exports AVIF + WebP (< 150 KB each), and refreshes matching GPU dissolve maps.
 */
function clampByte(n) {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

/**
 * Computes Manhattan/Euclidean border distance (up to maxDist px) from any
 * near-transparent background pixel (alpha < 128), then removes cool slate
 * background halo along dark hair/suit edges without eroding ears/skin/glasses.
 */
function cleanPortraitMatte(raw, width, height) {
  const out = Buffer.from(raw);
  const pxCount = width * height;
  const distField = new Float32Array(pxCount).fill(99);

  // Pass 1: Seed 0 distance on transparent pixels; propagate chamfer distances
  for (let i = 0; i < pxCount; i++) {
    if (raw[i * 4 + 3] < 128) distField[i] = 0;
  }
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      let d = distField[i];
      if (d === 0) continue;
      if (x > 0) d = Math.min(d, distField[i - 1] + 1);
      if (y > 0) d = Math.min(d, distField[i - width] + 1);
      if (x > 0 && y > 0) d = Math.min(d, distField[i - width - 1] + 1.414);
      if (x < width - 1 && y > 0) d = Math.min(d, distField[i - width + 1] + 1.414);
      distField[i] = d;
    }
  }
  for (let y = height - 1; y >= 0; y--) {
    for (let x = width - 1; x >= 0; x--) {
      const i = y * width + x;
      let d = distField[i];
      if (d === 0) continue;
      if (x < width - 1) d = Math.min(d, distField[i + 1] + 1);
      if (y < height - 1) d = Math.min(d, distField[i + width] + 1);
      if (x < width - 1 && y < height - 1) d = Math.min(d, distField[i + width + 1] + 1.414);
      if (x > 0 && y < height - 1) d = Math.min(d, distField[i + width - 1] + 1.414);
      distField[i] = d;
    }
  }

  // Pass 2: Strip backdrop blue-grey spill along outer ~6.5 px silhouette edge
  const searchRadius = 11;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const p = i * 4;
      const a = raw[p + 3];
      const dist = distField[i];
      if (a === 0 || dist > 6.8) continue;

      const r = raw[p];
      const g = raw[p + 1];
      const b = raw[p + 2];

      // Warm skin check (cheeks, ears, neck): R noticeably higher than B -> preserve natural skin color
      const isWarmSkin = r - b > 16 && r > 68;
      if (isWarmSkin && a >= 180) continue;

      // Sample true deep interior pixels (dist >= 5.5 px, alpha >= 248) within radius
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumW = 0;

      for (let dy = -searchRadius; dy <= searchRadius; dy += 2) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -searchRadius; dx <= searchRadius; dx += 2) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const nIdx = ny * width + nx;
          if (distField[nIdx] < 5.5) continue;
          const np = nIdx * 4;
          if (raw[np + 3] < 248) continue;

          const d2 = dx * dx + dy * dy;
          if (d2 === 0 || d2 > searchRadius * searchRadius) continue;
          const w = 1 / (d2 + 4);
          sumR += raw[np] * w;
          sumG += raw[np + 1] * w;
          sumB += raw[np + 2] * w;
          sumW += w;
        }
      }

      if (sumW > 0) {
        const fgR = sumR / sumW;
        const fgG = sumG / sumW;
        const fgB = sumB / sumW;
        const fgLum = (fgR + fgG + fgB) / 3;
        const curLum = (r + g + b) / 3;

        // Strongest spill replacement where backdrop blue-grey lightened hair/suit edges
        const isCoolSpill = b >= r - 2 || curLum > fgLum + 8;
        if (!isWarmSkin && (isCoolSpill || a < 245)) {
          const boundaryFactor = Math.max(0, Math.min(1, (6.5 - dist) / 5.5));
          const mixAmt = a < 220 ? Math.max(boundaryFactor, 0.85) : boundaryFactor * 0.92;
          out[p] = clampByte(r * (1 - mixAmt) + fgR * mixAmt);
          out[p + 1] = clampByte(g * (1 - mixAmt) + fgG * mixAmt);
          out[p + 2] = clampByte(b * (1 - mixAmt) + fgB * mixAmt);
        }
      }

      // Gently tighten wispy transparent halo tails (< 2 px from edge) while keeping soft AA curls
      if (!isWarmSkin && dist < 2.2) {
        const edgeScale = dist < 0.75 ? 0.35 : Math.min(1, (dist - 0.3) / 1.9);
        let na = (a / 255) * (0.45 + 0.55 * edgeScale);
        if (a < 36) na *= Math.max(0, (a - 14) / 22);
        out[p + 3] = clampByte(na * 255);
      } else if (a < 28) {
        out[p + 3] = 0;
      }
    }
  }

  return { buffer: out, distField };
}

/**
 * Gentle photographic curve + masked interior clarity:
 * slight midtone/shadow lift for clear dark blazer lapels while preserving true
 * South Asian skin warmth and protecting alpha border edges against sharpen rings.
 */
function applyToneAndMaskedClarity(matted, sharpenedRgb, distField, width, height) {
  const out = Buffer.from(matted);
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const n = i / 255;
    const lifted = Math.pow(n, 0.955);
    const sCurve = lifted + 0.02 * Math.sin(lifted * Math.PI * 2 - Math.PI * 0.5) * 0.5;
    lut[i] = clampByte(Math.min(1, Math.max(0, sCurve)) * 255);
  }

  const pxCount = width * height;
  for (let i = 0; i < pxCount; i++) {
    const p = i * 4;
    if (out[p + 3] === 0) continue;

    // Blend subtle unsharp clarity ONLY well inside silhouette (>= 4.5 px from edge)
    const interiorMask = Math.max(0, Math.min(1, (distField[i] - 3.5) / 3.0));
    const r = out[p] * (1 - interiorMask) + sharpenedRgb[i * 3] * interiorMask;
    const g = out[p + 1] * (1 - interiorMask) + sharpenedRgb[i * 3 + 1] * interiorMask;
    const b = out[p + 2] * (1 - interiorMask) + sharpenedRgb[i * 3 + 2] * interiorMask;

    out[p] = lut[clampByte(r)];
    out[p + 1] = lut[clampByte(g)];
    out[p + 2] = lut[clampByte(b)];
  }
  return out;
}

async function generateWeightMap(alphaRaw, width, height) {
  if (alphaRaw.length !== width * height) {
    throw new Error(`Expected 1-channel alpha (${width * height}), got ${alphaRaw.length}`);
  }
  const weightMask = Buffer.alloc(width * height);
  const cx = 0.5;
  const cy = 0.36;

  for (let y = 0; y < height; y++) {
    const ny = y / (height - 1);
    for (let x = 0; x < width; x++) {
      const nx = x / (width - 1);
      const a = alphaRaw[y * width + x] / 255;
      if (a < 0.05) {
        weightMask[y * width + x] = 0;
        continue;
      }
      const dx = (nx - cx) / 0.24;
      const dy = (ny - cy) / 0.28;
      const dist = Math.hypot(dx, dy);
      const t = Math.max(0, Math.min(1, (1.15 - dist) / 0.95));
      const smooth = t * t * (3 - 2 * t);
      const rowCut = Math.max(0, Math.min(1, (0.72 - ny) / 0.24));
      weightMask[y * width + x] = Math.round(smooth * rowCut * 255);
    }
  }

  const gray256 = await sharp(weightMask, { raw: { width, height, channels: 1 } })
    .resize(256, 256, { kernel: "cubic" })
    .blur(4.5)
    .raw()
    .toBuffer();

  const rgb256 = Buffer.alloc(256 * 256 * 3);
  for (let i = 0; i < 256 * 256; i++) {
    const v = gray256[i];
    rgb256[i * 3] = v;
    rgb256[i * 3 + 1] = v;
    rgb256[i * 3 + 2] = v;
  }

  return sharp(rgb256, { raw: { width: 256, height: 256, channels: 3 } })
    .webp({ quality: 82, preset: "picture" })
    .toBuffer();
}

async function main() {
  if (!fs.existsSync(SRC_CUTOUT)) {
    throw new Error(`Missing untouched colour source: ${SRC_CUTOUT}`);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const { data: srcRaw, info } = await sharp(SRC_CUTOUT)
    .ensureAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  const { buffer: matted, distField } = cleanPortraitMatte(srcRaw, width, height);

  // Produce optical clarity pass on flattened dark-ground RGB so alpha border never creates white sharpen halos
  const sharpenedRgb = await sharp(matted, { raw: { width, height, channels: 4 } })
    .flatten({ background: "#07080a" })
    .sharpen({ sigma: 0.6, m1: 0, m2: 1.15, x1: 2, y2: 5, y3: 5 })
    .raw()
    .toBuffer();

  const finalRaw = applyToneAndMaskedClarity(matted, sharpenedRgb, distField, width, height);
  const cleanedBuffer = await sharp(finalRaw, {
    raw: { width, height, channels: 4 },
  })
    .png()
    .toBuffer();

  const avifPath = path.join(OUT_DIR, "portrait-colour-1024.avif");
  const webpPath = path.join(OUT_DIR, "portrait-colour-1024.webp");

  await sharp(cleanedBuffer)
    .toColourspace("srgb")
    .avif({ quality: 72, effort: 6 })
    .toFile(avifPath);

  await sharp(cleanedBuffer)
    .toColourspace("srgb")
    .webp({ quality: 86, alphaQuality: 96, preset: "photo" })
    .toFile(webpPath);

  const diffusePath = path.join(OUT_DIR, "portrait-colour-diffuse.webp");
  await sharp(cleanedBuffer)
    .resize(768, 768, { fit: "cover" })
    .flatten({ background: "#07080a" })
    .toColourspace("srgb")
    .webp({ quality: 86, preset: "photo" })
    .toFile(diffusePath);

  const { data: alphaExtract, info: alphaInfo } = await sharp(cleanedBuffer)
    .resize(768, 768, { fit: "cover" })
    .extractChannel("alpha")
    .raw()
    .toBuffer({ resolveWithObject: true });

  const alphaRgb = Buffer.alloc(alphaInfo.width * alphaInfo.height * 3);
  for (let i = 0; i < alphaInfo.width * alphaInfo.height; i++) {
    const v = alphaExtract[i];
    alphaRgb[i * 3] = v;
    alphaRgb[i * 3 + 1] = v;
    alphaRgb[i * 3 + 2] = v;
  }
  await sharp(alphaRgb, {
    raw: { width: alphaInfo.width, height: alphaInfo.height, channels: 3 },
  })
    .webp({ quality: 84, preset: "picture" })
    .toFile(path.join(OUT_DIR, "portrait-alpha.webp"));

  await sharp(cleanedBuffer)
    .resize(768, 768, { fit: "cover" })
    .removeAlpha()
    .grayscale()
    .toColourspace("srgb")
    .webp({ quality: 84, preset: "picture" })
    .toFile(path.join(OUT_DIR, "portrait-luminance.webp"));

  const fullAlpha = await sharp(cleanedBuffer)
    .extractChannel("alpha")
    .toColourspace("b-w")
    .raw()
    .toBuffer();
  const weightBuf = await generateWeightMap(fullAlpha, width, height);
  fs.writeFileSync(path.join(OUT_DIR, "portrait-weight.webp"), weightBuf);

  const blurBuf = await sharp(cleanedBuffer)
    .resize(24, 24, { fit: "cover" })
    .flatten({ background: "#0b0d13" })
    .webp({ quality: 55 })
    .toBuffer();
  const blurDataUri = `data:image/webp;base64,${blurBuf.toString("base64")}`;

  for (const name of [
    "portrait-colour-1024.avif",
    "portrait-colour-1024.webp",
    "portrait-colour-diffuse.webp",
    "portrait-alpha.webp",
    "portrait-luminance.webp",
    "portrait-weight.webp",
  ]) {
    const f = path.join(OUT_DIR, name);
    const meta = await sharp(f).metadata();
    const stat = fs.statSync(f);
    console.log(`${name}: ${meta.width}x${meta.height} ${meta.space} ${meta.channels}ch ${(stat.size / 1024).toFixed(1)} KB`);
  }
  console.log(`BLUR_DATA_URI (${blurDataUri.length} chars): ${blurDataUri}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
