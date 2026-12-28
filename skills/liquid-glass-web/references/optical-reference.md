# liquid-glass-web Optical & Compositor Reference

Detailed physical laws, browser compositor invariants, and advanced `optics` override reference for `liquid-glass-web`.

## 1. Physical Laws Enforced by `liquid-glass-web/core`

### Strict `h(0) = 0` Boundary Continuity
- Every height profile `f(x)` (`circle`, `c2squircle`, `squircle`) satisfies `f(0) = 0`, `f(1) = 1`, and `f'(1) = 0`.
- Single-interface Snell lateral displacement `d(s) = h(s) * tan(theta1 - theta2)` equals exactly `0` at both `s = 0` (outer edge) and `s = b` (inner bezel boundary).
- Adding a non-zero elevation step `H0 > 0` breaks boundary continuity and teleports exterior background pixels into neon edge fringes.

### Fold-Free Jacobian Guard
- For a displacement field scaled by worst-case multiplier `M_max = max(1, strength) * pressGain * blueBandFactor`, the sampling Jacobian is `J(s) = 1 + M_max * d'(s)`.
- `buildClampTable()` integrates backward from `s = b` whenever `rawMinJacobian < minJacobian`, guaranteeing `min(1 + M_max * d'(s)) >= 0.20` and `b <= R`.
- Default `circle` at `b = 16, T = 22, n_d = 1.5168` is natively fold-free (`dMax = 6.45 px`, `minJ ≈ 0.36`). `c2squircle` is fold-clamped cleanly at `minJ = 0.25`.

### Edge Dispersion
- A pane of glass (button, bar, menu) splits its edge only with `optics.barDispersion`: red samples at `pull * (1 + 0.16 * barDispersion)`, green at `pull`, blue at `pull * (1 - 0.16 * barDispersion)` (`shaders/glass.ts`).
- The droplet of a tab bar or segmented control takes 7 reads along a line turned 15 degrees off the edge normal, weighted from red to blue (`shaders/tabs.ts`).
- The droplet of a slider or switch bends red, green and blue by different amounts, 0.4 times as far apart as on a tab bar (`shaders/sliderSwitch.ts`).

## 2. Browser & Compositor Pitfalls

| Where | Pitfall | Safeguard |
| --- | --- | --- |
| WebGL2, WebKit | Dithering makes output differ from frame to frame | `gl.disable(gl.DITHER)` when the shared context is created |
| WebGL2, all | Half-float textures can't be linearly filtered on every device (iOS 16) | The menu field is packed into `RGBA8` |
| WebGL2, all | A lost context comes back empty, and WebKit reports errors when a dead context's objects are deleted later | Every layer lets go of its objects on `webglcontextlost` and rebuilds after `webglcontextrestored` |
| Label textures | A label painted while its element is hidden, or before its text color settles, stays wrong in the texture | `data-glass-mode` is set before labels are painted, and `data-glass-rasterizing` shows them only for that moment |
| CSS masks, WebKit | `mask-mode: luminance` is only partly supported (opaque slabs on iOS 16 and 17) | Every mask carries real alpha |
| Pointer drags, WebKit | A drag starts a page text selection even under `user-select: none` | Controls cancel `selectstart` |

## 3. Full `GlassOpticsOverride` Keys

The material works out its own bezel, light, rim and shadow from the size of the glass, and these keys steer that. A key left at its default changes nothing; one moved away from it acts in proportion, so `bezel: 24` makes every bezel 1.5 times as wide as the material's own.

- Glass larger than about 100 px on its short side already bends as far as it can without folding, so raising `ior` or `thickness` there does little. Small controls and lifted droplets show them best.
- Tones, light, rim, shade, shadow, ring, `shapeProfile` and the `loupe*` keys need a second build of the shaders. It compiles in the background the first time one of them is used; until then the glass keeps its previous look.

Pass via `optics={{ ... }}` on any glass control:

| Key | Type | Default (`regular`) | Notes |
| --- | --- | --- | --- |
| `bezel` | `number` | `16` | Outer curved bezel width in CSS px (`6..28`, clamped to `<= R`) |
| `thickness` | `number` | `22` | Plateau thickness `T` in CSS px (`8..40`) |
| `ior` | `number` | `1.5168` | Refractive index `n_d` (`1.15..1.85`, Schott N-BK7 default) |
| `minJacobian` | `number` | `0.22` | Fold-free floor (`0.20..0.55`) |
| `barDispersion` | `number` | `0` | Resting bar dispersion (`0..1`, keep `0` for crisp labels) |
| `loupeBezel` | `number` | `bezel` | Bezel width of the droplet a tab bar, slider or switch lifts |
| `loupeThickness` | `number` | `thickness` | Lifted droplet plateau thickness |
| `loupeStrength` | `number` | `refraction` | Lifted droplet Snell scale |
| `tintColor` | `string \| RgbColor` | `"#0e121c"` | Beer–Lambert body absorption color. Any CSS color works: hex, `rgb()`, `hsl()`, `hwb()`, `lab()`, `lch()`, `oklab()`, `oklch()`, `color(display-p3 …)` and other `color()` spaces, named colors, and `var()` in the browser. Wide-gamut colors are gamut mapped to sRGB (CSS Color 4); the color's alpha multiplies `bodyOpacity`. Overridden by `adaptiveContrast` when enabled |
| `bodyOpacity` | `number` | `0` | Beer–Lambert plateau absorption (`0..0.85`) |
| `rimAlphaMin` | `number` | `0.02` | Extra `tintColor` along the rim (`0..0.5`) |
| `saturate` | `number` | `1.28` | Saturation boost of what is seen through the glass (`0.5..2`) |
| `brightness` | `number` | `1.02` | Brightness of what is seen through the glass (`0.6..1.4`) |
| `contrast` | `number` | `1.02` | Contrast of what is seen through the glass (`0.6..1.4`) |
| `shadeAlpha` | `number` | `0.14` | Strength of the shaded side of the rim, opposite the key light (`0..0.5`) |
| `lightAngle` | `number` | `-90` | Where the key light comes from, in degrees (`-90` is the top, `-125` the upper left) |
| `lightLift` | `number` | `0.55` | How far the light wraps around the rim (`0.15..1.5`) |
| `lightExponent` | `number` | `2.2` | How tightly the highlight is focused (`1..6`) |
| `specular` | `number` | `0.82` | First-CSS-px peak Fresnel highlight alpha (`0..1`) |
| `backBounce` | `number` | `0.55` | Opposite-edge internal reflection lobe (`0..1`) |
| `shadowStrength` | `number` | `0.13` | Two-layer tucked Gaussian elevation shadow (`0..0.25`) |
| `edgeRingAlpha` | `number` | `0.14` | Low-alpha 1 px containment ring (`0..0.4`) |
| `edgeRingLight` | `boolean` | `false` | Draws the containment ring in white instead of dark |
| `foreground` | `"light" \| "dark"` | `"light"` | Fixed foreground color when `adaptiveContrast={false}` |
| `activePill` | `"refracting-loupe" \| "tint" \| "solid"` | `"refracting-loupe"` | Active tab indicator style |
| `pressCompression` | `boolean` | `true` | Lets the glass swell while it is pressed |
