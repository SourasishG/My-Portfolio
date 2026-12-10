import Image from "next/image";

const EARTH_BLUR_DATA_URL =
  "data:image/webp;base64,UklGRoYAAABXRUJQVlA4IHoAAABwBACdASoYABIAPu1mqk+ppSOiMBgIATAdiWYAw3AQuGqn4diKUFzq273KwAD+9CU1tvBBJOtDuyTL4vtO85QJZmCsIgBt6bpAtN+CfewUZn/+xKyd9pNXOXrHgwr1ARAPEmc4rmozjaQpPRKXc3/8NcR77xQC/wWAAA==";

/**
 * Static pre-rendered fallback for `LowPolyEarth` displayed automatically when
 * Motion is disabled, `prefers-reduced-motion` is active, WebGL is unavailable,
 * or while scrolling outside Section 07 (`#aspirations`).
 * Exported directly from the live `/lab/earth` WebGL render in AVIF and WebP.
 */
export function LowPolyEarthFallback() {
  return (
    <div
      style={{
        position: "relative",
        width: "100%",
        height: "100%",
        backgroundColor: "#030407",
        overflow: "hidden",
      }}
    >
      <Image
        src="/images/earth/lowpoly-earth-fallback.webp"
        alt="Rotating low-poly 3D planet Earth with flat-shaded continents, turquoise coastal shelves, evergreen forests, and drifting white clouds on a dark starry backdrop"
        fill
        quality={90}
        sizes="(max-width: 1023px) 92vw, 610px"
        decoding="async"
        placeholder="blur"
        blurDataURL={EARTH_BLUR_DATA_URL}
        style={{ objectFit: "cover", pointerEvents: "none" }}
      />
    </div>
  );
}
