# sklo

Apple's **Liquid Glass** for the web: React components that refract and light whatever is behind them, like real glass.

## Install

```bash
npm install @pavlonekrasov/sklo
```

Zero runtime dependencies. The 18 prebuilt components use React 18 or later; `@pavlonekrasov/sklo/engine` and `@pavlonekrasov/sklo/core` have no framework dependency and can be adapted to any framework or plain DOM.

## Usage

```tsx
import { GlassButton } from "@pavlonekrasov/sklo";
import "@pavlonekrasov/sklo/styles.css";

<GlassButton onClick={save}>Save</GlassButton>
```

Put a control anywhere on the page and it bends what is behind it. There is no provider and no wrapper. The package has `GlassButton`, `GlassMenu`, `GlassContextMenu`, `GlassToolbar`, `GlassPopover`, `GlassAlert`, `GlassActionSheet`, `GlassSheet`, `GlassSidebar`, `GlassSearchField`, `GlassTabBar`, `GlassPageControl`, `GlassScrollEdge`, `GlassSegmentedControl`, `GlassSelect`, `GlassStepper`, `GlassSwitch` and `GlassSlider`.

The framework-agnostic WebGL2 engine is available at `@pavlonekrasov/sklo/engine` (including a 3-line `glass(element, options)` helper for Vue, Svelte, Solid, or plain DOM), and the DOM-free core utilities at `@pavlonekrasov/sklo/core`.

## Icons

Use the icon library you already have. Every icon slot (tab bar, segmented control,
button, menu, slider, switch) takes an icon component, and an icon that renders an `<svg>` is sized
to its slot: 17px in a tab, 15px in a segmented control, 20px in a round button, 15, 17 or 19px in a
small, medium or large button, 17px in a menu row or beside the slider, 12px in the switch. It needs no size prop, and it draws in `currentColor`, so it follows the glass's
adaptive text colour.

```tsx
import { House, Search } from "lucide-react";

<GlassTabBar
  value={tab}
  onChange={setTab}
  items={[{ id: "home", label: "Home", icon: <House /> }]}
/>
<GlassButton iconOnly aria-label="Search" leadingIcon={<Search />} />
```

| Library | Import | Icon |
|---|---|---|
| Lucide | `import { House } from "lucide-react";` | `<House />` |
| Phosphor | `import { HouseIcon } from "@phosphor-icons/react";` | `<HouseIcon weight="bold" />` |
| Heroicons | `import { HomeIcon } from "@heroicons/react/24/outline";` | `<HomeIcon />` |
| Tabler | `import { IconHome } from "@tabler/icons-react";` | `<IconHome stroke={1.75} />` |
| Material Symbols (font) | Load the font in your page | `<span className="material-symbols-rounded" style={{ fontSize: 20 }}>home</span>` |
| Your own SVG | | `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M4 12l5 5L20 6" /></svg>` |
| Markup, any framework | | `{ kind: "svg", svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor"><path d="M4 12l5 5L20 6"/></svg>' }` |

To change the size, set `--sklo-icon-size` on the component, for example
`style={{ "--sklo-icon-size": "22px" } as CSSProperties}`. Set it to `auto` to keep the icon's own
size. A class or inline style on the icon itself also wins. Icon fonts and `<img>` icons keep their
own size. The markup form is a `GlassIconDescriptor`: plain data, sanitised before it's drawn, for
code that can't pass a React element.

## Tab indicators and scroll edges

Use `activePill="solid"` for an opaque tab indicator, or `activePill="tint"` for one in the
bar's `tintColor`.

`GlassScrollEdge` takes its default tint from `--bg`. Pass `tintColor` to set the
color on an individual instance.

Try it live at [sklo.pavlonekrasov.com](https://sklo.pavlonekrasov.com), tune glass in the [Material Lab](https://sklo.pavlonekrasov.com/lab), or install the Agent Skill with `npx skills add pavlonekrasov/sklo` (machine-readable docs at [`/llms.txt`](https://sklo.pavlonekrasov.com/llms.txt)).

See the [repository README](https://github.com/pavlonekrasov/sklo) for development details.
