# sklo

Apple's Liquid Glass for the web: React controls that refract and light whatever sits behind them, powered by one shared WebGL2 context.

[Live demo](https://sklo.pavlonekrasov.com) · [Material Lab](https://sklo.pavlonekrasov.com/lab) · [For AI agents](https://sklo.pavlonekrasov.com/ai) (`llms.txt`)

## Install

```bash
npm install @pavlonekrasov/sklo
```

Zero runtime dependencies: no provider, no wrapper, and no animation library. The 18 prebuilt components use React 18+, while `@pavlonekrasov/sklo/engine` (the WebGL2 engine and layer controllers) and `@pavlonekrasov/sklo/core` (math, springs, optics) have no framework dependency and can be adapted to any framework or plain DOM.

For coding agents (Claude Code, Cursor, Codex, Antigravity), install the skill or point them at `/llms.txt`:

```bash
npx skills add pavlonekrasov/sklo
```

## Quick Start

Import `@pavlonekrasov/sklo/styles.css` once at the root, then place any control on the page.

```tsx
"use client";

import { useState, type CSSProperties } from "react";
import { GlassButton, GlassTabBar } from "@pavlonekrasov/sklo";
import "@pavlonekrasov/sklo/styles.css";
import { Heart, House, Layers, Search } from "lucide-react";

const tabs = [
  { id: "home", label: "Home", icon: <House /> },
  { id: "saved", label: "Saved", icon: <Heart /> },
  { id: "library", label: "Library", icon: <Layers /> },
];

const dock: CSSProperties = {
  position: "fixed",
  zIndex: 60,
  left: "50%",
  bottom: "max(24px, env(safe-area-inset-bottom))",
  translate: "-50% 0",
  width: "max-content",
  maxWidth: "calc(100vw - 32px)",
  display: "flex",
  alignItems: "center",
  gap: 12,
};

export function Navigation() {
  const [tab, setTab] = useState("home");
  return (
    <nav style={dock}>
      <GlassTabBar items={tabs} value={tab} onChange={setTab} aria-label="Main" />
      <GlassButton iconOnly leadingIcon={<Search />} aria-label="Search" />
    </nav>
  );
}
```

## Components

| Component | Role |
| --- | --- |
| `GlassButton` | Action button or link (`href`), round with `iconOnly`, in the accent color with `prominent` |
| `GlassMenu` | Dropdown menu that pours out of its glass trigger |
| `GlassContextMenu` | Menu of something on the page, on a right click or a long press |
| `GlassToolbar` | Row of actions, with one piece of glass for each group |
| `GlassPopover` | Small panel for controls that pours out of its button |
| `GlassAlert` | Question in the middle of a dimmed page |
| `GlassActionSheet` | Two to four choices about an action, out of the button that starts it |
| `GlassSheet` | Pane that comes up from the bottom, rests at several heights and follows the finger |
| `GlassSidebar` | Every page of an app on a pane as tall as the window |
| `GlassSearchField` | Search field that grows while it is used, with a cancel button that splits off |
| `GlassSegmentedControl` | Two to five options with a draggable glass droplet |
| `GlassSelect` | One of several options, on a button that the list pours out of |
| `GlassStepper` | Two buttons that make a number smaller or larger |
| `GlassSwitch` | Toggle whose thumb turns to glass when pressed or dragged |
| `GlassSlider` | Range input with a lifting glass thumb, and optional end icons and tick marks |
| `GlassTabBar` | Floating tab bar with a draggable, flickable glass droplet, which can fold as the page scrolls |
| `GlassPageControl` | Row of dots for the pages of a list |
| `GlassScrollEdge` | Progressive blur and fade where content scrolls under a bar |

Every control except `GlassScrollEdge` accepts shared `GlassMaterialProps` (`variant`: `"regular" | "clear" | "tinted"`, `shapeProfile`, `refraction`, `dispersion`, `frost`, `motion`, `adaptiveContrast`, `optics`, `engine`). Put `data-sklo-ignore` on overlays of your own that sit above glass. Opt into 120 Hz on ProMotion iOS devices with `acquireProMotion120Hz()`.

Outside React (Vue, Svelte, Solid, Astro, or plain DOM), attach glass to any element with `glass()` from `@pavlonekrasov/sklo/engine`:

```ts
import { glass } from "@pavlonekrasov/sklo/engine";
import "@pavlonekrasov/sklo/styles.css";

const surface = glass(element, { variant: "regular" });
surface.update({ variant: "clear" });
surface.destroy();
```

Icons come from any library you already use (Lucide, Phosphor, Heroicons, Tabler, or inline SVG) and size to each slot automatically. See [packages/sklo/README.md](packages/sklo/README.md).

## Support & Accessibility

One WebGL2 context draws all glass across Chrome, Edge, Safari, Firefox, and iOS 16+. CSS frosted glass takes over during SSR, without WebGL2, over unreadable cross-origin pixels or `<iframe>`, and under Reduce Transparency, Increase Contrast, or forced colors. Adaptive contrast maintains 4.5:1 WCAG AA legibility, and Reduce Motion replaces spring bounce with calm transitions.

Upgrading from `@pavlonekrasov/liquid-glass-web` v2? See the migration table in [skills/sklo/SKILL.md](skills/sklo/SKILL.md#coming-from-version-2).

## Development

```bash
pnpm install
pnpm build:pkg && pnpm test && pnpm typecheck && pnpm lint && pnpm publint
pnpm dev
```

For rendering internals and cross-browser verification scripts, see [docs/architecture.md](docs/architecture.md).

## Credits & License

- [Glass-HQ/liquid-glass](https://github.com/Glass-HQ/liquid-glass) (MIT): adapted parts of the retained page scene capture, atlas packing, separable frost blur, GPU legibility metering, and opt-in ProMotion 120 Hz pacing.
- [DialKit](https://dialkit.dev) by [Josh Puckett](https://github.com/joshpuckett/dialkit): controls behind the Material Lab.
- Apple Liquid Glass (WWDC 2025): the design language.

MIT
