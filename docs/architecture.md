# How `sklo` is built

A short tour of version 3 for contributors.

## Folder layout

```text
sklo/
├── packages/sklo/
│   ├── src/
│   │   ├── core/          # The math: shapes, optics, springs, contrast, colors, paint order (no React, no DOM)
│   │   ├── shaders/       # GLSL ES 3.00
│   │   ├── engine/        # GlassEngine: the loop, the one WebGL2 context, frost, contrast, touch
│   │   │   ├── layers/    # One per kind of control: what it looks like and how it moves
│   │   │   └── page/      # Reads the page behind the glass and draws it into a texture
│   │   ├── components/    # The React components
│   │   └── styles/        # Layout, focus rings, icon slots and the CSS frost fallback
│   └── tests/             # Unit and contract tests in Node
├── apps/web/              # The site and the Material Lab (/lab)
├── skills/sklo/               # The Agent Skill and its optical reference
└── scripts/               # Checks in real browsers (Chrome in sRGB and Display P3, Firefox, WebKit)
```

The package has three entries: the components, `./core` for the math alone, and `./engine` for the engine without React. The ES modules are built together, so a page that uses all three has one engine, and each control is in a file of its own, so a page only loads what it uses.

## The math (`core/` and `shaders/`)

- **`squircle.ts`**: rounded boxes with Apple's continuous corners (`1.528665` corner expansion), and how two of them run together with no bulge along parallel edges.
- **`material.ts` and `optics.ts`**: what each size of glass gets: bezel depth, a pull that never folds the picture (Jacobian of at least `0.20`), light, rim, shadow, and the blur's weights. Solving a lens takes 1200 steps, so each is remembered by its size and options.
- **`presets.ts` and `look.ts`**: `resolveGlassConfig` turns props into numbers, and `resolveLook` into how far those are from the defaults. Glass at its defaults is drawn by the default shaders. Anything else switches it to a second build of the same shaders (`#ifdef STYLED`), so options cost the default nothing.
- **`spring.ts` and `motion.ts`**: springs solved exactly, so they move alike at 60, 120 and 240 Hz, and how glass stretches with speed. The presets are SwiftUI's `.snappy`, `.smooth` and `.bouncy`.
- **`mark.ts`**: the plate behind one of several rows. Its front edge hurries ahead and the other one trails after it, so it stretches on its way to the next row. Menus draw it on glass, toolbars move an element with it, and the site uses the same class for its sidebar and tabs.
- **`presence.ts`, `sheet.ts` and `search.ts`**: how an alert comes up out of the page and leaves it, where a sheet rests and how it is pulled and thrown, and how a search field grows while its cancel button comes away from it.
- **`tabFold.ts` and `pages.ts`**: when a tab bar folds as the page scrolls, and what is left of it, and which dots of a long row show and how large they are.
- **`stepper.ts` and `typeAhead.ts`**: steps that stay exact and come faster while a button is held, and the option that somebody means who types its first letters.
- **`gesture.ts`**: how fast a finger moved when it let go, and how far that carries (Apple's projection from *Designing Fluid Interfaces*).
- **`legibility.ts`**: picks light or dark text and the least scrim that holds a contrast of 4.5:1. It changes its mind after 220 ms, so text doesn't flicker while the page scrolls. Dark glass gives off light, so where a control asks for more contrast than usual, light text is held to what the shader draws and not to the page behind it.

## The engine (`engine/`)

A control picks one of two tiers (`resolveEngineTier`):

1. **`webgl2`**: Chrome, Edge, Safari, Firefox and every browser on iOS 16 or later.
2. **`frost`**: CSS frosted glass. It is what stays without WebGL2 or with `engine="frost"`, and what Reduce Transparency, Increase Contrast and forced colors get.

Until the engine has drawn a control, and on the server, it is neither: a plain see-through pane with the same rim. A CSS blur there would flash before every page's glass. The stylesheet knows a real fallback by `data-glass-mode="frost"`.

`GlassEngine` draws all glass on the page with one WebGL2 context. Its loop runs while something moves and stops when nothing does.

- **Layers (`layers/`)**: every control has one. `buttonLayer` (buttons, the groups of a toolbar, steppers and page controls), `tabBarLayer` (tab bars and segmented controls), `menuLayer` (menus, selects, context menus, popovers, action sheets and sidebars) and `sliderSwitchLayer` share one glass shader for their panes (`glass.ts`), one for their droplets (`shaders/droplet.ts`), and one way to answer a finger (`touch.ts`). That is why glass looks and feels alike everywhere. `panelLayer` and `searchLayer` are button layers that say what else their glass looks like: an alert has the dimmed page in it, and a search field has its cancel button as a second drop.
- **One outline (`menuLayer`, `menuMotion`)**: a button draws itself all the while a panel pours out of it. So the menu never draws a second one: it takes the button's box, as it is on that frame, into its own shape, and draws only where that goes beyond the button. On a toolbar the glass is that of the group, so the panel is one piece with all of the group. A button on a panel has no glass, so that of the menu comes under all of it at once. `verify-motion` (`oneOutline`) looks at every frame of every panel.
- **The ground (`ground.ts`)**: glass that lies on or above a panel must not show the page as if the panel weren't there. Panels are drawn first, and each keeps a picture of the dimmed page with itself in it. A menu opened from a sheet reads that picture instead of the page.
- **Steps (`steps.ts`)**: what moves on the page itself, such as the place of a panel, the width of a search field or that of a folding tab bar, takes its step at the start of the engine's frame. So the element and its glass are never a frame apart.
- **The page (`page/`)**: `SceneCapture` reads the page into a display list, a slice per frame, so nothing that moves waits for it. When the theme changes, `recolor` first repaints what lies under the glass in the same frame. `ItemPainter` draws the list into one texture for all glass. Scrolling only moves what has been read. `CanvasWatch` looks at each `<canvas>` a few times a second, because a canvas doesn't say when it is drawn on. It does so through a `Readback`, like `legibilityMeter.ts` does for the text on glass: the GPU is asked on one frame and answers on a later one, so no frame waits for it. Only what glass can see is read at once: a style change of a loose element, a fading color or a late icon that is nowhere near glass waits until that has been calm for 180 ms, or hovering along a list would read the page in every frame. Scroll-driven animations never end, so they are not waited for: `ScrollMotion` notes how far each was when the page was read, and has it read again once glass sees one somewhere else.
- **One shared canvas (`SharedCanvas`)**: each piece is drawn there and copied to its own canvas in the same frame, so glass never trails the page. The canvas grows in steps of 128 px and shrinks after 60 frames that needed less. A lost context is restored or replaced.
- **Icons on moving glass (`svgPainter.ts`)**: a menu shows a picture of its button and rows while it moves. Icons made of plain shapes are drawn into that right away, turned as they are on the page. As images they would be missing from the first frames. Gradients, masks and the like still take that way.
- **Inside the window**: a piece's canvas is larger than the piece, for its shadow and its droplet, but ends at the sides of the window, so it never makes the page scroll sideways.
- **Compiling in the background**: shaders compile without blocking the page. Glass stays a plain pane until its first build is ready, and keeps its previous look until another one is. Firefox has no way to ask, so the engine waits for a GPU fence there.
- **Panels that are still closed** (`GlassEngine.prepare`): while one is on the page its shaders are compiled and the page is read ahead, even if there is no other glass, so it is glass from its first frame. An open panel can't be seen until then. After 0.12 s it comes as frost instead, and glass later takes its place where it stands (`PATIENCE`).
- **iOS 16**: `GaussianField` packs a menu's outline into `RGBA8`, which every WebGL2 device can filter.
- **120 Hz**: `acquireProMotion120Hz()` keeps ProMotion iPhones and iPads at 120 Hz while glass moves or the page scrolls.

Content the browser won't let a page read (another domain's images without CORS, an `<iframe>`) is remembered as blind, and glass over it stays frost.

## Panels above the page (`components/`)

- **`pour.tsx`** is what menus, popovers, action sheets and sidebars have in common: state, the place on the screen, focus, and the layer. They differ only in what is on them, how the keyboard goes through it, and whether the page behind can still be used, as it can't with a sidebar.
- **`rows.tsx`** is what is on a menu, a context menu and a select: rows, the arrow keys that go through them, and the plate that goes along. A context menu has no button to pour out of, so `GlassContextMenu` puts an empty element where it was asked for. Every time it opens it is a panel of its own, so one can still fold away while the next one opens.
- **`backEntry.ts`** is the entry in the browser's history that an open sidebar has with `closeOnBack`, so the back button closes it. Closed in another way it takes the entry along, and a page that was chosen takes its place.
- **`modal.tsx`** is the same for what stands over a dimmed page, an alert or a sheet. The page is `inert` and doesn't scroll while the panel is open, and can be used again on the frame in which it begins to leave.
- **`overlays.ts`** knows which panel is on top. Escape and a press outside are for that one, so a menu on a popover closes before the popover does.
- **`underGlass.ts`** tells a `GlassButton` that it lies on glass already. In a group of a toolbar it has nothing of its own then, and on a panel it has a fill. Fills and plates cost contrast, so the glass under them holds more than 4.5:1. If such a pane is tall, `legibilityMeter.ts` looks at the page in 8 rows of 2 points instead of 4 by 4, so no bright stripe slips between them behind a row of text.
- **`pageInk.ts`** gives glass that nothing draws the ink of the page around it, and again when the page turns light or dark. `useLayer` calls it, so every control has it. Otherwise the solid panes of Reduce Transparency and Increase Contrast would be white under the light text of a dark page.
- **`tabBarFold.ts`** folds a tab bar. The bar gets narrower around tabs that stay in their places, and the shader cuts the labels off at its rim, so nothing on it is squeezed.

## How motion is tested

`tests/motion-*.test.mjs` drive the real layers on a fake page, frame by frame, and break into every movement halfway: a menu closed while it opens, a tab flicked while the pill is still on its way. `pnpm verify:motion` does the same in browsers and measures every frame. A jump is a value that changes far more in one frame than in the frames around it. `pnpm verify:components` does so for the toolbar, the popover, the search field and the alert on `/lab/components`, `pnpm verify:panels` for sheets and action sheets on `/lab/panels`, `pnpm verify:sidebar` for the sidebar there, and `pnpm verify:choices` for selects, context menus, steppers, page controls and the folding tab bar on `/lab/choices`. Those pages are public, so CI runs them too. They stop the page's clock and move it on frame by frame (`scripts/lib/clock.mjs`), so a slow machine sees the same frames as a fast one.
