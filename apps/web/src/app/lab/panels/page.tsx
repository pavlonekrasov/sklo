import type { Metadata } from "next";
import { PanelBench } from "@/components/PanelBench";

/** What `scripts/verify-panels.mjs` opens. It isn't part of the docs, and nothing links to it. */
export const metadata: Metadata = {
  title: "Panel bench — liquid-glass-web",
  robots: { index: false, follow: false },
};

export default function PanelBenchPage() {
  return <PanelBench />;
}
