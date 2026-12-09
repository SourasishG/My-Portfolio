import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PortraitDissolveLabClient } from "./PortraitDissolveLabClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Portrait Dissolve Lab (Dev) — SIGNAL Portfolio",
  description:
    "Dev-only GLSL point-cloud calibration bench for the Hero scroll dissolve shader (no-index, excluded from production).",
  robots: {
    index: false,
    follow: false,
  },
};

export default function PortraitDissolveLabPage() {
  if (process.env.NODE_ENV === "production") {
    notFound();
  }

  return <PortraitDissolveLabClient />;
}
