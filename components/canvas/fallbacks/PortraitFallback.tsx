import Image from "next/image";
import styles from "../PortraitHalftone.module.scss";

const PORTRAIT_BLUR_DATA_URL =
  "data:image/webp;base64,UklGRrAAAABXRUJQVlA4IKQAAABQBQCdASoYABgAPsFWpU2npKOiKAqo8BgJZADKABFB6vI9xNn3bD9c8R4r7u2/yJOh3gAA/vaKZII0rOO6KntQ905jchxC3TZz4nHEDYDll3CcI32QemzgSaFpLO5EFvAo+YjH2GQDbjDz1MI2rvuDDKjz9Cjhcyzy09X5t4ose4b4EoqU3SfSD2Gj+Uq2C60DLhZnWYwk4EladhlHkEMWAQgAAA==";

/**
 * High-res accessible colour studio portrait rendered directly inside `#hero-portrait-stage`.
 * Serves AVIF first (with WebP fallback via Next Image optimization), priority LCP preloading,
 * subtle CSS-only background rim glow + bottom shoulder vignette, faint dot grid behind the
 * cutout silhouette (never overlaid on skin), and subtle fine-pointer parallax/specular layers.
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
        {/* Faint regular dot grid behind the cutout silhouette */}
        <div className={styles.dotScreenOverlay} aria-hidden="true" />
        {/* Subtle matching dark-mode studio rim glow behind hair & shoulders */}
        <div className={styles.studioRimGlow} aria-hidden="true" />

        {/* Full-colour sharp studio portrait layer with fine-pointer parallax */}
        <div className={styles.portraitParallaxLayer}>
          <Image
            src="/images/profile/portrait-colour-1024.webp"
            alt={alt}
            width={1024}
            height={1024}
            quality={90}
            sizes="(max-width: 640px) 78vw, (max-width: 1200px) 264px, (max-width: 1600px) 320px, 360px"
            priority={priority}
            fetchPriority={priority ? "high" : undefined}
            decoding="async"
            placeholder="blur"
            blurDataURL={PORTRAIT_BLUR_DATA_URL}
            className={styles.fallbackImage}
          />
        </div>

        {/* Lower shoulder vignette & gentle pointer-tracking specular sheen */}
        <div className={styles.bottomVignetteAndSpecular} aria-hidden="true" />
      </div>
    </div>
  );
}
