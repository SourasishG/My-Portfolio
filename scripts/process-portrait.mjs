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
 * untouched outside `/public`). Removes slate-blue background spill along
 * semi-transparent cutout edges by extrapolating local opaque foreground RGB,
 * applies gentle tonal/clarity polish without altering facial features or skin
 * texture, exports sRGB AVIF + WebP (< 150 KB each), and refreshes the matching
 * GPU dissolve textures (`portrait-alpha.webp`, `portrait-luminance.webp`,
 * `portrait-weight.webp`) so rest photo and particle dissolve align 1:1.
 */
function clampByte(n) {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

function decontaminateAndRefineAlpha(raw, width, height) {
  const out = Buffer.from(raw);
  const opaqueThreshold = 242;
  const searchRadius = 6;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      const a = raw[idx + 3];
      if (a === 0 || a >= opaqueThreshold) continue;

      // Sample nearest opaque interior foreground pixels to strip blue-grey backdrop spill
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let sumW = 0;

      for (let dy = -searchRadius; dy <= searchRadius; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -searchRadius; dx <= searchRadius; dx++) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const dist2 = dx * dx + dy * dy;
          if (dist2 === 0 || dist2 > searchRadius * searchRadius) continue;

          const nIdx = (ny * width + nx) * 4;
          if (raw[nIdx + 3] >= opaqueThreshold) {
            const w = 1 / dist2;
            sumR += raw[nIdx] * w;
            sumG += raw[nIdx + 1] * w;
            sumB += raw[nIdx + 2] * w;
            sumW += w;
          }
        }
      }

      const fgR = sumW > 0 ? sumR / sumW : raw[idx];
      const fgG = sumW > 0 ? sumG / sumW : raw[idx + 1];
      const fgB = sumW > 0 ? sumB / sumW : raw[idx + 2];

      // Replace semi-transparent spill smoothly toward true interior hair/blazer/skin RGB
      const t = (opaqueThreshold - a) / opaqueThreshold;
      const replaceMix = Math.min(1, t * 1.15);
      out[idx] = clampByte(raw[idx] * (1 - replaceMix) + fgR * replaceMix);
      out[idx + 1] = clampByte(raw[idx + 1] * (1 - replaceMix) + fgG * replaceMix);
      out[idx + 2] = clampByte(raw[idx + 2] * (1 - replaceMix) + fgB * replaceMix);

      // Trim wispy bright slate-blue halo tail (< 28 alpha) cleanly while preserving smooth AA edge
      let normA = a / 255;
      if (a < 28) {
        normA *= Math.max(0, (a - 10) / 18);
      } else {
        normA = Math.pow(normA, 1.18);
      }
      out[idx + 3] = clampByte(normA * 255);
    }
  }

  return out;
}

/**
 * Gentle photographic curve: subtle clarity on eyes/glasses + very mild shadow/midtone lift
 * so jacket lapels & dark hair retain separation without altering skin hue or smoothness.
 */
function applyGentleStudioTone(raw, width, height) {
  const out = Buffer.from(raw);
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const n = i / 255;
    // Slight shadow separation + gentle highlight protection (gamma 0.96 + subtle contrast)
    const lifted = Math.pow(n, 0.96);
    const sCurve = lifted + 0.022 * Math.sin(lifted * Math.PI * 2 - Math.PI * 0.5) * 0.5;
    lut[i] = clampByte(Math.min(1, Math.max(0, sCurve)) * 255);
  }

  const pxCount = width * height;
  for (let i = 0; i < pxCount; i++) {
    const p = i * 4;
    if (out[p + 3] === 0) continue;
    out[p] = lut[out[p]];
    out[p + 1] = lut[out[p + 1]];
    out[p + 2] = lut[out[p + 2]];
  }
  return out;
}

async function generateWeightMap(alphaRaw, width, height) {
  if (alphaRaw.length !== width * height) {
    throw new Error(`Expected 1-channel alpha buffer (${width * height}), got ${alphaRaw.length}`);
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
  const decontaminated = decontaminateAndRefineAlpha(srcRaw, width, height);
  const toned = applyGentleStudioTone(decontaminated, width, height);

  // Subtle optical crispness for eyes/glasses/hair without ringing or artificial smoothing
  const cleanedBuffer = await sharp(toned, {
    raw: { width, height, channels: 4 },
  })
    .sharpen({ sigma: 0.55, m1: 0, m2: 1.15, x1: 2, y2: 5, y3: 5 })
    .png()
    .toBuffer();

  // Primary Hero colour exports: AVIF + WebP at full 1024x1024 sRGB (< 150 KB each)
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

  // Mid-size 768px diffuse map + matching alpha/lum/weight maps for GPU PortraitDissolve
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

  // Generate 24x24 tiny colour blur placeholder WebP data URI for Hero LCP next/image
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
