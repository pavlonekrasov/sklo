import type { Metadata } from "next";
import localFont from "next/font/local";
import { GeistMono } from "geist/font/mono";
import { GeistSerifRegular } from "geist/font/serif/regular";
import "@pavlonekrasov/liquid-glass-web/styles.css";
import { GITHUB_URL, NPM_URL, PACKAGE_VERSION, SITE_URL } from "@/lib/github";
import { THEME_INIT_SCRIPT } from "@/lib/themeScript";
import "./fonts/fallbacks.css";
import "./globals.css";

/* Self-hosted Geist Sans (400/500), plus Geist Serif and Geist Mono from Vercel's geist package. */
const geist = localFont({
  src: [
    { path: "./fonts/Geist.woff2", weight: "400", style: "normal" },
    { path: "./fonts/Geist.woff2", weight: "500", style: "normal" },
  ],
  variable: "--font-geist",
  display: "swap",
  adjustFontFallback: false,
  fallback: ["Geist Ext", "Geist Fallback"],
});

const geistExt = localFont({
  src: [
    { path: "./fonts/Geist-Ext.woff2", weight: "400", style: "normal" },
    { path: "./fonts/Geist-Ext.woff2", weight: "500", style: "normal" },
  ],
  declarations: [
    { prop: "font-family", value: "Geist Ext" },
    {
      prop: "unicode-range",
      value:
        "U+100-130, U+132-151, U+154-2B9, U+2C7-2C8, U+2DD-303, U+309-323, U+400-1EF9, U+20AA, U+20B1-2116, U+A78B-A78C",
    },
  ],
  variable: "--font-geist-ext",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
});

const fontVariables = [GeistSerifRegular, geist, geistExt, GeistMono]
  .map((f) => f.variable)
  .join(" ");

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "liquid-glass-web — Liquid Glass material engine for the web",
    template: "%s — liquid-glass-web",
  },
  description:
    "Apple's Liquid Glass material engine for the web. React controls that refract and light what sits behind them in every major browser, and a Material Lab to tune them in.",
  keywords: [
    "liquid glass",
    "liquid-glass-web",
    "Apple Liquid Glass",
    "React glass components",
    "WebGL2 refraction",
    "Material Lab",
    "iOS 26 glass UI",
    "design engineering",
  ],
  authors: [{ name: "Pavlo Nekrasov", url: "https://www.pavlonekrasov.com" }],
  creator: "Pavlo Nekrasov",
  alternates: {
    canonical: "/",
    types: {
      "text/markdown": "/llms.txt",
    },
  },
  openGraph: {
    type: "website",
    url: SITE_URL,
    siteName: "liquid-glass-web",
    title: "liquid-glass-web — Liquid Glass material engine for the web",
    description:
      "React controls that refract and light whatever is behind them, like real glass, in every major browser, and a live Material Lab.",
  },
  twitter: {
    card: "summary_large_image",
    title: "liquid-glass-web — Liquid Glass material engine for the web",
    description:
      "Apple's Liquid Glass material engine for the web. Real refraction, native spring motion, adaptive contrast, and a live Material Lab.",
  },
};

const SOFTWARE_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "SoftwareSourceCode",
  name: "liquid-glass-web",
  version: PACKAGE_VERSION,
  description:
    "Apple's Liquid Glass material engine for the web: React controls that refract and light whatever is behind them across Chrome, Safari, iOS, and Firefox.",
  url: SITE_URL,
  codeRepository: GITHUB_URL,
  sameAs: [GITHUB_URL, NPM_URL],
  license: "https://opensource.org/licenses/MIT",
  programmingLanguage: ["TypeScript", "React", "GLSL"],
  author: {
    "@type": "Person",
    name: "Pavlo Nekrasov",
    url: "https://www.pavlonekrasov.com",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={fontVariables} suppressHydrationWarning>
      <head>
        <link rel="alternate" type="text/markdown" href="/llms.txt" title="LLM Documentation" />
        <script
          dangerouslySetInnerHTML={{
            __html: THEME_INIT_SCRIPT,
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(SOFTWARE_JSON_LD) }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
