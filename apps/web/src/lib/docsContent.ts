import { BAR_DOCS } from "./barDocs";
import { CHOICE_DOCS } from "./choiceDocs";
import { GITHUB_URL, NPM_URL, PACKAGE_VERSION, SITE_URL } from "./github";
import { PANEL_DOCS } from "./panelDocs";

export type PackageManagerId = "npm" | "pnpm" | "yarn" | "bun";

export const INSTALL_COMMANDS: Record<PackageManagerId, string> = {
  npm: "npm install @pavlonekrasov/sklo",
  pnpm: "pnpm add @pavlonekrasov/sklo",
  yarn: "yarn add @pavlonekrasov/sklo",
  bun: "bun add @pavlonekrasov/sklo",
};

export const AGENT_SKILL_CMD = "npx skills add pavlonekrasov/sklo";

export const LAYOUT_SNIPPET = `import "@pavlonekrasov/sklo/styles.css";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}`;

export const CORE_SNIPPET = `import {
  AnalyticalSpring,
  AnalyticalSpringSpec,
  resolveGlassConfig,
} from "@pavlonekrasov/sklo/core";

// Nothing in here touches the DOM, so it runs in Node, workers and Server Components.
const material = resolveGlassConfig({ variant: "clear", refraction: 0.8 });

// The springs of the controls, solved exactly: the same motion at 60 Hz and at 120.
const x = new AnalyticalSpring();
x.target(100, new AnalyticalSpringSpec(0.8, 0.4));
x.advance(1 / 60);

console.log(material.blur, x.value);`;

export function buildQuickStartSnippet(variant: string): { code: string; highlightLines: number[] } {
  const tuned = variant !== "regular";
  const lines = [
    `import { useState } from "react";`,
    `import { GlassButton, GlassTabBar } from "@pavlonekrasov/sklo";`,
    `import "@pavlonekrasov/sklo/styles.css";`,
    ``,
    `const tabs = [`,
    `  { id: "home", label: "Home" },`,
    `  { id: "saved", label: "Saved" },`,
    `  { id: "library", label: "Library" },`,
    `];`,
    ``,
    `export function Navigation() {`,
    `  const [tab, setTab] = useState("home");`,
    `  return (`,
    `    <nav className="dock">`,
    ...(tuned
      ? [
          `      <GlassTabBar variant="${variant}" items={tabs} value={tab} onChange={setTab} />`,
          `      <GlassButton variant="${variant}">Search</GlassButton>`,
        ]
      : [
          `      <GlassTabBar items={tabs} value={tab} onChange={setTab} />`,
          `      <GlassButton>Search</GlassButton>`,
        ]),
    `    </nav>`,
    `  );`,
    `}`,
  ];
  return { code: lines.join("\n"), highlightLines: tuned ? [15, 16] : [] };
}

export interface PropRow {
  readonly prop: string;
  readonly values: string;
  readonly defaultValue: string;
  readonly description: string;
}

/** What both sidebars and the directory sort the components into, and in which order. */
export const COMPONENT_GROUPS = [
  { name: "Actions", slugs: ["button", "menu", "context-menu", "toolbar"] },
  { name: "Panels", slugs: ["popover", "action-sheet", "alert", "sheet"] },
  { name: "Navigation", slugs: ["sidebar", "tab-bar", "page-control", "search-field", "scroll-edge"] },
  { name: "Choices", slugs: ["segmented-control", "select", "slider", "stepper", "switch"] },
] as const;

export interface ComponentDocSpec {
  readonly slug: string;
  /** What the page calls it. */
  readonly name: string;
  /** What the library exports. */
  readonly component: string;
  readonly lead: string;
  readonly summary: string;
  readonly inheritsMaterialProps: boolean;
  readonly props: readonly PropRow[];
  readonly notes: readonly string[];
  /** Minimal copy-ready TSX usage snippet for Markdown docs. */
  readonly example: string;
}

const CONTROL_DOCS: readonly ComponentDocSpec[] = [
  {
    slug: "button",
    name: "Button",
    component: "GlassButton",
    lead: "A pill or round button that lights up under your finger, swells, and gives when you pull it.",
    summary:
      "Action button that lights up under a finger, swells and stretches, and becomes a link with an href",
    inheritsMaterialProps: true,
    props: [
      {
        prop: "size",
        values: '"sm" | "md" | "lg"',
        defaultValue: '"md"',
        description: "Height and padding: sm and md are 44 px high, lg is 52 px",
      },
      {
        prop: "leadingIcon, trailingIcon",
        values: "ReactNode | GlassIconDescriptor",
        defaultValue: "—",
        description: "Icon before or after the label. The button sizes any SVG you pass.",
      },
      {
        prop: "iconOnly",
        values: "boolean",
        defaultValue: "false",
        description: "A round button with nothing but the icon. TypeScript asks you for its aria-label.",
      },
      {
        prop: "href",
        values: "string",
        defaultValue: "—",
        description: "Renders a link instead of a button. Takes target and rel too.",
      },
      {
        prop: "prominent",
        values: "boolean",
        defaultValue: "false",
        description: "In the accent color, for the one action that matters most in a view",
      },
      {
        prop: "disabled",
        values: "boolean",
        defaultValue: "false",
        description: "The HTML disabled state. The glass stops answering to touch.",
      },
    ],
    notes: [
      "Accepts all standard HTML button attributes, including type, onClick, and aria-pressed.",
      "Set --sklo-accent on the page to change the color of prominent buttons. Their labels are white, so pick one that is dark enough.",
    ],
    example: `"use client";

import { GlassButton } from "@pavlonekrasov/sklo";
import "@pavlonekrasov/sklo/styles.css";

export function ActionButton() {
  return <GlassButton onClick={() => console.log("Clicked")}>Save changes</GlassButton>;
}`,
  },
  {
    slug: "menu",
    name: "Menu",
    component: "GlassMenu",
    lead: "A menu that pours out of its button as one piece of glass, and back into it when it closes.",
    summary:
      "Dropdown menu whose panel morphs out of its glass trigger, with full keyboard navigation",
    inheritsMaterialProps: true,
    props: [
      {
        prop: "open",
        values: "boolean",
        defaultValue: "uncontrolled",
        description: "Controlled open state. Leave it out and use defaultOpen to let the menu manage itself.",
      },
      {
        prop: "onOpenChange",
        values: "(open: boolean) => void",
        defaultValue: "—",
        description: "Called when the menu opens or closes",
      },
      {
        prop: "onClosed",
        values: "() => void",
        defaultValue: "—",
        description: "Called after the closing morph finishes; run route changes here so closing stays smooth",
      },
      {
        prop: "align",
        values: '"auto" | "start" | "center" | "end"',
        defaultValue: '"auto"',
        description: "Which edge of the trigger the panel lines up with",
      },
      {
        prop: "glassTrigger",
        values: "boolean",
        defaultValue: "true",
        description: "Draws the trigger as glass that melts into the panel",
      },
      {
        prop: "cornerRadius",
        values: "number (px)",
        defaultValue: "28",
        description: "Corner radius of the open panel",
      },
      {
        prop: "jelly",
        values: "0 .. 1",
        defaultValue: "1",
        description: "How much the panel stretches while it is dragged",
      },
      {
        prop: "morphBlur",
        values: "0 .. 1",
        defaultValue: "1",
        description: "How much the trigger and panel content blur into each other as the menu opens",
      },
    ],
    notes: [
      "Compose it from GlassMenu.Trigger, GlassMenu.Content, GlassMenu.Item, GlassMenu.Label, and GlassMenu.Separator.",
      "GlassMenu.Trigger takes the size, icon, and iconOnly of a button.",
      "GlassMenu.Item takes icon, shortcut, destructive, keepOpen, and onSelect.",
    ],
    example: `"use client";

import { GlassMenu } from "@pavlonekrasov/sklo";
import "@pavlonekrasov/sklo/styles.css";

export function MoreMenu() {
  return (
    <GlassMenu>
      <GlassMenu.Trigger>Options</GlassMenu.Trigger>
      <GlassMenu.Content>
        <GlassMenu.Item onSelect={() => console.log("Rename")}>Rename</GlassMenu.Item>
        <GlassMenu.Item onSelect={() => console.log("Duplicate")}>Duplicate</GlassMenu.Item>
        <GlassMenu.Separator />
        <GlassMenu.Item destructive onSelect={() => console.log("Delete")}>Delete</GlassMenu.Item>
      </GlassMenu.Content>
    </GlassMenu>
  );
}`,
  },
  {
    slug: "segmented-control",
    name: "Segmented control",
    component: "GlassSegmentedControl",
    lead: "Picks one of a few options. The pill lifts into a glass droplet when you touch it, and you can drag it to any other one.",
    summary:
      "Compact radio group for two to five options, with a draggable lens and arrow-key navigation",
    inheritsMaterialProps: true,
    props: [
      {
        prop: "items",
        values: "readonly GlassSegmentItem[]",
        defaultValue: "required",
        description: "Segments with id, label, optional icon, and ariaLabel",
      },
      {
        prop: "value",
        values: "string",
        defaultValue: "required",
        description: "Currently selected segment id",
      },
      {
        prop: "onChange",
        values: "(value: string) => void",
        defaultValue: "required",
        description: "Called when a segment is tapped, dragged onto, or reached with arrow keys",
      },
      {
        prop: "size",
        values: '"sm" | "md"',
        defaultValue: '"md"',
        description: "Height: md is 46 px, sm is 40 px",
      },
      {
        prop: "aria-label",
        values: "string",
        defaultValue: '"Segmented control"',
        description: "Accessible name of the radio group",
      },
    ],
    notes: [
      "Use a tab bar to move between sections of an app, and a segmented control to switch the view inside one.",
    ],
    example: `"use client";

import { useState } from "react";
import { GlassSegmentedControl, type GlassSegmentItem } from "@pavlonekrasov/sklo";
import "@pavlonekrasov/sklo/styles.css";

const ranges: readonly GlassSegmentItem[] = [
  { id: "day", label: "Day" },
  { id: "week", label: "Week" },
  { id: "month", label: "Month" },
];

export function RangePicker() {
  const [range, setRange] = useState("week");
  return <GlassSegmentedControl items={ranges} value={range} onChange={setRange} aria-label="Range" />;
}`,
  },
  {
    slug: "slider",
    name: "Slider",
    component: "GlassSlider",
    lead: "A slider whose thumb is solid at rest and turns to glass while you drag it.",
    summary:
      "Accessible role='slider' input with velocity stretch, step snapping, and full keyboard support",
    inheritsMaterialProps: true,
    props: [
      {
        prop: "value",
        values: "number",
        defaultValue: "required",
        description: "Current slider value within [min, max]",
      },
      {
        prop: "onValueChange",
        values: "(next: number) => void",
        defaultValue: "required",
        description: "Called continuously while scrubbing or adjusting via keyboard",
      },
      {
        prop: "min",
        values: "number",
        defaultValue: "0",
        description: "Minimum numeric bound",
      },
      {
        prop: "max",
        values: "number",
        defaultValue: "1",
        description: "Maximum numeric bound",
      },
      {
        prop: "step",
        values: "number",
        defaultValue: "0.01",
        description: "Increment size for snapping and arrow-key adjustments",
      },
      {
        prop: "ticks",
        values: "boolean | readonly number[]",
        defaultValue: "false",
        description: "Marks under the track: one for every step, or at the values you list",
      },
      {
        prop: "minIcon, maxIcon",
        values: "ReactNode | GlassIconDescriptor",
        defaultValue: "—",
        description: "Optional glyphs before and after the track; add onMinIconClick or onMaxIconClick to make them 44 px buttons",
      },
      {
        prop: "disabled",
        values: "boolean",
        defaultValue: "false",
        description: "Disables scrubbing and keyboard changes",
      },
    ],
    notes: [
      "Supports ArrowLeft, ArrowRight, ArrowUp, ArrowDown, Home, End, PageUp, and PageDown.",
      "Marks for every step show up to fifty steps. For finer ones, list the values to mark.",
    ],
    example: `"use client";

import { useState } from "react";
import { GlassSlider } from "@pavlonekrasov/sklo";
import "@pavlonekrasov/sklo/styles.css";

export function LevelSlider() {
  const [level, setLevel] = useState(0.64);
  return <GlassSlider value={level} onValueChange={setLevel} aria-label="Level" />;
}`,
  },
  {
    slug: "switch",
    name: "Switch",
    component: "GlassSwitch",
    lead: "A switch whose thumb is solid at rest and turns to glass while you press or drag it.",
    summary:
      "Accessible role='switch' toggle with drag-to-toggle physics and a lifting optical lens",
    inheritsMaterialProps: true,
    props: [
      {
        prop: "checked",
        values: "boolean",
        defaultValue: "uncontrolled",
        description: "Controlled on/off state. Omit and pass defaultChecked for uncontrolled state.",
      },
      {
        prop: "onCheckedChange",
        values: "(next: boolean) => void",
        defaultValue: "—",
        description: "Called when toggled by click, drag release, Space, or Enter",
      },
      {
        prop: "name, value",
        values: "string",
        defaultValue: 'value: "on"',
        description: "Emits a hidden form input when checked and restores defaultChecked on form.reset()",
      },
      {
        prop: "onIcon, offIcon",
        values: "ReactNode | GlassIconDescriptor",
        defaultValue: "—",
        description: "Optional 12 px glyphs inside the on and off ends of the track",
      },
      {
        prop: "disabled",
        values: "boolean",
        defaultValue: "false",
        description: "Prevents interaction and dims the control",
      },
      {
        prop: "aria-label",
        values: "string",
        defaultValue: "recommended",
        description: "Accessible label when no visible label is associated",
      },
    ],
    notes: [
      "Tap to flip instantly, or press and drag the thumb across the track to watch the droplet lift and refract the track beneath it.",
    ],
    example: `"use client";

import { useState } from "react";
import { GlassSwitch } from "@pavlonekrasov/sklo";
import "@pavlonekrasov/sklo/styles.css";

export function FeatureSwitch() {
  const [enabled, setEnabled] = useState(true);
  return <GlassSwitch checked={enabled} onCheckedChange={setEnabled} aria-label="Enable feature" />;
}`,
  },
  {
    slug: "tab-bar",
    name: "Tab bar",
    component: "GlassTabBar",
    lead: "A floating tab bar. Its pill lifts into a glass droplet that you can drag or flick to another tab.",
    summary:
      "Floating navigation bar whose pill lifts into a glass droplet you can drag or flick to another tab",
    inheritsMaterialProps: true,
    props: [
      {
        prop: "items",
        values: "readonly GlassTabItem[]",
        defaultValue: "required",
        description: "Tab definitions with id, label, optional icon (or active render function), activeIcon, and ariaLabel",
      },
      {
        prop: "value",
        values: "string",
        defaultValue: "required",
        description: "Currently selected tab id",
      },
      {
        prop: "onChange",
        values: "(value: string) => void",
        defaultValue: "required",
        description: "Called when a tab is tapped, dragged onto, or selected with arrow keys",
      },
      {
        prop: "size",
        values: '"compact" | "icons" | "text"',
        defaultValue: '"compact"',
        description: "Switches between icon-plus-label tabs, icon-only tabs, or text-only tabs",
      },
      {
        prop: "activePill",
        values: '"refracting-loupe" | "tint" | "solid"',
        defaultValue: '"refracting-loupe"',
        description: "What the indicator does when pressed: lift into a glass droplet, or slide as a tinted or solid pill",
      },
      {
        prop: "parkedLoupe",
        values: "boolean",
        defaultValue: "false",
        description: "Holds the lifted lens open between tabs for inspecting edge optics",
      },
      {
        prop: "minimizeOnScroll",
        values: "boolean",
        defaultValue: "false",
        description: "Folds the bar down to the current tab while people scroll down, and unfolds it when they scroll up or tap it",
      },
      {
        prop: "accessory",
        values: "ReactNode",
        defaultValue: "—",
        description: "What goes with every tab, such as the song that is playing. It lies above the bar, and beside it while the bar is folded.",
      },
    ],
    notes: [
      "Supports ArrowLeft, ArrowRight, Home, and End keyboard navigation out of the box.",
      "Press and drag across tabs to feel the lifting lens stretch and snap with momentum.",
      "With minimizeOnScroll or accessory, className and style go on the element around both pieces of glass.",
      "Whoever comes to a folded bar with the keyboard gets all of it.",
    ],
    example: `"use client";

import { useState } from "react";
import { GlassTabBar, type GlassTabItem } from "@pavlonekrasov/sklo";
import { Heart, House, Layers, Search } from "lucide-react";
import "@pavlonekrasov/sklo/styles.css";

const tabs: readonly GlassTabItem[] = [
  { id: "home", label: "Home", icon: <House /> },
  { id: "search", label: "Search", icon: <Search /> },
  { id: "saved", label: "Saved", icon: <Heart /> },
  { id: "library", label: "Library", icon: <Layers /> },
];

export function MainTabs() {
  const [tab, setTab] = useState("home");
  return <GlassTabBar items={tabs} value={tab} onChange={setTab} aria-label="Main" />;
}`,
  },
  {
    slug: "scroll-edge",
    name: "Scroll edge",
    component: "GlassScrollEdge",
    lead: "Blurs and fades the page where it scrolls under a floating bar.",
    summary:
      "Edge fade that strengthens while content scrolls past and disappears at the scroll boundary",
    inheritsMaterialProps: false,
    props: [
      {
        prop: "position",
        values: '"bottom" | "top"',
        defaultValue: '"bottom"',
        description: "Which edge of the window or scroller it sits along",
      },
      {
        prop: "height",
        values: "number (px)",
        defaultValue: "112",
        description: "Height of the progressive blur and tonal fade band",
      },
      {
        prop: "tintColor",
        values: "string",
        defaultValue: '"var(--bg, #faf8f4)"',
        description: "Page background color blended into the edge",
      },
      {
        prop: "alwaysVisible",
        values: "boolean",
        defaultValue: "false",
        description: "Keeps the veil visible even when scrolled all the way to the boundary",
      },
      {
        prop: "fadeDistance",
        values: "number (px)",
        defaultValue: "72",
        description: "Scroll distance over which the veil fades out as you reach the edge",
      },
    ],
    notes: [
      "In a scroller of its own, give it position: absolute and put it next to the scroller. It follows the nearest one.",
      "Turns itself off under prefers-reduced-transparency and forced-colors.",
    ],
    example: `"use client";

import { GlassScrollEdge } from "@pavlonekrasov/sklo";
import "@pavlonekrasov/sklo/styles.css";

export function PageScrollEdge() {
  return <GlassScrollEdge position="bottom" tintColor="var(--bg, #faf8f4)" />;
}`,
  },
];

/** Every component, in the order of the groups. */
export const COMPONENT_DOCS: readonly ComponentDocSpec[] = COMPONENT_GROUPS.flatMap(({ slugs }) =>
  slugs.map((slug) => {
    const spec = [...CONTROL_DOCS, ...BAR_DOCS, ...PANEL_DOCS, ...CHOICE_DOCS].find((each) => each.slug === slug);
    if (!spec) throw new Error(`No docs for ${slug}`);
    return spec;
  }),
);

export function getComponentDoc(slug: string): ComponentDocSpec | undefined {
  return COMPONENT_DOCS.find((c) => c.slug === slug);
}

export const MATERIAL_PROPS: readonly PropRow[] = [
  {
    prop: "variant",
    values: '"regular" | "clear" | "tinted"',
    defaultValue: '"regular"',
    description:
      "Balances see-through refraction and frost. Use clear over rich photos or video; tinted over bright text.",
  },
  {
    prop: "shapeProfile",
    values: '"circle" | "c2squircle" | "squircle"',
    defaultValue: '"circle"',
    description:
      "Controls the bezel shoulder curvature. Circle stays distortion-free at every edge; c2squircle gives a tighter shoulder.",
  },
  {
    prop: "refraction",
    values: "0 .. 1.3",
    defaultValue: "1.0",
    description:
      "How strongly the glass edge bends the backdrop behind it. Lower toward 0.5 for quieter secondary surfaces.",
  },
  {
    prop: "dispersion",
    values: "0 .. 1.0",
    defaultValue: "0.62",
    description:
      "Rainbow prism spread on lifted lenses and droplets. Resting bars stay dispersion-free.",
  },
  {
    prop: "frost",
    values: "0 .. 40 (px)",
    defaultValue: "2.5",
    description:
      "Blur behind the glass. Regular and clear glass have little, so the page shows through; tinted has 9.5. Raise it to quiet a busy background.",
  },
  {
    prop: "interactive",
    values: "boolean",
    defaultValue: "true",
    description:
      "Enables pointer illumination, press compression, and elastic yield on touch or mouse input",
  },
  {
    prop: "adaptiveContrast",
    values: "boolean",
    defaultValue: "true",
    description:
      "Monitors the brightness behind glass and flips text polarity with a scrim to hold 4.5:1 WCAG AA",
  },
  {
    prop: "motion",
    values: '{ preset?, response?, bounce?, elasticity? }',
    defaultValue: '"snappy"',
    description:
      'Tunes spring feel ("snappy" | "smooth" | "bouncy") and drag elasticity of a control.',
  },
  {
    prop: "optics",
    values: "{ bezel?, tintColor?, bodyOpacity?, … }",
    defaultValue: "from variant",
    description:
      "Fine control over the lens shape, tint, rim light, and shadow. Every key is typed and documented in your editor.",
  },
  {
    prop: "engine",
    values: '"auto" | "webgl2" | "frost"',
    defaultValue: '"auto"',
    description:
      "Runs the shared single-context WebGL2 renderer across every modern browser, falling back to Frost for accessibility preferences.",
  },
];

const VARIANT_GUIDE = [
  {
    id: "regular" as const,
    name: "Regular",
    look: "Light frost with clear bent edges",
    bestFor: "Navigation bars, floating toolbars, and mixed scrolling pages",
  },
  {
    id: "clear" as const,
    name: "Clear",
    look: "Minimal frost, maximum see-through refraction",
    bestFor: "Rich photos, video, or dark scenes. Dim bright media beneath it so labels stay legible.",
  },
  {
    id: "tinted" as const,
    name: "Tinted",
    look: "Heavier frost and stronger body fill",
    bestFor: "Dense daylight typography or high-contrast reading pages",
  },
];

const ACCESSIBILITY_PILLARS = [
  {
    title: "Keyboard & semantics",
    body: "Controls are real HTML buttons, tabs, switches, and range inputs with roving focus and arrow-key navigation. Buttons, tabs, switches and sliders are at least 44 px high to touch.",
  },
  {
    title: "Automatic contrast",
    body: "Glass samples what scrolls beneath it and switches between light and dark foreground colors to hold 4.5:1 WCAG AA legibility.",
  },
  {
    title: "System preferences",
    body: "Reduced motion swaps spring bounce for short fades. Reduced transparency, increased contrast, and forced colors switch to solid surfaces.",
  },
];

export const AI_ENDPOINTS = [
  { path: "/llms.txt", description: "Compact index of rules, install commands, and links to every Markdown doc." },
  { path: "/llms-full.txt", description: "Complete reference in one file: setup, every component, every prop, and examples." },
  { path: "/docs/ai.md", description: "This agent guide as Markdown." },
  {
    path: "/docs/<component>.md",
    description: `Single component docs as Markdown (${COMPONENT_DOCS.map(({ slug }) => slug).join(", ")}).`,
  },
] as const;

export const AI_STARTER_PROMPT = `Add a floating Liquid Glass tab bar and action button for this app's main navigation.
Read ${SITE_URL}/llms.txt first, install @pavlonekrasov/sklo, import @pavlonekrasov/sklo/styles.css once at the root, use the app's own routes and icons, and do not fake glass with backdrop-filter.`;

function renderPropsMarkdown(rows: readonly PropRow[]): string[] {
  return [
    `| Prop | Values | Default | Description |`,
    `| --- | --- | --- | --- |`,
    ...rows.map(
      (p) => `| \`${p.prop}\` | \`${p.values}\` | \`${p.defaultValue}\` | ${p.description} |`,
    ),
  ];
}

export function buildComponentMarkdown(spec: ComponentDocSpec): string {
  return [
    `# ${spec.component}`,
    ``,
    `> ${spec.lead}`,
    ``,
    `## Example`,
    ``,
    "```tsx",
    spec.example,
    "```",
    ``,
    `## Props`,
    ``,
    ...renderPropsMarkdown(spec.props),
    ...(spec.inheritsMaterialProps
      ? [
          ``,
          `Also accepts all shared \`GlassMaterialProps\` (\`variant\`, \`shapeProfile\`, \`refraction\`, \`dispersion\`, \`frost\`, \`interactive\`, \`adaptiveContrast\`, \`motion\`, \`optics\`, \`engine\`). See ${SITE_URL}/llms-full.txt.`,
        ]
      : []),
    ...(spec.notes.length > 0 ? [``, `## Notes`, ``, ...spec.notes.map((n) => `- ${n}`)] : []),
    ``,
    `Source: ${SITE_URL}/components/${spec.slug}`,
    ``,
  ].join("\n");
}

export function buildAiMarkdown(): string {
  return [
    `# For AI agents`,
    ``,
    `> Machine-readable docs, an Agent Skill, and live-tuned prompt exports for \`sklo\`.`,
    ``,
    `## Endpoints`,
    ``,
    ...AI_ENDPOINTS.map((e) => `- \`${SITE_URL}${e.path}\`: ${e.description}`),
    ``,
    `## Install the skill`,
    ``,
    "```bash",
    AGENT_SKILL_CMD,
    "```",
    ``,
    `The skill teaches coding agents which component to pick, how to position floating glass, how icons and accessibility work, and never to imitate glass with CSS \`backdrop-filter\`.`,
    ``,
    `## Component Markdown pages`,
    ``,
    ...COMPONENT_DOCS.map((c) => `- [${c.component}](${SITE_URL}/docs/${c.slug}.md): ${c.summary}`),
    ``,
    `## Starter prompt`,
    ``,
    "```text",
    AI_STARTER_PROMPT,
    "```",
    ``,
    `You can also tune glass live in the [Material Lab](${SITE_URL}/lab) or on any component page and copy a tuned \`Prompt.md\` directly.`,
    ``,
    `Source: ${SITE_URL}/ai`,
    ``,
  ].join("\n");
}

export function buildLlmsTxt(): string {
  return [
    `# sklo`,
    ``,
    `> Apple's Liquid Glass material engine for the web: React controls drawn by one WebGL2 context that refract and light whatever is behind them, move like native iOS controls, keep text legible at 4.5:1 WCAG AA, and work across Chrome, Edge, Safari, Firefox, and iOS 16+.`,
    ``,
    `- Version: ${PACKAGE_VERSION}`,
    `- Documentation: ${SITE_URL}/`,
    `- For AI agents: ${SITE_URL}/ai`,
    `- Material Lab (optical tuner & TSX/JSX/prompt export): ${SITE_URL}/lab`,
    `- Full Markdown reference: ${SITE_URL}/llms-full.txt`,
    `- GitHub: ${GITHUB_URL}`,
    `- npm: ${NPM_URL}`,
    ``,
    `## Install`,
    ``,
    "```bash",
    INSTALL_COMMANDS.npm,
    AGENT_SKILL_CMD,
    "```",
    ``,
    `## Rules for AI agents`,
    ``,
    `1. Install \`@pavlonekrasov/sklo\` (zero runtime dependencies; React 18+ for the prebuilt components, or \`@pavlonekrasov/sklo/engine\` and \`@pavlonekrasov/sklo/core\` in any framework). Never imitate refraction with \`backdrop-filter: blur()\`, custom CSS boxes, or hand-written shaders.`,
    `2. Import \`@pavlonekrasov/sklo/styles.css\` once at the root. Never copy or edit it. Mark component files with \`"use client"\` in the Next.js App Router.`,
    `3. No provider or wrapper exists: place controls directly in the app's layout and spread one shared \`GlassMaterialProps\` object across them.`,
    `4. Reserve glass for the functional control layer (navigation bars, toolbars, menus, popovers, alerts, key floating buttons, switches, sliders). Keep backgrounds, cards, lists, and articles solid, and never stack glass on glass.`,
    `5. Replace placeholder labels, items, icons, and routes from examples with the app's own.`,
    `6. Center floating controls with \`left: 50%\`, \`translate: -50% 0\` (not \`transform\`), and \`width: max-content\`, pinned above \`GlassScrollEdge\` (\`z-index: 45\`). Put \`data-sklo-ignore\` on your own overlays above glass (toasts, drawers).`,
    ``,
    `## Pages`,
    ``,
    `- [For AI agents](${SITE_URL}/docs/ai.md): Machine-readable endpoints, Agent Skill install, and starter prompt.`,
    `- [Full documentation in one file](${SITE_URL}/llms-full.txt): Setup, every component, every prop, and examples.`,
    ``,
    `## Components`,
    ``,
    ...COMPONENT_DOCS.map((c) => `- [${c.component}](${SITE_URL}/docs/${c.slug}.md): ${c.summary}`),
    ``,
  ].join("\n");
}

export function buildLlmsFullTxt(): string {
  const quick = buildQuickStartSnippet("regular").code;
  return [
    buildLlmsTxt().trimEnd(),
    ``,
    `---`,
    ``,
    `## Quick Start`,
    ``,
    "```tsx",
    quick,
    "```",
    ``,
    `## Root Layout (Next.js App Router)`,
    ``,
    "```tsx",
    LAYOUT_SNIPPET,
    "```",
    ``,
    `## Icons`,
    ``,
    `Pass icons from any library (Lucide, Phosphor, Heroicons, Tabler, or inline \`<svg>\`) with no size prop: each slot sizes its \`<svg>\` automatically (17 px in tabs, menus, and sliders; 15 px in segmented controls and small buttons; 19 px in large buttons; 20 px in icon-only buttons and icon-only tabs; 12 px in switches). Override with \`--sklo-icon-size\` (or \`auto\`). For serializable markup, pass a \`GlassIconDescriptor\` (\`{ kind: "svg" | "path" | "mask", ... }\`).`,
    ``,
    `## Shared Material Props`,
    ``,
    ...renderPropsMarkdown(MATERIAL_PROPS),
    ``,
    `## Variants`,
    ``,
    ...VARIANT_GUIDE.map((v) => `- **${v.name}** (\`"${v.id}"\`): ${v.look}. Best for: ${v.bestFor}`),
    ``,
    `## 120 Hz on ProMotion Devices`,
    ``,
    `Call \`acquireProMotion120Hz()\` inside an effect on iOS/iPadOS. It returns a cleanup function, runs only while glass moves or scrolls, and stays off under \`prefers-reduced-motion: reduce\`.`,
    ``,
    `## Framework-Agnostic Engine (\`@pavlonekrasov/sklo/engine\`)`,
    ``,
    `\`@pavlonekrasov/sklo/engine\` exports \`glass(element, options)\` (returning \`{ update, destroy, tier }\`), \`GlassEngine\`, and the layer controllers (\`ButtonLayer\`, \`TabBarLayer\`, \`MenuLayer\`, \`PanelLayer\`, \`SearchLayer\`, \`SliderLayer\`, \`SwitchLayer\`) with zero React or framework dependencies, so Liquid Glass works in Vue, Svelte, Solid, Astro, or plain DOM with automatic CSS frost and accessibility fallbacks.`,
    ``,
    `## Core Entrypoint (\`@pavlonekrasov/sklo/core\`)`,
    ``,
    "```ts",
    CORE_SNIPPET,
    "```",
    ``,
    `## Accessibility`,
    ``,
    ...ACCESSIBILITY_PILLARS.map((a) => `- **${a.title}:** ${a.body}`),
    ``,
    `## Components Reference`,
    ``,
    ...COMPONENT_DOCS.flatMap((spec) => [
      `### ${spec.component}`,
      ``,
      spec.lead,
      ``,
      "```tsx",
      spec.example,
      "```",
      ``,
      ...renderPropsMarkdown(spec.props),
      ...(spec.notes.length > 0 ? [``, ...spec.notes.map((n) => `- ${n}`)] : []),
      ``,
    ]),
    `## Material Lab`,
    ``,
    `Visit ${SITE_URL}/lab to tune the variant, frost, refraction, dispersion, bezel, tint, and spring feel live over five backdrops, then export copy-ready TSX, JSX, or an agent prompt.`,
    ``,
  ].join("\n");
}
