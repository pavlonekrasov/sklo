import assert from "node:assert/strict";
import test from "node:test";
import { readdirSync, readFileSync } from "node:fs";
import { BK7 as BK7_IOR, buildClampTable, formatCssColor, GLASS_MOTION_PRESETS, GLASS_VARIANTS, parseCssColor, rawDisplacementAt, resolveGlassConfig, resolveGlassMotion } from "../src/core/index.ts";
import { NEUTRAL_LOOK, resolveLook, springFeel } from "../src/core/look.ts";
import { gaussianTaps, radiusToSigma, resolveSurfaceOptics, touchLightGain } from "../src/core/material.ts";
import { AnalyticalSpringSpec } from "../src/core/spring.ts";
import { meet, Squircle } from "../src/core/squircle.ts";

{
  const near = (actual, expected, tol, label) =>
    assert.ok(
      Math.abs(actual - expected) <= tol,
      `${label}: got ${actual}, expected ${expected} ± ${tol}`,
    );


  test("Snell profiles reproduce physical table (circle & c2squircle, h(0)=0)", () => {
    const cases = [
      ["circle", 12, 16, BK7_IOR, null, 4.59, 2.3, 0.39, 12.0],
      ["circle", 16, 22, BK7_IOR, null, 6.45, 3.12, 0.36, 16.0],
      ["circle", 18, 24, BK7_IOR, null, 6.89, 3.45, 0.39, 18.0],
      ["circle", 20, 28, BK7_IOR, null, 8.3, 3.95, 0.33, 20.0],
      ["circle", 24, 34, BK7_IOR, null, 10.16, 4.78, 0.32, 24.0],
      ["c2squircle", 16, 22, BK7_IOR, 0.25, 7.58, 0.12, 0.25, 16.0],
      ["c2squircle", 20, 28, BK7_IOR, 0.25, 9.54, 0.15, 0.25, 20.0],
      ["c2squircle", 24, 34, 1.55, 0.25, 11.61, 0.14, 0.25, 24.0],
    ];

    for (const [profile, bezel, thickness, ior, clampJ, dMax, atS, minJ, maxReach] of cases) {
      const res = buildClampTable({
        profile,
        bezel,
        thickness,
        ior,
        minJacobian: clampJ ?? 0.2,
        maxMultiplier: 1,
      });
      const step = bezel / (res.clamped.length - 1);
      let peakS = 0;
      let peakD = 0;
      let reach = 0;
      for (let i = 0; i < res.clamped.length; i++) {
        const s = i * step;
        if (res.clamped[i] > peakD) {
          peakD = res.clamped[i];
          peakS = s;
        }
        reach = Math.max(reach, s + res.clamped[i]);
      }
      near(res.dMax, dMax, 0.08, `${profile} b=${bezel} T=${thickness} dMax`);
      near(peakS, atS, 0.15, `${profile} b=${bezel} T=${thickness} s_peak`);
      near(res.clampedMinJacobian, minJ, 0.04, `${profile} b=${bezel} T=${thickness} minJ`);
      near(reach, maxReach, 0.08, `${profile} b=${bezel} T=${thickness} maxReach`);
    }
  });

  test("boundary continuity: d(0) === 0 and d(b) === 0 for every shipped variant (no H0 teleport)", () => {
    for (const [name, c] of Object.entries(GLASS_VARIANTS)) {
      assert.ok(
        c.profile === "circle" || c.profile === "c2squircle" || c.profile === "squircle",
        `${name}: non-physical profile "${c.profile}" is forbidden`,
      );
      assert.equal("elevation" in c, false, `${name}: H0 elevation breaks h(0)=0 continuity`);

      for (const [part, bezel, thickness] of [
        ["bar", c.bezel, c.thickness],
        ["loupe", c.loupeBezel, c.loupeThickness],
      ]) {
        const optics = {
          profile: c.profile,
          bezel,
          thickness,
          ior: c.ior,
          minJacobian: c.minJacobian,
        };
        assert.equal(rawDisplacementAt(optics, 0), 0, `${name} ${part}: d(0) must be 0`);
        assert.equal(rawDisplacementAt(optics, bezel), 0, `${name} ${part}: d(b) must be 0`);
        assert.ok(
          rawDisplacementAt(optics, bezel * 0.1) > 0,
          `${name} ${part}: must refract inward inside bezel`,
        );
      }
    }
  });

  test("every shipped variant stays strictly fold-free (minJ >= 0.20) on Blue under press and b <= R", () => {
    const BAR_RADIUS = 30;
    const LOUPE_RADIUS = 33;
    const PRESS_GAIN = 1.12;

    for (const [name, c] of Object.entries(GLASS_VARIANTS)) {
      assert.ok(c.bezel <= BAR_RADIUS, `${name}: bar bezel ${c.bezel} > R ${BAR_RADIUS}`);
      assert.ok(c.loupeBezel <= LOUPE_RADIUS, `${name}: loupe bezel ${c.loupeBezel} > R ${LOUPE_RADIUS}`);

      for (const [part, bezel, thickness, strength, disp] of [
        ["bar", c.bezel, c.thickness, c.strength, c.dispersion],
        ["loupe", c.loupeBezel, c.loupeThickness, c.loupeStrength, c.loupeDispersion],
      ]) {
        const bFactor = 1 + disp * 0.14 * 1.1;
        const maxMultiplier = Math.max(1, strength) * (c.pressCompression ? PRESS_GAIN : 1) * bFactor;
        const stats = buildClampTable({
          profile: c.profile,
          bezel,
          thickness,
          ior: c.ior,
          minJacobian: c.minJacobian,
          maxMultiplier,
        });
        assert.ok(
          stats.clampedMinJacobian >= 0.2 - 1e-3,
          `${name} ${part}: Blue minJacobian ${stats.clampedMinJacobian.toFixed(3)} < 0.20`,
        );
      }
    }
  });
}

{
  test("resolveSurfaceOptics scales bezel/pull by surface size and enforces minJacobian >= 0.20", () => {
    for (const variant of ["regular", "clear", "tinted"]) {
      for (const [w, h] of [
        [44, 44],
        [60, 60],
        [354, 62],
        [280, 220],
        [600, 400],
      ]) {
        for (const refraction of [0, 0.5, 1.0, 1.3]) {
          const opt = resolveSurfaceOptics({ widthCss: w, heightCss: h, variant, refraction });
          assert.ok(opt.bezelCss <= Math.min(w, h) * 0.5 + 1e-6, `bezel <= size/2 for ${w}x${h}`);
          assert.ok(opt.minJacobian >= 0.2, `minJacobian ${opt.minJacobian} < 0.20 for ${variant} ${w}x${h}`);
        }
      }
    }
    const small = resolveSurfaceOptics({ widthCss: 48, heightCss: 48, variant: "regular" });
    const large = resolveSurfaceOptics({ widthCss: 240, heightCss: 200, variant: "regular" });
    assert.equal(small.large, 0);
    assert.equal(large.large, 1);
    assert.ok(large.bezelCss > small.bezelCss);
  });

  test("glass on a sheet is as sharp as on a button, and the frost sets in without a step", () => {
    const optics = (size, blurCss, variant = "regular") =>
      resolveSurfaceOptics({ widthCss: size, heightCss: size, variant, blurCss });
    for (const variant of ["regular", "clear"]) {
      const [button, sheet] = [optics(44, undefined, variant), optics(300, undefined, variant)];
      assert.equal(button.frostShare, 0, `${variant}: no wide blur by default`);
      assert.equal(sheet.frostShare, 0);
      assert.equal(sheet.softSigmaCss, button.softSigmaCss);
      assert.ok(sheet.softSigmaCss < 2);
    }
    assert.equal(optics(44, undefined, "tinted").frostShare, 1);
    let last = optics(300, 0);
    for (let frost = 0.1; frost <= 12; frost += 0.1) {
      const next = optics(300, frost);
      assert.ok(Math.abs(next.frostShare - last.frostShare) < 0.03, `a step at ${frost.toFixed(1)}`);
      assert.ok(Math.abs(next.softSigmaCss - last.softSigmaCss) < 0.6, `a step at ${frost.toFixed(1)}`);
      last = next;
    }
  });

  test("compact controls gleam brighter on touch than large panels", () => {
    assert.ok(touchLightGain(48, 48) > touchLightGain(240, 200));
  });

  test("the frost's blur is a Gaussian: right width, no change in brightness, at most 16 reads a side", () => {
    for (const sigma of [0.5, 1.5, 3, 5]) {
      const taps = gaussianTaps(sigma);
      const pairs = Array.from({ length: taps.length / 2 }, (_, i) => [taps[2 * i], taps[2 * i + 1]]);
      assert.ok(pairs.length >= 1 && pairs.length <= 16);
      assert.ok(pairs.every(([offset], i) => i === 0 || offset > pairs[i - 1][0]), "outwards");
      const total = pairs.reduce((sum, [, weight]) => sum + 2 * weight, 0);
      assert.ok(Math.abs(total - 1) < 1e-4, `sigma ${sigma}: weights add up to ${total}`);
      if (sigma < 1) continue;
      const variance = pairs.reduce((sum, [offset, weight]) => {
        const [low, share] = [Math.floor(offset), offset % 1];
        return sum + 2 * weight * ((1 - share) * low ** 2 + share * (low + 1) ** 2);
      }, 0);
      assert.ok(Math.abs(Math.sqrt(variance) / sigma - 1) < 0.03, `sigma ${sigma}: got ${Math.sqrt(variance)}`);
    }
  });

  test("glass that keeps its size has its lens solved once, not on every frame", () => {
    const { atan } = Math;
    let slopes = 0;
    Math.atan = (x) => (slopes++, atan(x));
    try {
      const input = { widthCss: 211, heightCss: 43.57, variant: "regular", refraction: 0.9 };
      const first = resolveSurfaceOptics(input);
      assert.ok(slopes > 0, "a size it hasn't seen is solved");
      slopes = 0;
      assert.deepEqual(resolveSurfaceOptics({ ...input }), first);
      assert.equal(slopes, 0);
      const taller = resolveSurfaceOptics({ ...input, heightCss: 44.73 });
      assert.ok(slopes > 0, "another size is another lens");
      for (let i = 0; i < 500; i++) resolveSurfaceOptics({ ...input, heightCss: 20 + i / 20 });
      assert.deepEqual(resolveSurfaceOptics({ ...input, heightCss: 44.73 }), taller, "the same once it was forgotten");
    } finally {
      Math.atan = atan;
    }
  });
}

{
  test("semantic material variants resolve human-first props cleanly", () => {
    const reg = resolveGlassConfig({ variant: "regular" });
    const clr = resolveGlassConfig({ variant: "clear" });
    const tnt = resolveGlassConfig({ variant: "tinted" });

    assert.equal(reg.profile, "circle");
    for (const [config, least, most] of [[clr, 0, 1], [reg, 1.5, 2], [tnt, 5, 7]]) {
      const sigma = radiusToSigma(config.blur);
      assert.ok(sigma >= least && sigma <= most, `${config.variant}: blurs by ${sigma} px, not ${least} to ${most}`);
    }
    assert.ok(clr.tintAlpha === 0 && reg.tintAlpha === 0 && tnt.tintAlpha > 0);

    const custom = resolveGlassConfig({
      variant: "regular",
      shapeProfile: "c2squircle",
      refraction: 1.15,
      dispersion: 0.8,
      frost: 3.5,
      interactive: false,
      optics: { tintColor: "#112233", lightAngle: -90 },
    });
    assert.equal(custom.profile, "c2squircle");
    assert.equal(custom.strength, 1.15);
    assert.equal(custom.loupeDispersion, 0.8);
    assert.equal(custom.blur, 3.5);
    assert.equal(custom.pressCompression, false);
    assert.deepEqual(custom.tintColor, { r: 17, g: 34, b: 51 });
    assert.equal(custom.lightAngleDeg, -90);
  });

  test("motion presets differ, and what is asked for stays within what looks right", () => {
    const [snappy, smooth, bouncy] = ["snappy", "smooth", "bouncy"].map((preset) => resolveGlassMotion({ preset }));
    assert.deepEqual(resolveGlassMotion(), snappy);
    assert.deepEqual(Object.keys(GLASS_MOTION_PRESETS).sort(), ["bouncy", "smooth", "snappy"]);
    assert.ok(smooth.bounce === 0 && smooth.bounce < snappy.bounce && snappy.bounce < bouncy.bounce);
    assert.ok(bouncy.elasticity > snappy.elasticity && snappy.elasticity > smooth.elasticity);
    assert.deepEqual(resolveGlassMotion({ response: 0.001, bounce: 9, elasticity: -5 }), {
      preset: "snappy",
      response: 0.2,
      bounce: 0.45,
      elasticity: 0,
    });
    assert.equal(resolveGlassMotion({ preset: "wobbly" }).preset, "snappy");
  });

  test("core motion and material resolvers sanitize NaN and Infinity without propagating NaN", () => {
    const cfg = resolveGlassConfig({
      refraction: NaN,
      dispersion: Infinity,
      frost: NaN,
      motion: { response: NaN, bounce: NaN, elasticity: NaN },
      optics: {
        ior: NaN,
        bezel: NaN,
        thickness: NaN,
        bodyOpacity: NaN,
        lightAngle: NaN,
        specular: NaN,
        backBounce: NaN,
        shadowStrength: NaN,
      },
    });
    for (const [k, v] of [
      ["strength", cfg.strength],
      ["loupeDispersion", cfg.loupeDispersion],
      ["blur", cfg.blur],
      ["ior", cfg.ior],
      ["bezel", cfg.bezel],
      ["thickness", cfg.thickness],
      ["tintAlpha", cfg.tintAlpha],
      ["lightAngleDeg", cfg.lightAngleDeg],
      ["highlightAlpha", cfg.highlightColor.a],
      ["backBounce", cfg.backBounce],
      ["shadowAlpha", cfg.shadowAlpha],
      ["motion.response", cfg.motion.response],
      ["motion.bounce", cfg.motion.bounce],
      ["motion.elasticity", cfg.motion.elasticity],
    ]) {
      assert.ok(Number.isFinite(v), `resolveGlassConfig(NaN) leaked non-finite ${k}: ${v}`);
    }
  });
}

{
  const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const presets = read("../src/core/presets.ts");

  function interfaceKeys(source, name) {
    const body = source.match(new RegExp(`export interface ${name} \\{([\\s\\S]*?)\\n\\}`))?.[1];
    assert.ok(body, `${name} not found`);
    return [...body.matchAll(/^\s+readonly (\w+)\??:/gm)].map((m) => m[1]);
  }

  const MOVED = {
    bezel: 26,
    thickness: 38,
    ior: 1.8,
    minJacobian: 0.55,
    barDispersion: 1,
    loupeBezel: 28,
    loupeThickness: 38,
    loupeStrength: 0.3,
    saturate: 2,
    brightness: 1.35,
    contrast: 1.4,
    tintColor: "#ff2d55",
    bodyOpacity: 0.5,
    rimAlphaMin: 0.5,
    lightAngle: -35,
    lightLift: 1.5,
    lightExponent: 6,
    specular: 0,
    backBounce: 0,
    shadeAlpha: 0.5,
    edgeRingAlpha: 0.4,
    edgeRingLight: true,
    shadowStrength: 0.25,
    foreground: "dark",
    activePill: "solid",
    pressCompression: false,
  };
  const READ_FROM_CONFIG = {
    barDispersion: "dispersion",
    tintColor: "tintColor",
    bodyOpacity: "tintAlpha",
    foreground: "foreground",
    activePill: "activePill",
    pressCompression: "pressCompression",
  };

  test("a variant's defaults leave the material exactly as the engine draws it", () => {
    for (const variant of Object.keys(GLASS_VARIANTS)) {
      const look = resolveLook(resolveGlassConfig({ variant }));
      assert.deepEqual({ ...look, minJacobian: 0 }, { ...NEUTRAL_LOOK, minJacobian: 0 }, variant);
    }
    assert.deepEqual(resolveLook(resolveGlassConfig({ optics: { lightAngle: -90, bezel: 16 } })), NEUTRAL_LOOK);
  });

  test("every optics key changes what the engine gets, and going back to the default undoes it", () => {
    assert.deepEqual(Object.keys(MOVED).sort(), interfaceKeys(presets, "GlassOpticsOverride").sort());
    const base = resolveGlassConfig();
    for (const [key, value] of Object.entries(MOVED)) {
      const config = resolveGlassConfig({ optics: { [key]: value } });
      const field = READ_FROM_CONFIG[key];
      if (field) assert.notDeepEqual(config[field], base[field], key);
      else assert.notDeepEqual(resolveLook(config), NEUTRAL_LOOK, key);
    }
  });

  test("every bezel curve gives a look of its own", () => {
    const looks = ["circle", "c2squircle", "squircle"].map((shapeProfile) =>
      String(resolveLook(resolveGlassConfig({ shapeProfile })).style),
    );
    assert.equal(new Set(looks).size, 3);
  });

  test("every resolved config field is read outside presets.ts", () => {
    const files = (dir) =>
      readdirSync(new URL(dir, import.meta.url), { withFileTypes: true }).flatMap((entry) => {
        if (entry.isDirectory()) return files(`${dir}${entry.name}/`);
        return /\.tsx?$/.test(entry.name) && entry.name !== "presets.ts" ? [read(`${dir}${entry.name}`)] : [];
      });
    const source = files("../src/").join("\n");
    const unread = interfaceKeys(presets, "ResolvedGlassConfig").filter(
      (key) => !new RegExp(`[cC]onfig\\.${key}\\b|\\b${key}\\b[^}\\n]*\\} = config;`).test(source),
    );
    assert.deepEqual(unread, []);
  });

  test("motion: response sets the pace, bounce the overshoot, and the presets differ", () => {
    const feel = (motion) => springFeel(resolveGlassMotion(motion));
    const loose = new AnalyticalSpringSpec(0.7, 0.4);
    const tight = new AnalyticalSpringSpec(1, 0.4);

    assert.equal(feel().pace, 1);
    assert.equal(feel().of(loose), loose, "the default feel leaves a spring alone");
    assert.ok(Math.abs(feel({ response: 0.6 }).pace - 1.2) < 1e-9);
    assert.ok(feel({ response: 0.2 }).pace < 1);

    assert.equal(feel({ bounce: 0 }).of(loose).dampingRatio, 1);
    assert.ok(feel({ bounce: 0.4 }).of(loose).dampingRatio < loose.dampingRatio);
    assert.equal(feel({ bounce: 0.4 }).of(tight), tight, "a spring that never overshoots stays that way");

    const presetFeels = Object.keys(GLASS_MOTION_PRESETS).map((preset) => {
      const { pace, elasticity, of } = feel({ preset });
      return `${pace} ${elasticity} ${of.call(feel({ preset }), loose).dampingRatio}`;
    });
    assert.equal(new Set(presetFeels).size, 3);
  });
}

{
  const near = (actual, expected, tolerance, label) => {
    assert.ok(actual, `${label}: did not parse`);
    for (const ch of ["r", "g", "b"]) {
      assert.ok(
        Math.abs(actual[ch] - expected[ch]) <= tolerance,
        `${label}: ${ch} ${actual[ch].toFixed(2)} vs ${expected[ch]}`,
      );
    }
  };

  const RED = { r: 255, g: 0, b: 0 };

  test("every CSS color syntax for sRGB red resolves to sRGB red", () => {
    const reds = [
      "#f00",
      "#ff0000",
      "#FF0000FF",
      "red",
      "rgb(255, 0, 0)",
      "rgb(255 0 0)",
      "rgb(100% 0% 0%)",
      "rgba(255,0,0,1)",
      "hsl(0 100% 50%)",
      "hsl(0, 100%, 50%)",
      "hsl(360deg 100 50)",
      "hsl(1turn 100% 50%)",
      "hwb(0 0% 0%)",
      "lab(54.29 80.8 69.89)",
      "lch(54.29 106.84 40.85)",
      "oklab(0.628 0.2249 0.1258)",
      "oklch(0.628 0.2577 29.23)",
      "oklch(62.8% 0.2577 29.23deg)",
      "color(srgb 1 0 0)",
      "color(srgb-linear 1 0 0)",
      "color(display-p3 0.9175 0.2003 0.1386)",
      "color(a98-rgb 0.8584 0 0)",
      "color(rec2020 0.7919 0.2309 0.0739)",
      "color(xyz-d65 0.4124 0.2126 0.0193)",
      "color(xyz 0.4124 0.2126 0.0193)",
      "color(xyz-d50 0.4361 0.2225 0.0139)",
    ];
    for (const css of reds) near(parseCssColor(css), RED, 2.5, css);
  });

  test("alpha is read from every syntax", () => {
    assert.equal(parseCssColor("rgb(255 0 0 / 50%)").alpha, 0.5);
    assert.equal(parseCssColor("rgba(255, 0, 0, 0.25)").alpha, 0.25);
    assert.equal(parseCssColor("oklch(0.6 0.1 200 / 0.4)").alpha, 0.4);
    assert.equal(parseCssColor("color(display-p3 1 1 1 / 0.3)").alpha, 0.3);
    assert.ok(Math.abs(parseCssColor("#ff000080").alpha - 128 / 255) < 1e-9);
    assert.equal(parseCssColor("transparent").alpha, 0);
    assert.equal(parseCssColor("red").alpha, 1);
  });

  test("wide-gamut colors are gamut mapped into sRGB, keeping hue", () => {
    const p3Red = parseCssColor("color(display-p3 1 0 0)");
    assert.ok(p3Red.r > 250 && p3Red.g < 40 && p3Red.b < 40, JSON.stringify(p3Red));
    const p3Green = parseCssColor("color(display-p3 0 1 0)");
    assert.ok(p3Green.g > 240 && p3Green.r < 60 && p3Green.b < 60, JSON.stringify(p3Green));
    const vivid = parseCssColor("oklch(0.7 0.4 145)");
    for (const ch of ["r", "g", "b"]) assert.ok(vivid[ch] >= 0 && vivid[ch] <= 255);
    assert.ok(vivid.g > vivid.r && vivid.g > vivid.b);
    near(parseCssColor("oklch(1.2 0.3 40)"), { r: 255, g: 255, b: 255 }, 0, "over-white");
    near(parseCssColor("lab(-10 20 20)"), { r: 0, g: 0, b: 0 }, 0, "under-black");
  });

  test("named colors, none, and invalid input", () => {
    near(parseCssColor("rebeccapurple"), { r: 0x66, g: 0x33, b: 0x99 }, 0, "rebeccapurple");
    near(parseCssColor("oklch(0.5 none none)"), parseCssColor("oklch(0.5 0 0)"), 0, "none");
    for (const bad of ["", "nope", "#12", "rgb(1 2)", "oklch(a b c)", "color(foo 1 2 3)", "var(--x)"]) {
      assert.equal(parseCssColor(bad), null, bad);
    }
  });

  test("formatCssColor writes each format and parses back to the same color", () => {
    const starts = { hex: "#", "display-p3": "color(display-p3 " };
    const formats = ["hex", "rgb", "hsl", "hwb", "lab", "lch", "oklab", "oklch", "display-p3"];
    const samples = [
      { r: 14, g: 18, b: 28, alpha: 1 },
      { r: 250, g: 251, b: 254, alpha: 0.5 },
      { r: 200, g: 40, b: 120, alpha: 1 },
    ];
    for (const color of samples) {
      for (const format of formats) {
        const css = formatCssColor(color, format);
        assert.ok(css.startsWith(starts[format] ?? `${format}(`), css);
        const back = parseCssColor(css);
        near(back, color, 0.8, `${format} ${css}`);
        assert.ok(Math.abs(back.alpha - color.alpha) < 0.005, `${css} alpha`);
      }
    }
  });

  test("resolveGlassConfig accepts any CSS tint and scales body opacity by its alpha", () => {
    const solid = resolveGlassConfig({ optics: { tintColor: "#0e121c", bodyOpacity: 0.4 } });
    const oklch = resolveGlassConfig({
      optics: { tintColor: formatCssColor({ r: 14, g: 18, b: 28 }, "oklch"), bodyOpacity: 0.4 },
    });
    near(oklch.tintColor, solid.tintColor, 0.5, "oklch tint");
    assert.equal(solid.tintAlpha, 0.4);

    const half = resolveGlassConfig({ optics: { tintColor: "color(display-p3 0 0 1 / 0.5)", bodyOpacity: 0.4 } });
    assert.ok(Math.abs(half.tintAlpha - 0.2) < 1e-9);
    assert.ok(half.tintColor.b > 200);

    const fallback = resolveGlassConfig({ optics: { tintColor: "not-a-color" } });
    assert.deepEqual(fallback.tintColor, resolveGlassConfig({}).tintColor);
  });
}

{
  const squircleField = (x, y, halfW, halfH, radius) => {
    const { distance, nx, ny } = new Squircle()
      .place({ x: 0, y: 0, width: 2 * halfW, height: 2 * halfH }, radius)
      .sampleAt(x, y);
    return { distance, nx, ny };
  };

  function roundedRectDist(px, py, hw, hh, r) {
    const qx = Math.abs(px) - (hw - r);
    const qy = Math.abs(py) - (hh - r);
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  }

  test("Apple G2 squircle matches capsule SDF on full pills and softens 45 deg corners on cards", () => {
    const pillHalfW = 120;
    const pillHalfH = 28;
    const pillR = 28;
    for (const [px, py] of [
      [0, -pillHalfH],
      [pillHalfW, 0],
      [pillHalfW - pillR + pillR * Math.SQRT1_2, pillR * Math.SQRT1_2],
      [0, 0],
    ]) {
      const sq = squircleField(px, py, pillHalfW, pillHalfH, pillR);
      const circ = roundedRectDist(px, py, pillHalfW, pillHalfH, pillR);
      assert.ok(
        Math.abs(sq.distance - circ) < 0.05,
        `capsule point (${px},${py}): squircle ${sq.distance} vs circle ${circ}`,
      );
    }

    const cardSqTop = squircleField(0, -80, 110, 80, 28);
    assert.ok(Math.abs(cardSqTop.distance) < 1e-4, `top edge distance should be 0, got ${cardSqTop.distance}`);
    assert.ok(Math.abs(cardSqTop.nx) < 1e-4 && Math.abs(cardSqTop.ny + 1) < 1e-4);

    const cornerX = 110 - 28 + 28 * Math.SQRT1_2;
    const cornerY = 80 - 28 + 28 * Math.SQRT1_2;
    const cardCorner = squircleField(cornerX, cornerY, 110, 80, 28);
    assert.ok(
      Math.abs(cardCorner.distance) < 3.0 && cardCorner.distance > -0.5,
      `G2 corner distance should stay smoothly near boundary, got ${cardCorner.distance}`,
    );
  });

  test("shapes run together where they face each other, and not where their sides line up", () => {
    const up = { distance: 0, nx: 0, ny: -1 };
    assert.equal(meet(up, up, 28)[1], 0, "sides that line up stay straight");

    const bar = squircleField(86, 0, 80, 30, 30);
    const button = squircleField(-36, 0, 30, 30, 30);
    const [share, bulge] = meet(bar, button, 28);
    assert.ok(Math.abs(share - 0.5) < 1e-4);
    assert.ok((bar.distance + button.distance) / 2 - bulge < 0, "there is glass between them");
  });

  test("corners keep their shape", () => {
    for (const [halfW, halfH, radius, x, y, distance, nx, ny] of [
      [100, 60, 24, 92, 52, -1.372, 0.707, 0.707],
      [100, 60, 24, -85, -48, -8.406, -0.66, -0.751],
      [100, 60, 24, 99, 40, -0.272, 0.906, 0.424],
      [100, 60, 24, 70, 59, -0.893, 0.184, 0.983],
      [100, 60, 24, 120, 80, 38.226, 0.707, 0.707],
      [63, 31, 31, 60, 8, -1.863, 0.962, 0.275],
      [63, 31, 31, 50, 25, -0.19, 0.584, 0.812],
    ]) {
      const seen = squircleField(x, y, halfW, halfH, radius);
      const want = { distance, nx, ny };
      for (const key in want) {
        assert.ok(Math.abs(seen[key] - want[key]) < 1e-3, `${key} at ${x},${y}: ${seen[key]}, want ${want[key]}`);
      }
    }
  });

  test("a box that is sampled many times gives the same as one that is made for each point", () => {
    const shape = new Squircle().place({ x: 300, y: 200, width: 200, height: 120 }, 24);
    for (const [x, y] of [[0, 0], [100, 0], [0, -60], [92, 52], [-85, -48], [120, 80]]) {
      const { distance, nx, ny } = shape.sampleAt(300 + x, 200 + y);
      assert.deepEqual({ distance, nx, ny }, squircleField(x, y, 100, 60, 24));
      assert.ok(Math.abs(Math.hypot(nx, ny) - 1) < 1e-6, "unit normal");
    }
  });
}
