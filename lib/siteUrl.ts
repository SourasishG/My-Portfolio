/**
 * Resolves the canonical public origin for metadata, sitemaps, and robots rules.
 * Prefers explicit configuration, then Vercel's stable production host before preview URLs.
 */
export function resolveSiteUrl(): string {
  const configured =
    process.env.NEXT_PUBLIC_SITE_URL ??
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : process.env.VERCEL_URL
        ? `https://${process.env.VERCEL_URL}`
        : "http://localhost:3000");

  return configured.replace(/\/$/, "");
}
