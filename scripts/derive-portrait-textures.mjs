/**
 * Deterministic derived texture pipeline for Hero Portrait Dissolve.
 * Reads original `public/images/profile/portrait-bw.webp` (never modifies it, never alters facial features)
 * and outputs 3 lightweight WebP textures for single-draw-call GPU point-cloud rendering:
 *  - `portrait-luminance.webp` (768x768 monochrome luminance with black background mask)
 *  - `portrait-alpha.webp`     (768x768 smoothed silhouette alpha mask)
 *  - `portrait-weight.webp`    (256x256 dissolve retention map: center face = 1.0 last, hair/shoulders = 0.0 first)
 */

import path from "node:path";
import fs from "node:fs";
import sharp from "sharp";

const ROOT = process.cwd();
const SRC = path.join(ROOT, "public", "images", "profile", "portrait-bw.webp");
const OUT_DIR = path.join(ROOT, "public", "images", "profile");

async function main() {
  if (!fs.existsSync(SRC)) {
    throw new Error(`Missing source portrait cutout at ${SRC}`);
  }

  const meta = await sharp(SRC).metadata();
  console.log("Source:", { width: meta.width, height: meta.height, channels: meta.channels, bytes: fs.statSync(SRC).size });

  // 1. Alpha mask (768x768): extract channel 3 separately first so sharp never mixes RGB & alpha steps
  const alphaSize = 768;
  const { data: alphaSrcRaw, info: alphaSrcInfo } = await sharp(SRC)
    .ensureAlpha()
    .extractChannel(3)
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { data: alphaRaw, info: alphaInfo } = await sharp(alphaSrcRaw, {
    raw: { width: alphaSrcInfo.width, height: alphaSrcInfo.height, channels: 1 },
  })
    .resize(alphaSize, alphaSize, { fit: "contain", kernel: sharp.kernel.lanczos3 })
    .blur(0.7)
    .toColorspace("b-w")
    .raw()
    .toBuffer({ resolveWithObject: true });

  const alphaOutPath = path.join(OUT_DIR, "portrait-alpha.webp");
  await sharp(alphaRaw, {
    raw: { width: alphaInfo.width, height: alphaInfo.height, channels: alphaInfo.channels },
  })
    .extractChannel(0)
    .toColorspace("b-w")
    .webp({ quality: 88, effort: 5 })
    .toFile(alphaOutPath);

  // 2. Monochrome luminance map (768x768): premultiplied against alpha so transparent edge never bleeds light pixels
  const { data: lumRaw, info: lumInfo } = await sharp(SRC)
    .ensureAlpha()
    .removeAlpha()
    .grayscale()
    .resize(alphaSize, alphaSize, { fit: "contain", kernel: sharp.kernel.lanczos3 })
    .linear(1.06, -4)
    .raw()
    .toBuffer({ resolveWithObject: true });

  const premulLum = Buffer.alloc(alphaSize * alphaSize);
  for (let i = 0; i < premulLum.length; i++) {
    const a = alphaRaw[i * alphaInfo.channels] / 255;
    premulLum[i] = Math.round(lumRaw[i * lumInfo.channels] * a);
  }

  const lumOutPath = path.join(OUT_DIR, "portrait-luminance.webp");
  await sharp(premulLum, { raw: { width: alphaSize, height: alphaSize, channels: 1 } })
    .toColorspace("b-w")
    .webp({ quality: 86, effort: 5 })
    .toFile(lumOutPath);

  // 3. Dissolve release/weight map (256x256):
  // Face core (~cx=0.50, cy=0.41) holds ~1.0 (white, breaks last); hair top & blazer shoulders taper toward 0.0 (black, break first).
  const wSize = 256;
  const { data: alphaSmall, info: smallInfo } = await sharp(alphaRaw, {
    raw: { width: alphaInfo.width, height: alphaInfo.height, channels: alphaInfo.channels },
  })
    .resize(wSize, wSize, { fit: "fill" })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const weightBuf = Buffer.alloc(wSize * wSize);
  let maxW = 0;
  for (let y = 0; y < wSize; y++) {
    const ny = y / (wSize - 1);
    for (let x = 0; x < wSize; x++) {
      const nx = x / (wSize - 1);
      const dx = (nx - 0.5) / 0.24;
      const dy = (ny - 0.43) / 0.25;
      const dist = Math.sqrt(dx * dx + dy * dy);

      // Flat plateau = 1.0 across eyes/nose/mouth (inner radius 0.35), smooth falloff to 0.0 at 1.05
      const plateau = Math.max(0, Math.min(1, 1.0 - (dist - 0.35) / 0.72));
      const easedCore = plateau * plateau * (3.0 - 2.0 * plateau);

      const a = alphaSmall[(y * wSize + x) * smallInfo.channels] / 255;
      const shouldersDecay = ny > 0.6 ? Math.max(0, 1.0 - (ny - 0.6) / 0.28) : 1.0;

      const val = Math.round(255 * Math.min(1, easedCore * a * shouldersDecay));
      if (val > maxW) maxW = val;
      weightBuf[y * wSize + x] = val;
    }
  }
  console.log("Buffer info:", { alphaCh: alphaInfo.channels, lumCh: lumInfo.channels, smallCh: smallInfo.channels, maxW });

  const weightOutPath = path.join(OUT_DIR, "portrait-weight.webp");
  await sharp(weightBuf, { raw: { width: wSize, height: wSize, channels: 1 } })
    .blur(8)
    .toColorspace("b-w")
    .webp({ lossless: true, effort: 5 })
    .toFile(weightOutPath);

  for (const outPath of [lumOutPath, alphaOutPath, weightOutPath]) {
    console.log("Generated:", path.relative(ROOT, outPath), `${(fs.statSync(outPath).size / 1024).toFixed(1)} KB`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
