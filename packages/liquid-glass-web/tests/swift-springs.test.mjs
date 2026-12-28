import assert from "node:assert/strict";
import test from "node:test";
import { GLASS_MOTION_PRESETS, resolveGlassMotion } from "../src/core/motion.ts";
import { NEUTRAL_FEEL, springFeel } from "../src/core/look.ts";
import { AnalyticalSpring, AnalyticalSpringSpec } from "../src/core/spring.ts";
import { tabBar } from "./helpers/motion-rig.mjs";

/** SwiftUI's Spring(duration:bounce:) as a stiffness and a damping, with mass 1. */
const springFromDurationBounce = (duration, bounce) => {
  const omega = (2 * Math.PI) / duration;
  return { stiffness: omega ** 2, damping: 2 * (1 - bounce) * omega, mass: 1 };
};

/** developer.apple.com/documentation/swiftui/animation: smooth, snappy and bouncy(duration:extraBounce:). */
const SWIFTUI = { smooth: [0.5, 0], snappy: [0.5, 0.15], bouncy: [0.5, 0.3] };

test("the motion presets are SwiftUI's springs", () => {
  for (const [name, [duration, bounce]] of Object.entries(SWIFTUI)) {
    assert.equal(GLASS_MOTION_PRESETS[name].response, duration, `${name} duration`);
    assert.equal(GLASS_MOTION_PRESETS[name].bounce, bounce, `${name} bounce`);
  }
  assert.equal(springFeel(resolveGlassMotion()).pace, NEUTRAL_FEEL.pace);
});

/** The same spring, integrated in tiny steps from F = -kx - cv. */
function simulate({ stiffness, damping }, velocity, seconds) {
  let [x, v] = [0, velocity];
  const dt = 1e-6;
  for (let t = 0; t < seconds; t += dt) {
    v += (-stiffness * (x - 1) - damping * v) * dt;
    x += v * dt;
  }
  return [x, v];
}

test("our closed form follows the physics of those springs, from rest and from a flick", () => {
  for (const [duration, bounce] of Object.values(SWIFTUI)) {
    for (const velocity of [0, 6, -4]) {
      const spring = new AnalyticalSpring(1e-9, 1e-9);
      spring.target(1, new AnalyticalSpringSpec(1 - bounce, duration));
      spring.velocity = velocity;
      for (let i = 0; i < 12; i++) spring.advance(1 / 60);
      const [x, v] = simulate(springFromDurationBounce(duration, bounce), velocity, 0.2);
      assert.ok(Math.abs(spring.value - x) < 1e-3 && Math.abs(spring.velocity - v) < 1e-2, `${duration}/${bounce} from ${velocity}`);
    }
  }
});

test("a dragged droplet trails the finger no more than SwiftUI's interactiveSpring does", () => {
  const t = tabBar({ width: 700 });
  t.down(90);
  t.run(300);
  const { center } = t.drag(490, 800).at(-1);
  // Steady lag of a spring behind a target moving at v: 2ζ/ω · v, with response 0.15 and damping 0.86.
  const allowed = ((2 * 0.86) / ((2 * Math.PI) / 0.15)) * 500;
  assert.ok(490 - center < allowed + 1, `${(490 - center).toFixed(1)} px behind at 500 px/s, Apple's is ${allowed.toFixed(1)}`);
});
