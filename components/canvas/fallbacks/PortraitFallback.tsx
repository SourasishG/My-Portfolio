import Image from "next/image";
import styles from "../PortraitHalftone.module.scss";

const PORTRAIT_BLUR_DATA_URL =
  "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI0MiIgaGVpZ2h0PSI0MiI+PHJlY3Qgd2lkdGg9IjQyIiBoZWlnaHQ9IjQyIiBmaWxsPSIjMDcwODBiIi8+PGNpcmNsZSBjeD0iMjEiIGN5PSIyMCIgcj0iMTQiIGZpbGw9IiMxZTIzMmYiLz48L3N2Zz4=";

/**
 * High-res accessible static portrait for touch devices, low-tier GPUs,
 * prefers-reduced-motion, and instant SSR Hero LCP before WebGL mounts.
 * Uses `next/image` (AVIF/WebP, responsive sizes, blur placeholder, zero CLS)
 * so preloads stay strictly scoped to `/` instead of leaking onto sub-routes.
 */
export function PortraitFallback({
  alt = "Portrait of Sourasish Ghosh, Full-Stack Developer",
  priority = false,
}: {
  alt?: string;
  priority?: boolean;
}) {
  return (
    <div className={styles.fallbackContainer} aria-label={alt}>
      <div className={styles.imageWrap}>
        <Image
          src="/images/profile/portrait-bw-420.webp"
          alt={alt}
          width={420}
          height={420}
          sizes="(max-width: 640px) 78vw, (max-width: 1200px) 264px, (max-width: 1600px) 320px, 360px"
          priority={priority}
          fetchPriority={priority ? "high" : undefined}
          decoding="async"
          placeholder="blur"
          blurDataURL={PORTRAIT_BLUR_DATA_URL}
          className={styles.fallbackImage}
        />
        <div className={styles.dotScreenOverlay} aria-hidden="true" />
      </div>
    </div>
  );
}
