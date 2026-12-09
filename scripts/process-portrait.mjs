import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

const ROOT = process.cwd();
const SRC_MAIN = path.join(ROOT, "assets", "source-portraits", "portrait-main.jpg");
const SRC_CUTOUT = path.join(ROOT, "assets", "source-portraits", "portrait-cutout.png");
const OUT_DIR = path.join(ROOT, "public", "images", "profile");

/**
 * Natural, non-destructive studio portrait processor for Sourasish Ghosh's
 * Hero compass portrait (`SIGNAL` portfolio).
 *
 * Reads the untouched studio source (`/assets/source-portraits/portrait-main.jpg`)
 * alongside its cutout alpha mask (`/assets/source-portraits/portrait-cutout.png`).
 * Uses local background estimation from empty studio sky pixels plus foreground
 * colour decontamination along the outer border so wispy blue-slate background haze
 * disappears completely on dark `#07080A` / `#000000` without biting into ears,
 * glasses, or skin, and without AI upscaling or skin smoothing.
 */
function clampByte(n) {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function cleanPortraitMatteWithMaster(origRaw, cutRaw, width, height) {
  const out = Buffer.from(cutRaw);
  const pxCount = width * height;
  const distField = new Float32Array(pxCount).fill(99);

  // Seed distance 0 outside rough cutout
  for (let i = 0; i < pxCount; i++) {
    if (cutRaw[i * 4 + 3] < 40) distField[i] = 0;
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

  // Refine border pixels up to ~11 px inside silhouette
  const bgSearch = 14;
  const fgSearch = 12;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const p4 = i * 4;
      const p3 = i * 3;
      const cutA = cutRaw[p4 + 3];
      const dist = distField[i];

      if (cutA === 0 || dist > 11.0) {
        if (cutA > 0 && dist > 11.0) {
          // Restore un-premultiplied master RGB cleanly inside opaque interior
          out[p4] = origRaw[p3];
          out[p4 + 1] = origRaw[p3 + 1];
          out[p4 + 2] = origRaw[p3 + 2];
          out[p4 + 3] = cutA;
        }
        continue;
      }

      const origR = origRaw[p3];
      const origG = origRaw[p3 + 1];
      const origB = origRaw[p3 + 2];

      // Protect warm skin tones (ears, cheekbones, neck) from matte tightening
      const isWarmSkin = origR - origB > 12 && origR > 60;
      if (isWarmSkin && cutA >= 160) {
        out[p4] = origR;
        out[p4 + 1] = origG;
        out[p4 + 2] = origB;
        out[p4 + 3] = cutA;
        continue;
      }

      // Estimate pure local studio backdrop color from nearby cutA === 0 pixels in origRaw
      let bgR = 96;
      let bgG = 110;
      let bgB = 124;
      let bgW = 0;
      let sBgR = 0;
      let sBgG = 0;
      let sBgB = 0;

      for (let dy = -bgSearch; dy <= bgSearch; dy += 3) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -bgSearch; dx <= bgSearch; dx += 3) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const nIdx = ny * width + nx;
          if (cutRaw[nIdx * 4 + 3] !== 0) continue;
          const d2 = dx * dx + dy * dy;
          if (d2 === 0 || d2 > bgSearch * bgSearch) continue;
          const np3 = nIdx * 3;
          const w = 1 / (d2 + 9);
          sBgR += origRaw[np3] * w;
          sBgG += origRaw[np3 + 1] * w;
          sBgB += origRaw[np3 + 2] * w;
          bgW += w;
        }
      }
      if (bgW > 0) {
        bgR = sBgR / bgW;
        bgG = sBgG / bgW;
        bgB = sBgB / bgW;
      }

      // Distance of this master pixel from the surrounding studio backdrop
      const deltaBg = Math.hypot(origR - bgR, origG - bgG, origB - bgB);
      const blueCast = origB - origR;

      // Estimate true opaque foreground color slightly deeper inside non-sky silhouette
      let fgR = origR;
      let fgG = origG;
      let fgB = origB;
      let fgW = 0;
      let sFgR = 0;
      let sFgG = 0;
      let sFgB = 0;

      for (let dy = -fgSearch; dy <= fgSearch; dy += 2) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -fgSearch; dx <= fgSearch; dx += 2) {
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const nIdx = ny * width + nx;
          if (distField[nIdx] < 6.0 || cutRaw[nIdx * 4 + 3] < 245) continue;
          const np3 = nIdx * 3;
          const nr = origRaw[np3];
          const ng = origRaw[np3 + 1];
          const nb = origRaw[np3 + 2];
          if (Math.hypot(nr - bgR, ng - bgG, nb - bgB) < 28) continue;
          const d2 = dx * dx + dy * dy;
          const w = 1 / (d2 + 4);
          sFgR += nr * w;
          sFgG += ng * w;
          sFgB += nb * w;
          fgW += w;
        }
      }
      if (fgW > 0) {
        fgR = sFgR / fgW;
        fgG = sFgG / fgW;
        fgB = sFgB / fgW;
      }

      // Remove sky feather pixels (dist <= 9 where master RGB still matches studio blue sky)
      let refinedA = cutA / 255;
      if (!isWarmSkin && dist < 9.5) {
        // Sky haze shows low distance from backdrop & cool blue tint (B - R >= 6)
        const skyLikelihood =
          (1 - smoothstep(14, 46, deltaBg)) * smoothstep(3, 12, blueCast);
        const keepFactor = 1 - skyLikelihood;
        // Also taper extreme outer sub-pixel feathering near the jacket/hair contour
        const rimTaper = dist < 2.2 ? smoothstep(0.0, 2.2, dist) * 0.45 + 0.55 : 1.0;
        refinedA *= keepFactor * rimTaper;
      }

      if (refinedA <= 0.015) {
        out[p4] = 0;
        out[p4 + 1] = 0;
        out[p4 + 2] = 0;
        out[p4 + 3] = 0;
        continue;
      }

      // Colour decontaminate: push border RGB from sky-contaminated value toward true interior hair/blazer
      if (!isWarmSkin && (refinedA < 0.96 || blueCast > 5 || dist < 4.5)) {
        const invFgMix = smoothstep(0.98, 0.2, refinedA) * 0.72 + (dist < 4.0 ? (4.0 - dist) / 4.0 * 0.45 : 0);
        const mixAmt = Math.min(0.96, invFgMix);
        // Un-mix linear background residual as fallback when foreground sample is warm/lighter
        const unmixedR = clampByte((origR - (1 - refinedA) * bgR) / Math.max(0.28, refinedA));
        const unmixedG = clampByte((origG - (1 - refinedA) * bgG) / Math.max(0.28, refinedA));
        const unmixedB = clampByte((origB - (1 - refinedA) * bgB) / Math.max(0.28, refinedA));
        const targetR = Math.min(unmixedR, fgR + 8);
        const targetG = Math.min(unmixedG, fgG + 8);
        const targetB = Math.min(unmixedB, fgB + 8);

        out[p4] = clampByte(origR * (1 - mixAmt) + targetR * mixAmt);
        out[p4 + 1] = clampByte(origG * (1 - mixAmt) + targetG * mixAmt);
        out[p4 + 2] = clampByte(origB * (1 - mixAmt) + targetB * mixAmt);
      } else {
        out[p4] = origR;
        out[p4 + 1] = origG;
        out[p4 + 2] = origB;
      }
      out[p4 + 3] = clampByte(refinedA * 255);
    }
  }

  return { buffer: out, distField };
}

/**
 * Gentle non-destructive studio tone + interior optical clarity:
 * slight shadow lift for suit lapels & beard without skin smoothing or hue shift.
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

    const interiorMask = smoothstep(4.5, 8.0, distField[i]);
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
  if (!fs.existsSync(SRC_MAIN) || !fs.existsSync(SRC_CUTOUT)) {
    throw new Error(`Missing colour source masters in assets/source-portraits/`);
  }
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const { data: origRaw, info } = await sharp(SRC_MAIN)
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { data: cutRaw } = await sharp(SRC_CUTOUT)
    .ensureAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height } = info;
  const { buffer: matted, distField } = cleanPortraitMatteWithMaster(origRaw, cutRaw, width, height);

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

  await sharp(cleanedBuffer)
    .toColourspace("srgb")
    .avif({ quality: 72, effort: 6 })
    .toFile(path.join(OUT_DIR, "portrait-colour-1024.avif"));

  await sharp(cleanedBuffer)
    .toColourspace("srgb")
    .webp({ quality: 86, alphaQuality: 96, preset: "photo" })
    .toFile(path.join(OUT_DIR, "portrait-colour-1024.webp"));

  await sharp(cleanedBuffer)
    .resize(768, 768, { fit: "cover" })
    .flatten({ background: "#07080a" })
    .toColourspace("srgb")
    .webp({ quality: 86, preset: "photo" })
    .toFile(path.join(OUT_DIR, "portrait-colour-diffuse.webp"));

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
