import { existsSync } from "node:fs";
import { join } from "node:path";
import type { NextConfig } from "next";

// The landing page is not in the public repo, so without it "/" opens the Lab.
const hasLandingPage = existsSync(join(process.cwd(), "src/app/(docs)/page.tsx"));

const COMPONENTS = "button|menu|segmented-control|slider|switch|tab-bar|scroll-edge";

const nextConfig: NextConfig = {
  transpilePackages: ["@pavlonekrasov/liquid-glass-web"],
  // A running server would write its revalidated pages over those of a build made since it started.
  experimental: { isrFlushToDisk: false },
  async redirects() {
    if (!hasLandingPage) return [{ source: "/", destination: "/lab", permanent: false }];
    // Pages that moved: components lost their "glass-", and the guides are part of their pages.
    return [
      { source: `/components/glass-:slug(${COMPONENTS})`, destination: "/components/:slug", permanent: true },
      { source: "/components/glass-orb", destination: "/components/button", permanent: true },
      { source: "/components/glass-:gone(stage|container|surface)", destination: "/components", permanent: true },
      { source: "/toolkit/motion", destination: "/components#shared-props", permanent: true },
      { source: "/reference/props", destination: "/components#shared-props", permanent: true },
      { source: "/reference/accessibility", destination: "/components#accessibility", permanent: true },
      { source: "/:section(toolkit|reference)/:page*", destination: "/components", permanent: true },
    ];
  },
};

export default nextConfig;
