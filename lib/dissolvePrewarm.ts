"use client";

import * as THREE from "three";

export interface DissolveTexturePack {
  colorTexture: THREE.Texture;
  luminanceTexture: THREE.Texture;
  alphaTexture: THREE.Texture;
  weightTexture: THREE.Texture;
}

const TEXTURE_SPECS = [
  { key: "color", url: "/images/profile/portrait-colour-diffuse.webp", mipmaps: true },
  { key: "luminance", url: "/images/profile/portrait-luminance.webp", mipmaps: true },
  { key: "alpha", url: "/images/profile/portrait-alpha.webp", mipmaps: false },
  { key: "weight", url: "/images/profile/portrait-weight.webp", mipmaps: false },
] as const;

let cachedPromise: Promise<DissolveTexturePack> | null = null;
let cachedPack: DissolveTexturePack | null = null;
let chunkPrewarmStarted = false;

async function decodeImageTexture(
  url: string,
  useMipmaps: boolean
): Promise<THREE.Texture> {
  if (typeof window !== "undefined" && "createImageBitmap" in window) {
    try {
      const res = await fetch(url, { priority: "low" } as RequestInit);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      // Off-main-thread image decode pre-flipped on Y to match standard Three.js UV coordinates
      const bitmap = await createImageBitmap(blob, { imageOrientation: "flipY" });
      const tex = new THREE.Texture(bitmap as unknown as HTMLImageElement);
      tex.flipY = false;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.magFilter = THREE.LinearFilter;
      tex.minFilter = useMipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
      tex.generateMipmaps = useMipmaps;
      tex.needsUpdate = true;
      return tex;
    } catch {
      // Fall back cleanly to HTMLImageElement decode
    }
  }

  return new Promise<THREE.Texture>((resolve, reject) => {
    const loader = new THREE.TextureLoader();
    loader.load(
      url,
      (tex) => {
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.magFilter = THREE.LinearFilter;
        tex.minFilter = useMipmaps ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
        tex.generateMipmaps = useMipmaps;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      (err) => reject(err)
    );
  });
}

/**
 * Starts eagerly downloading dynamic 3D chunks and decoding all 4 portrait dissolve maps
 * off the main thread (`createImageBitmap`) so GPU warmup completes behind the loader.
 */
export function prewarmDissolveResources(): Promise<DissolveTexturePack> {
  if (!chunkPrewarmStarted && typeof window !== "undefined") {
    chunkPrewarmStarted = true;
    void import("@/components/canvas/SceneRoot");
    void import("@/components/canvas/PortraitDissolve");
  }

  if (cachedPack) {
    return Promise.resolve(cachedPack);
  }
  if (!cachedPromise) {
    cachedPromise = Promise.all(
      TEXTURE_SPECS.map((spec) => decodeImageTexture(spec.url, spec.mipmaps))
    )
      .then(([colorTexture, luminanceTexture, alphaTexture, weightTexture]) => {
        cachedPack = {
          colorTexture,
          luminanceTexture,
          alphaTexture,
          weightTexture,
        };
        return cachedPack;
      })
      .catch((err) => {
        cachedPromise = null;
        throw err;
      });
  }
  return cachedPromise;
}

export function getCachedDissolveTextures(): DissolveTexturePack | null {
  return cachedPack;
}

export function resetCachedDissolveTextures(): void {
  if (cachedPack) {
    cachedPack.colorTexture.dispose();
    cachedPack.luminanceTexture.dispose();
    cachedPack.alphaTexture.dispose();
    cachedPack.weightTexture.dispose();
    cachedPack = null;
  }
  cachedPromise = null;
}
