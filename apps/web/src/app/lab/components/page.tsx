import type { Metadata } from "next";
import { ComponentBench } from "@/components/ComponentBench";

/** What `scripts/verify-components.mjs` opens. It isn't part of the docs, and nothing links to it. */
export const metadata: Metadata = {
  title: "Component bench — sklo",
  robots: { index: false, follow: false },
};

export default function ComponentBenchPage() {
  return <ComponentBench />;
}
