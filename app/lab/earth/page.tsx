import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { EarthLabClient } from "./EarthLabClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Low-Poly Earth Lab (Dev) — SIGNAL Portfolio",
  description:
    "Dev-only 3D low-poly Earth biome, lighting, tree, and cloud calibration lab (no-index, excluded from production).",
  robots: {
    index: false,
    follow: false,
  },
};

export default function EarthLabPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  return <EarthLabClient />;
}
