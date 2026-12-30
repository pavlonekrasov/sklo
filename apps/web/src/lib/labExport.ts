// Builds what the lab's Export dialog copies: the tuned material as TSX or JSX, and a prompt for a coding agent.
// Pure string building with type-only imports, so the package's contract test can run it in Node as is.

import type { GlassMotionPreset, GlassVariant } from "@pavlonekrasov/sklo";

/** What the lab and the component pages have a control for. Everything else keeps its default. */
export interface TunedGlass {
  variant: GlassVariant;
  tintColor: string;
  bodyOpacity: number;
  frost: number;
  refraction: number;
  dispersion: number;
  bezel: number;
  motionPreset: GlassMotionPreset;
  elasticity: number;
}

/** "material": only the tuned glass, for the user's own controls. "scene": some of the lab's controls too. */
export type ExportScope = "material" | "scene";
export type ExportLanguage = "tsx" | "jsx";
export type ExportFormat = ExportLanguage | "prompt";

export const PACKAGE_NAME = "@pavlonekrasov/sklo";
export const SKILL_SOURCE = "pavlonekrasov/sklo";

export function exportFilename(scope: ExportScope, format: ExportFormat): string {
  if (format === "prompt") return "prompt.md";
  return scope === "material" ? `glass.${format === "tsx" ? "ts" : "js"}` : `Example.${format}`;
}

type VariantTuning = Omit<TunedGlass, "variant" | "motionPreset" | "elasticity">;

/** What each variant starts from: GLASS_VARIANTS in presets.ts, as checked by lab-export-contract. */
export const VARIANT_DEFAULTS: Readonly<Record<GlassVariant, Readonly<VariantTuning>>> = {
  regular: { tintColor: "#0e121c", bodyOpacity: 0, frost: 2.5, refraction: 1, dispersion: 0.62, bezel: 16 },
  clear: { tintColor: "#0e121c", bodyOpacity: 0, frost: 0.5, refraction: 1, dispersion: 0.62, bezel: 16 },
  tinted: { tintColor: "#f8faff", bodyOpacity: 0.28, frost: 9.5, refraction: 1, dispersion: 0.46, bezel: 16 },
};

/** The drag stretch each feel starts from (GLASS_MOTION_PRESETS in motion.ts). */
export const ELASTICITY_DEFAULTS: Readonly<Record<GlassMotionPreset, number>> = {
  snappy: 1,
  smooth: 0.6,
  bouncy: 1.35,
};

export const DEFAULT_TUNING: TunedGlass = {
  variant: "regular",
  ...VARIANT_DEFAULTS.regular,
  motionPreset: "snappy",
  elasticity: ELASTICITY_DEFAULTS.snappy,
};

/** Formats a fixed-decimal number without emitting "-0.0" or "-0.00". */
export function fmtFixed(value: number, digits: number): string {
  const s = value.toFixed(digits);
  return Number(s) === 0 ? (0).toFixed(digits) : s;
}

/** Rounds to an integer without emitting "-0". */
export function fmtInt(value: number): number {
  const n = Math.round(value);
  return n === 0 ? 0 : n;
}

/** The variant's default hex tint is left out; any other color or CSS syntax is exported as written. */
function isDefaultTint(tint: string, variant: GlassVariant): boolean {
  const trimmed = tint.trim().toLowerCase();
  if (!trimmed) return true;
  const def = VARIANT_DEFAULTS[variant].tintColor;
  return trimmed === def || trimmed === `${def}ff`;
}

/** `const glass = { … };` with the variant and whatever is off that variant's defaults. */
export function glassDecl(c: TunedGlass, ts: boolean): string {
  const def = VARIANT_DEFAULTS[c.variant];
  const off = (key: "refraction" | "dispersion" | "frost" | "bodyOpacity", digits: number) =>
    fmtFixed(c[key], digits) === fmtFixed(def[key], digits) ? [] : [`${key}: ${fmtFixed(c[key], digits)},`];
  const block = (key: string, lines: readonly string[]) =>
    lines.length ? [`${key}: {\n${lines.map((line) => `    ${line}`).join("\n")}\n  },`] : [];

  const lines = [
    `variant: "${c.variant}",`,
    ...off("refraction", 2),
    ...off("dispersion", 2),
    ...off("frost", 1),
    ...block("motion", [
      ...(c.motionPreset === "snappy" ? [] : [`preset: "${c.motionPreset}",`]),
      ...(fmtFixed(c.elasticity, 2) === fmtFixed(ELASTICITY_DEFAULTS[c.motionPreset], 2)
        ? []
        : [`elasticity: ${fmtFixed(c.elasticity, 2)},`]),
    ]),
    ...block("optics", [
      ...(fmtInt(c.bezel) === def.bezel ? [] : [`bezel: ${fmtInt(c.bezel)},`]),
      // JSON.stringify escapes any quote or backslash, so the string literal always parses.
      ...(isDefaultTint(c.tintColor, c.variant) ? [] : [`tintColor: ${JSON.stringify(c.tintColor.trim())},`]),
      ...off("bodyOpacity", 2),
    ]),
  ];
  return `const glass${ts ? ": GlassMaterialProps" : ""} = {\n${lines.map((line) => `  ${line}`).join("\n")}\n};`;
}

const PHOSPHOR = "// Icons: any library works; these are Phosphor (npm install @phosphor-icons/react).";

function materialCode(c: TunedGlass, ts: boolean): string {
  return `${ts ? `import type { GlassMaterialProps } from "${PACKAGE_NAME}";\n\n` : ""}/**
 * The material tuned in the Liquid Glass Lab. Give it to every glass control:
 *
 * <GlassButton {...glass}>Save</GlassButton>
 */
export ${glassDecl(c, ts)}
`;
}

function sceneCode(c: TunedGlass, ts: boolean): string {
  const css = ts ? ": CSSProperties" : "";
  return `"use client";

import { useState${ts ? ", type CSSProperties" : ""} } from "react";
import {
  GlassButton,
  GlassSlider,
  GlassSwitch,
  GlassTabBar,${ts ? "\n  type GlassMaterialProps,\n  type GlassTabItem," : ""}
} from "${PACKAGE_NAME}";
${PHOSPHOR}
import { CopyIcon, HeartIcon, HouseIcon, MagnifyingGlassIcon, StackIcon } from "@phosphor-icons/react";
import "${PACKAGE_NAME}/styles.css";

/** The material tuned in the Liquid Glass Lab. */
${glassDecl(c, ts)}

const tabs${ts ? ": readonly GlassTabItem[]" : ""} = [
  { id: "home", label: "Home", icon: (active) => <HouseIcon weight={active ? "fill" : "bold"} /> },
  { id: "search", label: "Search", icon: <MagnifyingGlassIcon weight="bold" /> },
  { id: "saved", label: "Saved", icon: (active) => <HeartIcon weight={active ? "fill" : "bold"} /> },
  { id: "library", label: "Library", icon: (active) => <StackIcon weight={active ? "fill" : "bold"} /> },
];

/** At the bottom of the window, above the page and GlassScrollEdge, clear of the home indicator. */
const dockStyle${css} = {
  position: "fixed",
  zIndex: 60,
  left: "50%",
  bottom: "max(24px, env(safe-area-inset-bottom))",
  translate: "-50% 0",
  width: "max-content",
  maxWidth: "calc(100vw - 32px)",
  display: "flex",
  flexDirection: "column",
  alignItems: "center",
  gap: 12,
};

const rowStyle${css} = { display: "flex", alignItems: "center", gap: 12, maxWidth: "100%" };

/** As high as the tab bar beside it. */
const roundStyle${css} = { width: 56, height: 56 };

export function Example() {
  const [tab, setTab] = useState("home");
  const [enabled, setEnabled] = useState(true);
  const [level, setLevel] = useState(0.5);

  return (
    <div style={dockStyle}>
      <div style={rowStyle}>
        <GlassTabBar {...glass} size="icons" items={tabs} value={tab} onChange={setTab} aria-label="Main" />
        <GlassButton {...glass} iconOnly style={roundStyle} leadingIcon={<CopyIcon weight="bold" />} aria-label="Copy" />
      </div>
      <div style={rowStyle}>
        <GlassSwitch {...glass} checked={enabled} onCheckedChange={setEnabled} aria-label="Enabled" />
        <GlassSlider {...glass} value={level} onValueChange={setLevel} aria-label="Level" />
      </div>
    </div>
  );
}
`;
}

export function generateLabCode(
  c: TunedGlass,
  language: ExportLanguage = "tsx",
  scope: ExportScope = "material",
): string {
  return (scope === "material" ? materialCode : sceneCode)(c, language === "tsx");
}

/** A note on the chosen variant, so the agent places it over the right kind of content. */
function variantNote(variant: GlassVariant): string {
  if (variant === "clear") {
    return `This material uses the "clear" variant, which is meant for glass over photos and video. Where that media is bright, add a dark layer of about 35% opacity to the media itself, under the glass, so labels stay legible. If the glass will sit over text-heavy content instead, tell me, because "regular" suits that better.`;
  }
  if (variant === "tinted") {
    return `This material uses the "tinted" variant: more frost, for glass over dense, light typography.`;
  }
  return `This material uses the "regular" variant, which suits glass over mixed scrolling content.`;
}

/** Names the deliberate off-default choices, so the agent keeps them. */
export function tunedNotes(c: TunedGlass): string[] {
  const notes: string[] = [];
  if (Number(fmtFixed(c.refraction, 2)) === 0) {
    notes.push(`Refraction is set to 0 intentionally: frosted glass with rim highlights and no lens bending.`);
  }
  const frost = Number(fmtFixed(c.frost, 1));
  if (frost === 0) {
    notes.push(`Frost is set to 0 intentionally: crisp, unblurred content behind the glass.`);
  } else if (frost >= 28 || (c.variant === "clear" && frost >= 8)) {
    notes.push(`Frost is dialed high (${fmtFixed(c.frost, 1)} px) to calm busy content behind the glass; keep it rather than lowering it.`);
  }
  if (Number(fmtFixed(c.dispersion, 2)) === 0) {
    notes.push(`Dispersion is set to 0 intentionally: lifted lenses refract without rainbow edge fringes.`);
  }
  if (c.motionPreset === "smooth") {
    notes.push(`Motion uses the "smooth" feel (calm settling with no overshoot on pointer release).`);
  } else if (c.motionPreset === "bouncy") {
    notes.push(
      `Motion uses the "bouncy" feel (livelier spring rebound on pointer drag and lens lift; keyboard navigation stays crisp with no bounce).`,
    );
  }
  if (Number(fmtFixed(c.elasticity, 2)) === 0) {
    notes.push(`Elasticity is set to 0 intentionally: glass surfaces stay rigid without gelatinous pull or drag stretch.`);
  } else if (fmtFixed(c.elasticity, 2) !== fmtFixed(ELASTICITY_DEFAULTS[c.motionPreset], 2)) {
    notes.push(`Gelatinous stretch and press-pull elasticity is tuned to ${fmtFixed(c.elasticity, 2)}.`);
  }
  return notes;
}

/** The notes as a section of a prompt, or nothing. */
export const tunedSection = (notes: readonly string[]): string =>
  notes.length ? `\nTuned choices to preserve:\n\n${notes.map((n) => `- ${n}`).join("\n")}\n` : "";

const PLACEMENT: Readonly<Record<ExportScope, string>> = {
  material: `## 4. Where the glass goes

Apply the material to the floating controls this app already has. Don't invent new ones. Replace each control's own background, border, shadow and blur with the glass component that fits it:

- A tab bar becomes \`GlassTabBar\`. Keep the app's own sections, labels and icons, and connect \`value\` and \`onChange\` to the router.
- A floating button becomes \`GlassButton\`. One with nothing but an icon gets \`iconOnly\` and an \`aria-label\`; one that goes somewhere gets \`href\`.
- A dropdown becomes \`GlassMenu\`, and a choice between two to five views \`GlassSegmentedControl\`.
- A switch or a slider becomes \`GlassSwitch\` or \`GlassSlider\`. Their thumbs turn to glass only while pressed or dragged, which is intended.
- Where content scrolls under a bar, add \`GlassScrollEdge\` at that edge so the content fades under it.

If the app has no floating controls yet, stop and ask me which ones to make before you add any.`,
  scene: `## 4. What to build

Rebuild the app's main navigation as this composition, using the app's real sections and actions:

\`\`\`tsx
<div style={dock}>
  <GlassTabBar {...glass} items={sections} value={current} onChange={navigate} aria-label="Main" />
  <GlassButton {...glass} iconOnly style={{ width: 60, height: 60 }} leadingIcon={<Search />} onClick={openSearch} aria-label="Search" />
</div>
\`\`\`

- \`dock\` pins the row to the bottom of the window: \`position: fixed\` with a \`z-index\` above \`GlassScrollEdge\` (45), \`left: 50%\` with \`translate: -50% 0\` and \`width: max-content\`, and \`bottom: max(24px, env(safe-area-inset-bottom))\`.
- \`GlassTabBar\` items come from the app's routes, not placeholder tabs. Keep its labels and icons, and connect \`value\` and \`onChange\` to the router.
- Icons come from the icon library the app already uses (@phosphor-icons/react if it has none). Pass the icon element as is, with no size prop: each slot sizes its \`<svg>\` (17px in a tab, 20px in a round button). To change that, set \`--sklo-icon-size\` on the component.
- Use the round button for the app's search or main action. At 60px it is as high as the tab bar.
- Add \`GlassSwitch\` and \`GlassSlider\` only where the app has a real setting for them, and leave them out otherwise. Their thumbs turn to glass only while pressed or dragged, which is intended.
- Where content scrolls under the bar, add \`GlassScrollEdge\` at that edge.`,
};

export function generateLabPrompt(c: TunedGlass, scope: ExportScope = "material"): string {
  const goal =
    scope === "material"
      ? "Add Liquid Glass to this project's floating controls with the material below."
      : "Rebuild this project's main navigation in Liquid Glass with the material and composition below.";

  return `${goal} Work it into the app as it is: keep its structure, routing, styling system and naming, and change only what the glass needs.

## 1. Read the project first

- Find the framework and the root layout or entry module, and the floating controls the app already has (tab bar, toolbar, nav bar, floating buttons, menus).
- If the \`sklo\` agent skill is available, read it and follow it. If it isn't, suggest I install it with \`npx skills add ${SKILL_SOURCE}\`, and work from this prompt meanwhile.
- If it is unclear which elements should become glass, ask me before you change them.

## 2. Install

- Add \`${PACKAGE_NAME}\` with the project's package manager. It has zero runtime dependencies (React 18+ for the prebuilt components, or \`${PACKAGE_NAME}/engine\` and \`${PACKAGE_NAME}/core\` in any framework; no animation library, no provider, no wrapper and no \`<head>\` script).
- Import \`${PACKAGE_NAME}/styles.css\` once, in the root layout or entry module. Never copy or rewrite its CSS.
- The glass components are client components. In the Next.js App Router, put them in a file that starts with \`"use client"\`.

## 3. The material

Use these values as they are; I tuned them by eye. Put them in a module of their own and give them to every glass component, as in \`<GlassButton {...glass}>\`, so that all of the app's glass is one material.

\`\`\`tsx
import type { GlassMaterialProps } from "${PACKAGE_NAME}";

export ${glassDecl(c, true)}
\`\`\`

How glass finds what is behind it:

- It refracts the page itself: backgrounds, images, video, canvas and text. Nothing has to be wrapped or marked.
- What lies on top of a glass control, such as a toast or a dialog that covers it, gets \`data-sklo-ignore\`, or the glass takes it for part of the page behind.
- Position a control or a wrapper of your own around it. To center one, use \`left: 50%\`, \`translate: -50% 0\` (not \`transform\`) and \`width: max-content\`, or it gets only half the window.

${variantNote(c.variant)}
${tunedSection(tunedNotes(c))}
${PLACEMENT[scope]}

## 5. Rules

- Glass is the control layer. Page backgrounds, articles, cards, list items and table rows stay solid. Never place glass on top of glass.
- Use glass for a few key controls, not for every button on the page.
- Don't add backgrounds, borders, shadows or \`backdrop-filter\` to glass components, and don't imitate the library with \`backdrop-filter: blur()\`. To change the body color, use \`optics.tintColor\` and \`optics.bodyOpacity\`. Leave spring motion to the library: don't wrap glass controls in competing \`transform\` transitions or animate layout properties (\`width\`, \`height\`, \`top\`, \`left\`) around them. Keep surrounding motion to GPU-composited \`transform\` and \`opacity\`.
- Keep controls at least 44×44 px, give icon-only controls an \`aria-label\`, preserve visible keyboard focus rings (\`:focus-visible\`), and keep \`adaptiveContrast\` on (the default) wherever mixed content scrolls behind the glass.
- Don't override the library's styles for reduced motion, reduced transparency, increased contrast or forced colors.

## 6. When you're done

- The project builds and type-checks, and there are no new console errors.
- In the browser, the glass matches this tuned material and refracts the content scrolling beneath it, every control works with a mouse, touch and the keyboard with visible \`:focus-visible\` states, and \`prefers-reduced-motion\` tones motion down without breaking interactions.
- Tell me which elements you turned into glass, which you left solid and why, and any trade-offs or places you couldn't decide.
`;
}
