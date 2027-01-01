import assert from "node:assert/strict";
import test from "node:test";
import { gaussianTaps, resolveSurfaceOptics, touchLightGain } from "../src/core/material.ts";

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
    if (sigma < 1) continue; // narrower than the texels it is made of
    // A read between two texels is a mix of both, which is where the variance comes from.
    const variance = pairs.reduce((sum, [offset, weight]) => {
      const [low, share] = [Math.floor(offset), offset % 1];
      return sum + 2 * weight * ((1 - share) * low ** 2 + share * (low + 1) ** 2);
    }, 0);
    assert.ok(Math.abs(Math.sqrt(variance) / sigma - 1) < 0.03, `sigma ${sigma}: got ${Math.sqrt(variance)}`);
  }
});
