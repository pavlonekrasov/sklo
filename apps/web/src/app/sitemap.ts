import type { MetadataRoute } from "next";
import { COMPONENT_DOCS } from "@/lib/docsContent";
import { SITE_URL } from "@/lib/github";

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return [
    { url: SITE_URL, lastModified: now, changeFrequency: "weekly", priority: 1 },
    { url: `${SITE_URL}/lab`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    { url: `${SITE_URL}/components`, lastModified: now, changeFrequency: "weekly", priority: 0.9 },
    ...COMPONENT_DOCS.map((c) => ({
      url: `${SITE_URL}/components/${c.slug}`,
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    { url: `${SITE_URL}/ai`, lastModified: now, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/llms.txt`, lastModified: now, changeFrequency: "weekly", priority: 0.7 },
    { url: `${SITE_URL}/llms-full.txt`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    { url: `${SITE_URL}/docs/ai.md`, lastModified: now, changeFrequency: "weekly", priority: 0.6 },
    ...COMPONENT_DOCS.map((c) => ({
      url: `${SITE_URL}/docs/${c.slug}.md`,
      lastModified: now,
      changeFrequency: "weekly" as const,
      priority: 0.6,
    })),
  ];
}
