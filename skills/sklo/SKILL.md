---
name: sklo
description: This skill should be used when the user asks to "add liquid glass", "build Apple iOS 26 glass UI", "use sklo", "use liquid-glass-web", "create a glass tab bar", "add a glass button", "add a morphing glass menu", "add a glass switch, slider, segmented control or scroll edge", "add a glass toolbar, popover, alert or search field", "add a glass sheet, action sheet or sidebar", "add a glass select, context menu, stepper or page control", "move from liquid-glass-web 2 to 3", or mentions GlassTabBar, GlassSegmentedControl, GlassMenu, GlassButton, GlassSwitch, GlassSlider, GlassScrollEdge, GlassToolbar, GlassPopover, GlassAlert, GlassSearchField, GlassSheet, GlassActionSheet, GlassSidebar, GlassSelect, GlassContextMenu, GlassStepper, GlassPageControl, or Liquid Glass on the web.
version: 3.1.1
---

# sklo

Build Apple iOS 26 Liquid Glass controls on the web with `@pavlonekrasov/sklo`. One WebGL2 engine draws all glass on the page in Chrome, Edge, Safari, Firefox, and every browser on iOS 16+. CSS frosted glass takes over on the server, without WebGL2, over unreadable cross-origin pixels, and for Reduce Transparency, Increase Contrast, and forced colors.

Machine-readable docs live at `https://sklo.pavlonekrasov.com/llms.txt` (index), `/llms-full.txt` (full reference), and `/docs/<slug>.md` (per component).

## Rules

1. **Install the package; never fake glass.** Do not imitate refraction with `backdrop-filter: blur()`, custom CSS borders, or hand-rolled shaders.
2. **Import `@pavlonekrasov/sklo/styles.css` once.** Put it in the root layout or entry module; never copy or rewrite its CSS.
3. **Copy composition from examples, not placeholder text.** Replace example labels, items, icons, and routes with the app's own.
4. **Glass is the control layer, not content.** Follow Apple's HIG ([Materials](https://developer.apple.com/design/human-interface-guidelines/materials), [Adopting Liquid Glass](https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass)): use glass for floating navigation bars, sidebars, toolbars, menus, popovers, alerts, sheets, key buttons, selects, steppers, switches, and sliders. Keep backgrounds, cards, lists, and articles solid, and never stack glass on glass.

## Setup

Zero runtime dependencies: no animation library, no provider, no wrapper, and no `<head>` script. The prebuilt components use React 18+, while `@pavlonekrasov/sklo/engine` and `@pavlonekrasov/sklo/core` have no framework dependency and can be adapted to any framework or plain DOM.

```bash
npm install @pavlonekrasov/sklo
# or: pnpm add @pavlonekrasov/sklo
```

```tsx
import "@pavlonekrasov/sklo/styles.css";
```

All components are client components. In the Next.js App Router, render them from a file that starts with `"use client"`.

## The Pattern

Put a control anywhere on the page. It refracts whatever sits behind it: backgrounds, images, video, canvas, SVG, and text. Keep shared material props in one object and spread it so all glass in the app matches.

```tsx
"use client";

import { useState, type CSSProperties } from "react";
import {
  GlassButton,
  GlassMenu,
  GlassScrollEdge,
  GlassTabBar,
  type GlassMaterialProps,
  type GlassTabItem,
} from "@pavlonekrasov/sklo";
import { Ellipsis, Heart, House, Search } from "lucide-react";

const glass: GlassMaterialProps = { variant: "regular" };

const tabs: readonly GlassTabItem[] = [
  { id: "home", label: "Home", icon: <House /> },
  { id: "search", label: "Search", icon: <Search /> },
  { id: "saved", label: "Saved", icon: <Heart /> },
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
    <>
      <GlassScrollEdge position="bottom" />
      <nav style={dock}>
        <GlassTabBar {...glass} items={tabs} value={tab} onChange={setTab} aria-label="Main" />
        <GlassMenu {...glass} align="end">
          <GlassMenu.Trigger iconOnly icon={<Ellipsis />} aria-label="More" />
          <GlassMenu.Content>
            <GlassMenu.Item onSelect={() => {}}>Share</GlassMenu.Item>
            <GlassMenu.Separator />
            <GlassMenu.Item destructive onSelect={() => {}}>Delete</GlassMenu.Item>
          </GlassMenu.Content>
        </GlassMenu>
        <GlassButton {...glass} href="/new">New</GlassButton>
      </nav>
    </>
  );
}
```

## Components

| Component | Role | Key props |
| --- | --- | --- |
| `GlassButton` | Action or link | `size` (`"sm" \| "md" \| "lg"`), `leadingIcon`, `trailingIcon`, `iconOnly` (requires `aria-label` or `aria-labelledby`), `href` (`target`, `rel`), `prominent` (the one main action of a view, in `--sklo-accent`), `disabled`. |
| `GlassMenu` | `role="menu"` | Pours out of its button. Root: `open`/`defaultOpen`/`onOpenChange`, `onClosed` (run route changes here so closing stays smooth), `align` (`"auto" \| "start" \| "center" \| "end"`), `glassTrigger`, `cornerRadius` (`28`), `jelly`, `morphBlur`. Subcomponents: `Trigger` (`icon`, `iconOnly`, `size`), `Content` (`sideOffset`), `Item` (`icon`, `shortcut`, `destructive`, `keepOpen`, `onSelect`), `Label`, `Separator`. |
| `GlassContextMenu` | `role="menu"` | The menu of something on the page, where people right-click it, press and hold, or use the menu key. Root: `onOpenChange`, `onClosed`, `disabled` (the browser's own menu stays), `cornerRadius`, `jelly`, `morphBlur`. Subcomponents: `Trigger` (a `<div>` around what it is about), `Content` (`aria-label`), and `Item`, `Label`, `Separator` as in `GlassMenu`. Everything on it has to be somewhere else as well. |
| `GlassToolbar` | `role="toolbar"` | Row of actions. `GlassToolbar.Group` is one piece of glass for related `GlassButton`, `GlassMenu` and `GlassPopover` triggers, which have none of their own in it. `GlassToolbar.Spacer` pushes what follows to the other end. Three groups at most; put the one `prominent` button outside of them. `aria-pressed` marks a button as switched on. |
| `GlassPopover` | `role="dialog"` | Pours out of its button and holds controls: `GlassSwitch`, `GlassSlider`, fields, text. Root props as `GlassMenu`. Subcomponents: `Trigger` (`icon`, `iconOnly`, `size`), `Content` (`aria-label`), `Close` (a button; `prominent`). For a list of actions use `GlassMenu`. |
| `GlassAlert` | `role="alertdialog"` | `open`, `onOpenChange`, `onClosed`, `title`, `message`. Children: `GlassAlert.Cancel` and `GlassAlert.Action` (`prominent` or `destructive`, `onClick`), three at most. Always give a destructive one a `Cancel`. Only for what the page can't go on without. |
| `GlassActionSheet` | `role="dialog"` | The choices an action has, out of the button that starts it. Root props as `GlassMenu`. Subcomponents: `Trigger`, `Content` (`title`, `message`), `Action` (`destructive`, `onClick`), `Cancel`. Two to four buttons; the destructive one goes to the top and `Cancel` to the bottom by themselves. For what people didn't ask for use `GlassAlert`. |
| `GlassSheet` | `role="dialog"` | A task beside its page, up from the bottom and pulled by a finger. `open`, `onOpenChange`, `onClosed`, `title`, `action` (a button beside the title), `detents` (`["medium", "large"]`; also `"content"` or a share of the window), `detent`/`defaultDetent`/`onDetentChange`, `closeLabel`, `handleLabel`. To ask before it closes, leave `open` as it is in `onOpenChange` and show a `GlassAlert`. |
| `GlassSidebar` | `role="dialog"` with a `<nav>` | Every page of an app, over the page on small screens. Root props as `GlassMenu`, plus `onNavigate(href, { replace })` (hand it to the router: it is called once the panel is out of sight) and `closeOnBack`. Subcomponents: `Trigger`, `Content`, `Section` (`title`), `Item` (`href`, `icon`, `current`, `disabled`). In a wide window show a plain list beside the content instead. |
| `GlassSearchField` | `role="search"` | `value`/`defaultValue`/`onValueChange`, `onSearch`, `onCancel`, `onActiveChange`, `size` (`"md" \| "lg"`), `align` (`"start" \| "center" \| "end"`), `collapsible` (round until used, as beside a tab bar), `clearLabel`, `cancelLabel`. It grows into the element around it. `--sklo-search-width` (`240px`) is its width at rest. |
| `GlassTabBar` | `role="tablist"` | App-level navigation. `items` (`id`, `label`, `icon` or `(active) => icon`, `activeIcon`, `ariaLabel`), `value`, `onChange`, `size` (`"compact" \| "icons" \| "text"`), `activePill` (`"refracting-loupe" \| "tint" \| "solid"`), `parkedLoupe`, `minimizeOnScroll` (folds to the current tab while people scroll down), `accessory` (what goes with every tab, such as the song that is playing: above the bar, beside it while that is folded). |
| `GlassPageControl` | `role="slider"` | Dots for the pages of a list. `count`, `page` (from `0`)/`defaultPage`/`onPageChange(page, { scrubbing })` (show the page without an animation while `scrubbing`), `background` (`"automatic" \| "prominent"`), `pageText`. Shows eleven dots at most. |
| `GlassSegmentedControl` | `role="radiogroup"` | Choice between 2 to 5 views or settings. `items`, `value`, `onChange`, `size` (`"sm" \| "md"`). |
| `GlassSelect` | `role="combobox"` with a `listbox` | One of several options, more than fit in a `GlassSegmentedControl`. `items` (`id`, `label`, `icon`, `disabled`), `value`/`defaultValue`/`onChange`, `placeholder`, `name` (form submission and reset), `size`, `disabled`, and the panel's props as in `GlassMenu`. Name it with `<label htmlFor>` and `id`, or `aria-label`. |
| `GlassStepper` | `role="spinbutton"` | Makes a number smaller or larger, on and on while a button is held. `value`/`defaultValue`/`onValueChange`, `min`, `max`, `step` (`1`; ten times as far with Shift), `name`, `decrementLabel`, `incrementLabel`, `disabled`. It doesn't show the number: put an `<output>` next to it. |
| `GlassSwitch` | `role="switch"` | `checked`/`defaultChecked`/`onCheckedChange`, `name`/`value` (form submission and reset), `onIcon`, `offIcon`, `disabled`. |
| `GlassSlider` | `role="slider"` | `value`/`onValueChange`, `min` (`0`), `max` (`1`), `step`, `minIcon`/`maxIcon`, `onMinIconClick`/`onMaxIconClick`, `minIconLabel`/`maxIconLabel`, `ticks` (`true` for every step, or a list of values), `disabled`. |
| `GlassScrollEdge` | Decoration | Progressive blur and fade at `"top"` or `"bottom"`. `height` (`112`), `fadeDistance` (`72`), `tintColor` (`"var(--bg, #faf8f4)"`), `alwaysVisible`. Place with `position: absolute` next to a custom scroller to track it. |

The thumbs of `GlassSwitch` and `GlassSlider` are solid at rest and turn to glass while pressed or dragged, matching iOS.

## Material Props

Accepted by every control except `GlassScrollEdge`.

| Prop | Values & Default | Guidance |
| --- | --- | --- |
| `variant` | `"regular"` (default), `"clear"`, `"tinted"` | `"regular"` almost everywhere. `"clear"` only over rich photos or video (add a ~35% dark dimming layer on bright media). `"tinted"` over dense daylight text. |
| `shapeProfile` | `"circle"` (default), `"c2squircle"`, `"squircle"` | Curve of the bezel. Squircles stay flatter through the interior and bend tighter at the edge. |
| `refraction` | `0..1.3` (default `1.0`) | Edge bend strength. Lower toward `0.5` for quieter controls. |
| `dispersion` | `0..1` (default `0.62`) | Prism edge fringes on lifted droplets. |
| `frost` | `0..40` CSS px | Backdrop blur: `2.5` for `"regular"`, `0.5` for `"clear"`, `9.5` for `"tinted"`. |
| `interactive` | `boolean` (default `true`) | Swells, yields, and lights up under touch or pointer input. |
| `motion` | `{ preset?: "snappy" \| "smooth" \| "bouncy", response?, bounce?, elasticity? }` | `response` (`0.5` s) sets spring pace, `bounce` (`0.15`) sets overshoot, `elasticity` (`1`) scales gelatinous drag stretch. |
| `adaptiveContrast` | `boolean` (default `true`) | Meters the backdrop and flips text polarity with a minimal scrim to hold 4.5:1 WCAG AA. Keep on over scrolling or mixed content. |
| `optics` | `GlassOpticsOverride` | Fine control over bezel, tint, lighting, rim, and shadow. See `references/optical-reference.md`. |
| `engine` | `"auto"` (default), `"webgl2"`, `"frost"` | Leave at `"auto"`. |

## Placement & Styling Rules

- `GlassScrollEdge` sits at `z-index: 45`; pin floating controls above it (for example `zIndex: 60`) and pair bars with `GlassScrollEdge` where page content scrolls underneath.
- Center floating controls with `left: 50%`, `translate: -50% 0` (not `transform`), and `width: max-content`. Without `width: max-content` a centered bar only gets half the viewport width on a phone.
- Add `data-sklo-ignore` to overlays of your own that sit on top of glass (toasts, drawers), or the glass will treat them as backdrop content. The library's own panels do that themselves.
- A `GlassButton` on a popover, an alert or a sheet is filled instead of glass, and so are tab bars, search fields and segmented controls on a sheet, because glass never lies on glass. Don't put other panes of glass there.
- Cross-origin images and video need CORS headers and `crossOrigin="anonymous"`. Pixels the browser won't let a canvas read (including `<iframe>`) fall back to CSS frosted glass automatically.
- Never add custom `background`, `border`, `box-shadow`, or `backdrop-filter` to glass controls, and never wrap them in competing `transform` or layout (`width`, `height`, `top`, `left`) transitions. Tint via `optics.tintColor` and `optics.bodyOpacity`.

## Icons

Pass icons from whatever library the app already uses (Lucide, Phosphor, Heroicons, Tabler, or inline `<svg>`) with no explicit size prop: each slot sizes its `<svg>` automatically (17 px in tabs, menu rows, and sliders; 15 px in segmented controls and small buttons; 19 px in large buttons; 20 px in icon-only buttons and icon-only tabs; 12 px in switches). Override with `--sklo-icon-size` (or `auto` to keep the icon's own size). For non-React or serializable data, pass a `GlassIconDescriptor` (`{ kind: "svg" | "path" | "mask", ... }`).

## Accessibility

- Provide `aria-label` (or `aria-labelledby`) on icon-only buttons, switches, and sliders.
- Keep touch targets at least 44x44 px and preserve visible `:focus-visible` outlines.
- Never override the library's `prefers-reduced-motion`, `prefers-reduced-transparency`, `prefers-contrast: more`, or `forced-colors` media queries.

## 120 Hz on ProMotion Devices

Opt in on iPhones and iPads with `acquireProMotion120Hz()`, which returns a cleanup function. It activates only during glass motion or scroll and automatically stays off under `prefers-reduced-motion: reduce`:

```tsx
useEffect(() => acquireProMotion120Hz(), []);
```

## Framework-Agnostic Engine & Core

`@pavlonekrasov/sklo/engine` exposes `glass(element, options)` (returns `{ update, destroy, tier }`), `GlassEngine`, and the seven layer controllers (`ButtonLayer`, `TabBarLayer`, `MenuLayer`, `PanelLayer`, `SearchLayer`, `SliderLayer`, `SwitchLayer`) with zero React or framework dependencies, so Liquid Glass attaches to any DOM element in Vue, Svelte, Solid, Astro, or plain JS with automatic CSS frost and OS accessibility fallbacks:

```ts
import { glass } from "@pavlonekrasov/sklo/engine";
import "@pavlonekrasov/sklo/styles.css";

const surface = glass(element, { variant: "regular" });
surface.update({ variant: "clear" });
surface.destroy();
```

`@pavlonekrasov/sklo/core` has zero React or DOM dependencies, so it runs in Node, workers, and Server Components:

```ts
import {
  AnalyticalSpring,
  AnalyticalSpringSpec,
  buildClampTable,
  resolveGlassConfig,
  solveAdaptiveLegibility,
} from "@pavlonekrasov/sklo/core";
```

## Coming from Version 2

Version 3 ships as `@pavlonekrasov/sklo` (replacing `@pavlonekrasov/liquid-glass-web`).

| Version 2 (`@pavlonekrasov/liquid-glass-web`) | Version 3 (`@pavlonekrasov/sklo`) |
| --- | --- |
| The stage component and its `Chrome` slot | Remove both. Spread material props on controls and position them with your own layout. |
| The container that merged controls, and the plain glass surface | Remove them. App panels and cards stay solid. |
| The orb, with `icon` | `<GlassButton iconOnly leadingIcon={…} aria-label="…" />` |
| `proMotion120Hz` on the stage | `acquireProMotion120Hz()` |
| `onDiagnostics`, the `<head>` script, the `/controllers` entry | Remove them. |
| `motion` peer dependency | Uninstall if nothing else uses it. |

## Additional Resources

- **`references/optical-reference.md`**: Snell refraction laws, browser compositor invariants, and every key of `GlassOpticsOverride`.
