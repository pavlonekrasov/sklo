import type { Metadata } from "next";
import { ChoiceBench } from "@/components/ChoiceBench";

/** What `scripts/verify-choices.mjs` opens. It isn't part of the docs, and nothing links to it. */
export const metadata: Metadata = {
  title: "Choice bench — sklo",
  robots: { index: false, follow: false },
};

export default function ChoiceBenchPage() {
  return <ChoiceBench />;
}
