import assert from "node:assert/strict";
import test from "node:test";
import "./helpers/motion-rig.mjs";
import { NEUTRAL_FEEL, springFeel } from "../src/core/look.ts";
import { GLASS_MOTION_PRESETS, resolveGlassMotion } from "../src/core/motion.ts";
import { AnalyticalSpring, AnalyticalSpringSpec } from "../src/core/spring.ts";
import { button, pressable, setReducedMotion, slider, tabBar, toggle } from "./helpers/motion-rig.mjs";

{
  const springFromDurationBounce = (duration, bounce) => {
    const omega = (2 * Math.PI) / duration;
    return { stiffness: omega ** 2, damping: 2 * (1 - bounce) * omega, mass: 1 };
  };

  const SWIFTUI = { smooth: [0.5, 0], snappy: [0.5, 0.15], bouncy: [0.5, 0.3] };

  test("the motion presets are SwiftUI's springs", () => {
    for (const [name, [duration, bounce]] of Object.entries(SWIFTUI)) {
      assert.equal(GLASS_MOTION_PRESETS[name].response, duration, `${name} duration`);
      assert.equal(GLASS_MOTION_PRESETS[name].bounce, bounce, `${name} bounce`);
    }
    assert.equal(springFeel(resolveGlassMotion()).pace, NEUTRAL_FEEL.pace);
  });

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
    const allowed = ((2 * 0.86) / ((2 * Math.PI) / 0.15)) * 500;
    assert.ok(490 - center < allowed + 1, `${(490 - center).toFixed(1)} px behind at 500 px/s, Apple's is ${allowed.toFixed(1)}`);
  });
}

{
  const press = (glass) => glass.fire("pointerdown", 60, 22, glass.element);

  test("a press swells as fast on slow frames", () => {
    const swellAfter100ms = (step) => {
      const glass = pressable();
      press(glass);
      glass.run(step, step);
      return glass.run(100, step);
    };
    const smooth = swellAfter100ms(1000 / 120);
    assert.ok(smooth > 1.05);
    const slow = swellAfter100ms(100);
    assert.ok(Math.abs(slow - smooth) < 0.03, `${smooth.toFixed(3)} at 120 fps, ${slow.toFixed(3)} at 10 fps`);
  });

  test("letting go halfway turns the swell around without a jump", () => {
    for (const held of [20, 50, 90]) {
      const glass = pressable();
      press(glass);
      const before = glass.run(held);
      glass.fire("pointerup", 60, 22);
      const after = glass.run(1000 / 120);
      assert.ok(Math.abs(after - before) < 0.03, `after ${held} ms: ${before} -> ${after}`);
    }
  });

  test("a finger that slides off the glass and lifts leaves it as it was", () => {
    const glass = pressable();
    glass.element.style.scale = "0.9";
    press(glass);
    glass.run(80);
    glass.fire("pointermove", 400, 300);
    glass.run(200);
    assert.notEqual(glass.element.style.translate, "");
    glass.fire("pointerup", 400, 300);
    glass.run(3000);
    assert.equal(glass.driver.active, false);
    assert.equal(glass.element.style.scale, "0.9");
    assert.equal(glass.element.style.translate, "");
  });

  test("the light under a finger comes to rest too", () => {
    const glass = pressable();
    press(glass);
    glass.run(50);
    glass.fire("pointermove", 100, 30);
    glass.fire("pointerup", 100, 30);
    glass.run(3000);
    assert.equal(glass.driver.active, false);
    assert.equal(glass.driver.light.amount, 0);
  });

  test("a mouse that moves with its button up has let go, even if nobody heard it", () => {
    const glass = pressable();
    const mouse = (type, x, buttons, target) => glass.fire(type, x, 22, target, { pointerType: "mouse", buttons });
    mouse("pointerdown", 60, 1, glass.element);
    glass.run(200);
    mouse("pointermove", 80, 1);
    assert.ok(glass.run(200) > 1.05, "it swells while the button is held");
    mouse("pointermove", 90, 0);
    glass.run(3000);
    assert.equal(glass.driver.active, false);
    assert.equal(glass.element.style.scale, "");
  });

  test("glass lights up under a finger or a pen, and only swells under a mouse", () => {
    for (const pointerType of ["touch", "pen", "mouse"]) {
      const glass = pressable();
      const fire = (type, x, target) => glass.fire(type, x, 22, target, { pointerType, buttons: 1 });
      fire("pointerdown", 60, glass.element);
      let most = 0;
      for (const x of [60, 70, 90, 110]) {
        fire("pointermove", x);
        assert.ok(glass.run(60) > 1.02, `${pointerType}: it swells`);
        most = Math.max(most, glass.driver.light.amount);
      }
      if (pointerType === "mouse") assert.equal(most, 0);
      else assert.ok(most > 0.1, `${pointerType}: ${most}`);
    }
  });

  test("a second press starts from the beginning, however long after the first", () => {
    const glass = pressable();
    press(glass);
    const first = glass.run(1000 / 120);
    glass.run(100);
    glass.fire("pointerup", 60, 22);
    glass.untilIdle();
    assert.equal(glass.element.style.scale, "", "the inline style is gone as soon as it rests");
    glass.wait(5000);
    press(glass);
    assert.ok(Math.abs(glass.run(1000 / 120) - first) < 0.002, "its first frame is the same as before");
  });

  test("a button that stops answering while it is pressed puts itself back", () => {
    const b = button();
    b.fire("pointerdown", 60);
    assert.ok(b.run(150).at(-1).scale > 1.05, "swells");
    b.set({ interactive: false });
    b.run(50);
    assert.equal(b.element.style.scale, "");
    assert.ok(b.settle() < 1000);
  });

  test("a button without swell still lights up", () => {
    const [plain, still] = [button(), button({ pressCompression: false })].map((b) => {
      b.fire("pointerdown", 60);
      return b.run(150).at(-1);
    });
    assert.ok(Math.abs(still.scale - 1) < 0.002, `scale ${still.scale}`);
    assert.ok(plain.glow > 0.1, `glow ${plain.glow}`);
    assert.equal(still.glow, plain.glow);
  });
}

{
  const near = (actual, expected, tolerance, what) =>
    assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual.toFixed(2)}, want ${expected.toFixed(2)} ± ${tolerance}`);

  const tabAt = (i, { width = 352, count = 4 } = {}) => 4 + ((width - 8) / count) * (i + 0.5);

  test("the droplet stays under the finger", () => {
    const t = tabBar();
    t.down(tabAt(0));
    t.run(300);
    t.drag(tabAt(2), 400);
    t.run(300);
    near(t.see().center, tabAt(2), 0.5, "held still over the third tab");
  });

  test("a drag selects the tab under the finger, however fast it was", () => {
    const t = tabBar();
    t.down(tabAt(0));
    t.run(100);
    t.drag(tabAt(2) - 10, 120);
    t.up();
    t.settle();
    assert.deepEqual(t.calls, [2]);
    near(t.see().center, tabAt(2), 0.1, "pill");
  });

  test("a flick that never leaves its tab goes to the next one", () => {
    for (const [from, by, want] of [[1, 30, 2], [1, -30, 0], [3, 30, 3], [0, -30, 0]]) {
      const t = tabBar({ selected: from });
      t.down(tabAt(from));
      t.run(60);
      t.drag(t.x + by, 40);
      t.up();
      t.settle();
      assert.equal(t.props.selected, want, `flick of ${by} px on tab ${from}`);
    }
  });

  test("a slow nudge that never leaves its tab stays there", () => {
    const t = tabBar({ selected: 1 });
    t.down(tabAt(1));
    t.drag(t.x + 30, 400);
    t.up();
    t.settle();
    assert.deepEqual(t.calls, []);
  });

  test("letting go keeps the droplet's speed", () => {
    const t = tabBar();
    t.down(tabAt(0));
    t.run(200);
    const held = t.drag(tabAt(2), 250);
    const speed = held.at(-1).center - held.at(-2).center;
    t.up();
    const after = t.frame().center - held.at(-1).center;
    assert.ok(after > speed * 0.6 && after < speed * 1.6, `${speed.toFixed(2)} px a frame, then ${after.toFixed(2)}`);
  });

  test("a resize carries a moving droplet along with its tabs", () => {
    const t = tabBar();
    t.set({ selected: 3 });
    t.run(100);
    const before = t.see().center;
    t.resize(360);
    const after = t.frame().center;
    assert.ok(Math.abs(after - before) < 25, `jumped ${before.toFixed(1)} -> ${after.toFixed(1)}`);
    t.settle();
    near(t.see().center, tabAt(3, { width: 360 }), 0.1, "arrives");
  });

  test("a resize during a drag keeps the droplet under the finger", () => {
    const t = tabBar();
    t.down(tabAt(0));
    t.run(100);
    t.drag(tabAt(2), 200);
    t.run(200);
    t.resize(420);
    t.run(300);
    near(t.see().center, t.x, 1.5, "droplet");
    t.up();
    t.settle();
    assert.equal(t.props.selected, 2);
  });

  test("tabs added or removed move the pill to its tab", () => {
    const t = tabBar({ count: 3 });
    for (const count of [4, 5, 2]) {
      t.set({ count });
      t.run(1200);
      near(t.see().center, tabAt(0, { count }), 0.1, `centre with ${count} tabs`);
      near(t.see().width, 344 / count, 0.1, `width with ${count} tabs`);
    }
  });

  test("a tab the parent refuses gives the pill back", () => {
    const t = tabBar({ accept: () => null });
    t.down(tabAt(3));
    t.up();
    t.run(4000);
    near(t.see().center, tabAt(0), 0.1, "pill");
    assert.equal(t.running, false, "and the bar goes idle");
  });

  test("a parent that answers late doesn't make the pill turn back", () => {
    const t = tabBar({ accept: () => null });
    t.down(tabAt(3));
    t.up();
    t.run(700);
    const waiting = t.see().center;
    t.set({ selected: 3 });
    const seen = t.run(1500);
    near(waiting, tabAt(3), 0.5, "while waiting");
    assert.ok(seen.every((s) => Math.abs(s.center - tabAt(3)) < 0.5));
  });

  test("a second finger can't take the droplet away from the first", () => {
    const t = tabBar();
    t.down(tabAt(0));
    t.run(100);
    t.fire("pointerdown", tabAt(3), { pointerId: 2 });
    t.fire("pointerup", tabAt(3), { pointerId: 2 });
    t.x = tabAt(0);
    t.drag(tabAt(1), 200);
    t.up();
    t.settle();
    assert.deepEqual(t.calls, [1]);
  });

  test("Reduce Motion switched on during a drag lets the droplet rest", () => {
    const t = tabBar();
    t.down(tabAt(0));
    t.run(100);
    t.drag(tabAt(2), 150);
    setReducedMotion(true);
    try {
      t.run(50);
      t.up();
      assert.ok(t.settle() < 1000, "still redrawing");
      near(t.see().stretch, 1, 0.001, "stretch");
      near(t.see().squash, 1, 0.001, "squash");
    } finally {
      setReducedMotion(false);
    }
  });

  test("a pill that doesn't lift keeps its shape as it slides", () => {
    for (const pill of ["tint", "solid"]) {
      const t = tabBar({ pill });
      t.down(tabAt(0));
      t.run(200);
      const seen = [...t.drag(tabAt(3), 200), ...t.run(300)];
      const lowest = Math.min(...seen.map((s) => s.squash));
      assert.ok(lowest > 0.99, `"${pill}" was squashed to ${lowest.toFixed(2)} of its height`);
    }
  });

  test("a small droplet bends less than a big one", () => {
    const squashed = (height) => {
      const t = tabBar({ height, count: 3 });
      t.down(tabAt(0, { count: 3 }));
      t.run(250);
      const seen = [...t.drag(tabAt(2, { count: 3 }), 200), ...t.run(300)];
      return 1 - Math.min(...seen.map((s) => s.squash));
    };
    const [small, big] = [squashed(28), squashed(60)];
    assert.ok(big > 0.2, `a 60 px bar bends its droplet by ${big.toFixed(2)}`);
    assert.ok(small < big * 0.6, `28 px bar ${small.toFixed(2)}, 60 px bar ${big.toFixed(2)}`);
  });

  test("300 storms of taps, drags, resizes and outside changes never leave the bar wrong", () => {
    let seed = 1;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    for (let run = 1; run <= 300; run++) {
      seed = run * 7919;
      const t = tabBar();
      let held = false;
      for (let i = 0; i < 40; i++) {
        const dice = random();
        if (!held && dice < 0.45) {
          t.down(random() * t.element.width);
          held = true;
        } else if (held && dice < 0.6) t.move(t.x + (random() - 0.5) * 120);
        else if (held && dice < 0.8) {
          if (random() < 0.8) t.up();
          else t.cancel();
          held = false;
        } else if (dice > 0.97) t.resize(300 + Math.round(random() * 100));
        else if (dice > 0.94) t.set({ selected: Math.floor(random() * 4) });
        else if (dice > 0.91) t.set({ count: 4 + Math.floor(random() * 3) });
        const { stretch, squash } = t.frame(4 + random() * 40);
        assert.ok(stretch > 0.6 && stretch < 1.4 && squash > 0.6 && squash < 1.4, `run ${run}: ${stretch} × ${squash}`);
      }
      if (held) t.up();
      assert.ok(t.settle() < 4000, `run ${run} never goes idle`);
      const { selected, count } = t.props;
      near(t.see().center, tabAt(selected, { width: t.element.width, count }), 0.1, `run ${run}: pill`);
    }
  });

  test("on a right-to-left page the tabs run from the right, and so does everything else", () => {
    const right = (i) => 352 - tabAt(i);
    const t = tabBar({ rtl: true });
    near(t.see().center, right(0), 0.1, "resting on the first tab");
    near(t.see().width, 86, 0.1, "pill width");
    for (const i of [3, 1, 2, 0]) {
      t.down(right(i));
      t.up();
      t.settle();
      near(t.see().center, right(i), 0.1, `tapped tab ${i}`);
    }
    assert.deepEqual(t.calls, [3, 1, 2, 0]);

    t.down(right(0));
    t.run(200);
    t.drag(right(2), 300);
    t.run(300);
    near(t.see().center, right(2), 0.5, "dragged under the finger");
    t.up();
    t.settle();
    assert.equal(t.calls.at(-1), 2);

    t.down(right(2));
    t.run(60);
    t.drag(right(2) - 24, 30);
    t.up();
    assert.equal(t.calls.at(-1), 3, "a flick to the left goes to the tab on the left");
  });

  test("a page that turns around under the bar takes the pill along", () => {
    const t = tabBar({ selected: 1 });
    t.turn(true);
    t.run(20);
    near(t.see().center, 352 - tabAt(1), 0.5, "pill");
    near(t.see().width, 86, 0.1, "pill width");
    assert.ok(Number.isFinite(t.settle()));
  });

  test("a page hidden for a minute mid-slide picks up where it was", () => {
    const t = tabBar();
    t.down(tabAt(3));
    t.up();
    t.run(60);
    const before = t.see().center;
    const back = t.frame(60_000).center;
    assert.ok(back > before && back < tabAt(3) - 5, `still on its way: ${before.toFixed(0)} -> ${back.toFixed(0)}`);
    assert.ok(Number.isFinite(t.settle()));
    near(t.see().center, tabAt(3), 0.1, "pill");
  });

  test("switching the theme mid-slide changes the ink, not the motion", () => {
    const slide = (switched) => {
      const t = tabBar({ foreground: "light" });
      t.down(tabAt(3));
      t.up();
      t.run(60);
      if (switched) t.set({ foreground: "dark" });
      return t.run(400).map((s) => s.center);
    };
    assert.deepEqual(slide(true), slide(false));
  });

  test("a tab lights up under the mouse, and again when the mouse comes back to it", () => {
    const t = tabBar();
    const mouse = { pointerType: "mouse" };
    for (const visit of ["first", "second"]) {
      t.fire("pointermove", tabAt(2), mouse);
      t.run(400);
      near(t.see().lit, 1, 0.02, `${visit} visit`);
      t.fire("pointerleave", tabAt(2), mouse);
      t.settle();
      near(t.see().lit, 0, 0.02, `after the ${visit}`);
    }
  });

  test("a mouse that returns while the light fades brings it back from there", () => {
    const t = tabBar();
    const mouse = { pointerType: "mouse" };
    t.fire("pointermove", tabAt(2), mouse);
    t.run(400);
    t.fire("pointerleave", tabAt(2), mouse);
    const faded = t.run(60).at(-1).lit;
    assert.ok(faded > 0.05 && faded < 0.95, `half faded: ${faded.toFixed(2)}`);
    t.fire("pointermove", tabAt(2) + 1, mouse);
    assert.ok(t.frame().lit > faded - 0.1, `no jump: ${faded.toFixed(2)} -> ${t.see().lit.toFixed(2)}`);
    t.run(400);
    near(t.see().lit, 1, 0.02, "lit again");
  });

  test("the tab a drag starts on goes dark at once, and the one it ends on lights up", () => {
    const t = tabBar();
    const mouse = { pointerType: "mouse" };
    t.fire("pointermove", tabAt(0), mouse);
    t.run(400);
    near(t.see().lit, 1, 0.02, "under the mouse");
    t.fire("pointerdown", tabAt(0), mouse);
    for (const x of [tabAt(1), tabAt(2)]) {
      t.fire("pointermove", x, mouse);
      t.run(300);
    }
    near(t.see().lit, 0, 0.02, "while the droplet is dragged");
    t.fire("pointerup", tabAt(2), mouse);
    t.fire("lostpointercapture", tabAt(2), mouse);
    t.run(400);
    near(t.see().lit, 1, 0.02, "let go");
    assert.equal(t.see().hovered, 2, "the tab under the mouse, not the one it came from");
  });

  test("a drag that ends off the bar leaves no tab lit", () => {
    const t = tabBar();
    const mouse = { pointerType: "mouse" };
    t.fire("pointermove", tabAt(0), mouse);
    t.run(400);
    t.fire("pointerdown", tabAt(0), mouse);
    t.fire("pointermove", tabAt(2), { ...mouse, clientY: 0 });
    t.run(100);
    t.fire("pointerup", tabAt(2), { ...mouse, clientY: 0 });
    t.fire("lostpointercapture", tabAt(2), { ...mouse, clientY: 0 });
    t.settle();
    near(t.see().lit, 0, 0.02, "lit");
  });

  test("the bar lights up under a finger that drags the droplet, not under a mouse", () => {
    for (const pointerType of ["touch", "mouse"]) {
      const t = tabBar();
      t.fire("pointerdown", tabAt(0), { pointerType });
      const seen = t.run(150);
      t.fire("pointermove", tabAt(2), { pointerType });
      seen.push(...t.run(150));
      const [glow, lift] = [Math.max(...seen.map((s) => s.glow)), Math.max(...seen.map((s) => s.lift))];
      assert.ok(lift > 0.9, `${pointerType}: the droplet lifts, ${lift}`);
      if (pointerType === "mouse") assert.equal(glow, 0);
      else assert.ok(glow > 0.9, `touch: ${glow}`);
    }
  });

  test("a finger lights up no tab, during a drag or after it", () => {
    const t = tabBar();
    t.down(tabAt(0));
    t.drag(tabAt(2), 200);
    t.up();
    assert.ok(t.run(600).every((s) => s.lit === 0));
  });
}

{
  const { MenuMorph } = await import("../src/engine/layers/menuMotion.ts");
  const { RowMark } = await import("../src/core/mark.ts");
  const { Box } = await import("../src/engine/primitives.ts");
  const { SpringFeel } = await import("../src/core/look.ts");
  const { GLASS_MOTION_PRESETS } = await import("../src/core/motion.ts");

  const TRIGGER = [400, 100, 520, 144];
  const PANEL = [360, 160, 580, 360];
  const rect = ([l, t, r, b], dx = 0) => Box.ofEdges(l + dx, t, r + dx, b);
  const openMenu = () => {
    const m = new MenuMorph();
    m.start(rect(TRIGGER), rect(PANEL), 28, 1);
    m.turn(true);
    return m;
  };
  const edges = ({ pose: { panel: b } }) => [b.left, b.top, b.right, b.bottom];
  const run = (m, ms) => {
    let done = false;
    for (let t = 0; t < ms; t += 1000 / 120) done = m.advance(1 / 120);
    return done;
  };
  const near = (actual, expected, what) =>
    assert.ok(Math.abs(actual - expected) < 0.5, `${what}: ${actual.toFixed(1)}, want ${expected}`);

  test("an open menu's glass goes where its panel goes", () => {
    const m = openMenu();
    assert.equal(run(m, 2500), true);
    m.follow(rect(TRIGGER, 80), rect([360, 160, 640, 460], 80), 28);
    const { panel } = m.pose;
    near(panel.left, 440, "left");
    near(panel.right, 720, "right");
    near(panel.bottom, 460, "bottom, after a row was added");
  });

  test("a panel that moves while it opens is met where it is now", () => {
    const m = openMenu();
    run(m, 90);
    const { left } = m.pose.panel;
    m.follow(rect(TRIGGER, 30), rect(PANEL, 30), 28);
    assert.ok(Math.abs(m.pose.panel.left - left) < 20, "without a jump");
    run(m, 2500);
    near(m.pose.panel.left, 390, "left");
  });

  test("closing and reopening at any moment never jumps, and ends as asked", () => {
    for (const open of [true, false]) {
      for (const at of [10, 40, 90, 180, 300, 450]) {
        const m = openMenu();
        if (!open) {
          run(m, 2500);
          m.turn(false);
        }
        run(m, at);
        const before = edges(m);
        m.advance(1 / 120);
        const now = edges(m);
        m.turn(!open);
        m.advance(1 / 120);
        const jerk = Math.max(...edges(m).map((v, i) => Math.abs(v - now[i] - (now[i] - before[i]))));
        assert.ok(jerk < 8, `${open ? "closed" : "reopened"} at ${at} ms: ${jerk.toFixed(1)} px off its course in a frame`);
        assert.equal(run(m, 3000), true);
        if (!open) near(m.pose.panel.left, PANEL[0], "reopened");
        else assert.ok(m.pose.progress < 0.02 && m.pose.triggerAlpha > 0.98, "closed");
      }
    }
  });

  test("a closing menu heads for its button from the first frame, and is back in it within 0.4 s", () => {
    const above = [PANEL[0], TRIGGER[1] - 216, PANEL[2], TRIGGER[1] - 16];
    for (const [where, panel] of [["below", PANEL], ["above", above]]) {
      const m = new MenuMorph();
      m.start(rect(TRIGGER), rect(panel), 28, 1);
      m.turn(true);
      run(m, 2500);
      const away = () => Math.abs(m.pose.panel.y - 122);
      const start = away();
      let last = start;
      m.turn(false);
      let ms = 0;
      for (let done = false; !done; ms += 1000 / 60) {
        assert.ok(ms < 1000, "never closed");
        done = m.advance(1 / 60);
        if (ms < 200) assert.ok(away() < last, `${where}: ${(away() - last).toFixed(1)} px the wrong way after ${Math.round(ms)} ms`);
        if (ms > 40 && ms < 60) assert.ok(start - away() > 12, `${where}: only ${(start - away()).toFixed(1)} px on its way after 50 ms`);
        last = away();
      }
      assert.ok(ms <= 400, `${where}: back after ${Math.round(ms)} ms`);
    }
  });

  test("a closing menu is out of sight as soon as its panel is inside its button, well before it settles", () => {
    for (const reduced of [false, true]) {
      const m = openMenu();
      run(m, 2500);
      assert.equal(m.outOfSight, false, "open");
      m.turn(false, reduced);
      let ms = 0;
      while (!m.outOfSight && ms < 1000) {
        m.advance(1 / 120);
        ms += 1000 / 120;
      }
      const { panel, progress } = m.pose;
      const [l, t, r, b] = TRIGGER;
      const inside = panel.left >= l - 0.5 && panel.top >= t - 0.5 && panel.right <= r + 0.5 && panel.bottom <= b + 0.5;
      assert.ok(reduced || inside, "nothing of it shows past the button");
      assert.ok(progress < 0.02, `it has faded: ${progress}`);
      assert.ok(ms < 280, `after ${ms.toFixed(0)} ms`);
      m.turn(true, reduced);
      assert.equal(m.outOfSight, false, "opened again");
    }
  });

  test("a menu toggled 40 times in a second still closes", () => {
    const m = openMenu();
    for (let i = 0; i < 40; i++) {
      run(m, 25);
      m.turn(i % 2 === 0);
    }
    m.turn(false);
    assert.equal(run(m, 1500), true);
  });

  function* film(m = openMenu()) {
    for (const open of [true, false]) {
      if (!open) m.turn(false);
      for (let frame = 0; frame < 90; frame++) {
        m.advance(1 / 60);
        yield [`${open ? "open" : "close"} ${frame + 1}`, m.pose];
      }
    }
  }

  test("a menu comes out of its button along all of its edge, and goes back like that, not as a bump in the middle", () => {
    const [l, t, r, b] = TRIGGER;
    const sides = {
      below: PANEL,
      above: [PANEL[0], t - 216, PANEL[2], t - 16],
      "below a wide button": [430, 160, 500, 360],
    };
    for (const [where, panel] of Object.entries(sides)) {
      const m = new MenuMorph();
      m.start(rect(TRIGGER), rect(panel), 28, 1);
      m.turn(true);
      for (const [frame, { panel: glass }] of film(m)) {
        const out = Math.max(l - glass.left, t - glass.top, glass.right - r, glass.bottom - b);
        if (out < 0.5 || out > b - t) continue;
        const short = Math.max(glass.left - Math.max(l, panel[0]), Math.min(r, panel[2]) - glass.right);
        assert.ok(short < (b - t) / 4, `${where}, ${frame}: ${short.toFixed(1)} px short of the button's edge`);
      }
    }
  });

  test("the neck between a menu and its button thins as they part, and has let go when the panel is clear", () => {
    let thinned = 0;
    for (const [frame, { panel, trigger, neck }] of film()) {
      const gap = panel.top - trigger.bottom;
      if (gap >= 12) assert.equal(neck, 0, `${frame}: ${gap.toFixed(1)} px apart`);
      else if (gap > 0) thinned += neck < 20 * (1 - gap / 12) + 1e-6 ? 1 : 0;
    }
    assert.ok(thinned > 1, "on its way it thins");
  });

  test("the glass under a button that has none comes and goes with the panel, never all in one frame", () => {
    for (const at of [100, 250, 2500]) {
      const m = openMenu();
      assert.equal(m.pose.under, 0, "none while closed");
      let before = 0;
      let most = 0;
      const see = (what) => {
        const { under, panel, trigger } = m.pose;
        assert.ok(Math.abs(under - before) < 0.7, `${what}: ${before.toFixed(2)} to ${under.toFixed(2)}`);
        if (panel.top - trigger.bottom >= 12) assert.equal(under, 0, `${what}: the panel is clear of it`);
        [before, most] = [under, Math.max(most, under)];
      };
      for (let t = 0; t < at; t += 1000 / 60) see(`open ${t.toFixed(0)} ms`, m.advance(1 / 60));
      m.turn(false);
      for (let t = 0; t < 1500; t += 1000 / 60) see(`closed at ${at}, ${t.toFixed(0)} ms`, m.advance(1 / 60));
      assert.ok(most > 0.95, "all of it in between");
      assert.equal(m.pose.under, 0, "none once closed");
    }
  });

  test("a menu comes out of a long bar beside where it opens, and not out of the middle of it", () => {
    const m = new MenuMorph();
    const bar = [100, 100, 900, 144];
    const panel = [660, 160, 880, 360];
    m.start(rect(bar), rect(panel), 28, 1);
    for (const open of [true, false]) {
      m.turn(open);
      for (let frame = 1; frame <= 40; frame++) {
        m.advance(1 / 60);
        const { panel: b, trigger } = m.pose;
        assert.deepEqual([trigger.left, trigger.right], [100, 900], "it is one piece with all of the bar");
        assert.ok(b.left > panel[0] - 12 && b.right < panel[2] + 12, `${open ? "open" : "close"} ${frame}: ${b.left.toFixed(0)}..${b.right.toFixed(0)}`);
      }
      run(m, 2500);
    }
  });

  test("a menu comes out of a round button as a drop, and not out of its sides first", () => {
    const disc = Box.ofEdges(16, 16, 60, 60);
    const m = new MenuMorph();
    m.start(disc, Box.ofEdges(12, 76, 332, 716), 28, 1);
    m.turn(true);
    for (const [frame, { panel }] of film(m)) {
      const down = panel.bottom - disc.bottom;
      const aside = Math.max(disc.left - panel.left, panel.right - disc.right);
      if (down < 30) assert.ok(aside < Math.max(down, 0.5), `${frame}: ${aside.toFixed(1)} px aside, ${down.toFixed(1)} px down`);
    }
  });

  test("the glass never shows past the button that it pours out of, which stays where it is", () => {
    const button = rect(TRIGGER);
    for (const [frame, { trigger }] of film()) assert.deepEqual({ ...trigger }, { ...button }, frame);
  });

  test("a menu never comes out on the far side of its button", () => {
    const round = [400, 100, 444, 144];
    for (const [where, trigger, panel] of [
      ["below", TRIGGER, PANEL],
      ["above", TRIGGER, [360, -116, 580, 84]],
      ["below a round button", round, [400, 152, 620, 452]],
      ["above a round button", round, [224, -208, 444, 92]],
      ["a tall one, above", TRIGGER, [340, -396, 580, 84]],
    ]) {
      const m = new MenuMorph();
      m.start(rect(trigger), rect(panel), 28, 1);
      m.turn(true);
      for (const [frame, { panel: glass }] of film(m)) {
        const past = panel[1] > trigger[1] ? trigger[1] - glass.top : glass.bottom - trigger[3];
        assert.ok(past < 0.5, `${where}, ${frame}: ${past.toFixed(1)} px out of the other side`);
      }
    }
  });

  test("a closing menu goes back to its button as that is now, not as large as the press had made it", () => {
    const button = rect(TRIGGER);
    const m = openMenu();
    run(m, 2500);
    for (let frame = 0; frame < 60; frame++) {
      const swell = 1 + 0.1 * Math.exp(-frame / 5) * Math.cos(frame / 5);
      const now = new Box(button.x, button.y, button.width * swell, button.height * swell);
      m.follow(now, rect(PANEL), 28);
      if (frame === 0) m.turn(false);
      const done = m.advance(1 / 60);
      assert.deepEqual({ ...m.pose.trigger }, { ...now }, `frame ${frame + 1}`);
      if (!done) continue;
      const { panel } = m.pose;
      assert.ok(panel.width <= now.width && panel.height <= now.height, "and it ends inside the button");
      return;
    }
    assert.fail("never closed");
  });

  test("the rim of a menu on the move bends its rows without folding them", () => {
    for (const [frame, { lens, bend }] of film()) {
      assert.ok(bend >= 0, "bend");
      const seen = (depth) => depth + bend * (1 - Math.sqrt(1 - (1 - Math.min(depth / lens, 1)) ** 2));
      let fold = 0;
      for (let depth = 0.1; depth < lens; depth += 0.1) if (seen(depth) < seen(depth - 0.1)) fold = depth;
      assert.ok(fold < 2.5, `${frame}: the outer ${fold.toFixed(1)} px are mirrored`);
    }
  });

  test("a menu on the move is a round drop, without points where its corners meet", () => {
    for (const [frame, { panel, radius }] of film()) {
      const over = radius - Math.min(panel.width, panel.height) / 2;
      assert.ok(over < 1e-6, `${frame}: its corners are ${over.toFixed(1)} px too round for it`);
    }
  });

  test("a menu on the move, round as it is, doesn't cut off the text of its rows", () => {
    const [width, height] = [PANEL[2] - PANEL[0], PANEL[3] - PANEL[1]];
    let round = 0;
    for (const [frame, { panel, radius, zoom }] of film()) {
      const x = (panel.width / 2) * (1 - 40 / width) * zoom;
      const y = (panel.height / 2) * (1 - 37 / height) * zoom;
      const [cx, cy] = [panel.width / 2 - radius, panel.height / 2 - radius];
      const outside = x > cx && y > cy ? Math.hypot(x - cx, y - cy) - radius : Math.max(x - panel.width / 2, y - panel.height / 2);
      const room = (-outside * width) / panel.width;
      assert.ok(room > 8, `${frame}: the text has ${room.toFixed(1)} px of room`);
      round = Math.max(round, radius / Math.min(panel.width, panel.height));
      if (frame === "open 90") assert.equal(zoom, 1, "at rest the text has its own size");
    }
    assert.ok(round > 0.4, "it is round on the way");
  });

  const ROW = 38;
  const markAt = (top, feel) => {
    const mark = new RowMark(8, 7);
    if (feel) mark.feel = feel;
    mark.goTo({ top, height: ROW });
    mark.advance(2);
    return mark;
  };
  const watch = (mark, frames, fps = 120) =>
    Array.from({ length: frames }, () => {
      mark.advance(1 / fps);
      const { top, bottom, inset } = mark.shape;
      return { top, bottom, inset, height: bottom - top };
    });

  test("a panel as tall as the window springs like a small one, and never runs off the window", () => {
    const [width, height] = [390, 780];
    const farthest = (trigger, panel, motion, setUp = () => {}) => {
      const m = new MenuMorph();
      m.feel = new SpringFeel(GLASS_MOTION_PRESETS[motion]);
      setUp(m);
      m.start(rect(trigger), rect(panel), 28, 1);
      m.turn(true);
      let [grown, there] = [0, 0];
      const out = [Infinity, Infinity, Infinity, Infinity];
      for (let i = 1; i <= 120; i++) {
        m.advance(1 / 120);
        const [left, top, right, bottom] = edges(m);
        grown = Math.max(grown, bottom - panel[3], right - panel[2]);
        if (!there && bottom - top > 0.97 * (panel[3] - panel[1])) there = (i * 1000) / 120;
        [left, top, width - right, height - bottom].forEach((room, side) => (out[side] = Math.min(out[side], room)));
      }
      return { grown, there, out: Math.min(...out) };
    };
    const tall = (m) => (m.fillsWindow = true);
    const menu = farthest([133, 200, 177, 244], [70, 252, 240, 402], "snappy");
    for (const [where, trigger, panel] of [
      ["under its button", [20, 16, 64, 60], [20, 68, 284, 764]],
      ["beside its button", [173, 434, 217, 478], [12, 12, 276, 764]],
      ["on the right", [326, 16, 370, 60], [114, 68, 378, 764]],
    ]) {
      const bar = farthest(trigger, panel, "snappy", tall);
      assert.ok(bar.there < menu.there + 40, `${where}: there after ${bar.there} ms, a menu after ${menu.there}`);
      assert.ok(bar.grown > 3, `${where}: it swings ${bar.grown.toFixed(1)} px past its place`);
      for (const motion of ["snappy", "bouncy"]) {
        const { out } = farthest(trigger, panel, motion, tall);
        assert.ok(out > 0, `${where}, ${motion}: ${out.toFixed(1)} px to the edge of the window`);
      }
    }
  });

  test("the mark behind a row stretches on its way to another, and springs back into shape", () => {
    for (const way of [40, -40, 91, -400]) {
      const mark = markAt(500);
      const still = mark.shape;
      mark.goTo({ top: 500 + way, height: ROW });
      const seen = watch(mark, 90);
      const longest = seen.reduce((a, b) => (b.height > a.height ? b : a));
      assert.ok(longest.height > ROW + 12 && longest.height < ROW * 1.75, `${way} px: ${longest.height.toFixed(1)} high`);
      assert.ok(longest.inset > still.inset + 3, "and slimmer while it is longer");
      assert.ok(Math.min(...seen.map((s) => s.height)) < ROW - 1.5, "it lands a little short");
      const front = seen.findIndex((s) => (way > 0 ? s.bottom - (500 + way + ROW) > -2 : s.top - (500 + way) < 2));
      assert.ok(front >= 0 && front < 14, `its front is there after ${front} frames of 120 a second`);
      assert.ok(mark.isSettled);
      assert.deepEqual(mark.shape, { top: 500 + way, bottom: 500 + way + ROW, inset: still.inset });
    }
  });

  test("a mark sent elsewhere at any moment never jumps or turns inside out", () => {
    for (const first of [40, 91, 400]) {
      for (const second of [-400, -40, 0, 40]) {
        for (let cut = 1; cut < 40; cut++) {
          const mark = markAt(500);
          const seen = [];
          for (const [to, frames] of [[first, cut], [second, 7], [first, 60]]) {
            const before = mark.shape;
            mark.goTo({ top: 500 + to, height: ROW });
            assert.deepEqual(mark.shape, before);
            seen.push(before, ...watch(mark, 4 * frames, 480));
          }
          const fastest = 0.06 * (Math.abs(first) + Math.abs(first - second));
          for (const [i, { top, bottom, inset }] of seen.entries()) {
            const height = bottom - top;
            assert.ok(height > ROW * 0.6 && height < ROW * 1.75, `${first}, then ${second} after ${cut}: ${height.toFixed(1)} high`);
            assert.ok(inset > 0 && inset < 16);
            if (i === 0) continue;
            const moved = Math.max(Math.abs(top - seen[i - 1].top), Math.abs(bottom - seen[i - 1].bottom));
            assert.ok(moved < fastest, `${first}, then ${second} after ${cut}: an edge jumps ${moved.toFixed(1)} px`);
          }
        }
      }
    }
  });

  test("a mark keeps its shape with reduced motion or no elasticity, and comes up in place", () => {
    const rigid = new SpringFeel({ ...GLASS_MOTION_PRESETS.snappy, elasticity: 0 });
    for (const [feel, stiff] of [[undefined, true], [rigid, false]]) {
      const mark = markAt(500, feel);
      mark.goTo({ top: 591, height: ROW }, stiff);
      for (const { height } of watch(mark, 60)) assert.ok(Math.abs(height - ROW) < 0.3, `${height.toFixed(2)} high`);
    }
    const mark = markAt(500);
    mark.goTo(null);
    watch(mark, 60);
    mark.goTo({ top: 591, height: ROW });
    assert.equal(mark.shape.top, 591);
  });

  test("a mark that still shows as it fades goes on from where it is", () => {
    const mark = markAt(500);
    mark.goTo(null);
    watch(mark, 4);
    assert.ok(mark.opacity > 0.4 && mark.opacity < 0.95);
    mark.goTo({ top: 591, height: ROW });
    assert.equal(mark.shape.top, 500);
    watch(mark, 90);
    assert.deepEqual([mark.shape.top, mark.shape.bottom, mark.opacity], [591, 591 + ROW, 1]);
  });

  test("a mark between rows of different sizes takes on the size of the next without a jump", () => {
    for (const [from, to] of [[[0, 120], [122, 50]], [[122, 50], [0, 120]], [[0, 40], [300, 160]]]) {
      const mark = new RowMark(0, 2);
      mark.goTo({ top: from[0], height: from[1] });
      mark.advance(2);
      let before = mark.shape;
      mark.goTo({ top: to[0], height: to[1] });
      assert.deepEqual(mark.shape, before);
      for (const now of watch(mark, 480, 480)) {
        const moved = Math.max(Math.abs(now.top - before.top), Math.abs(now.bottom - before.bottom));
        assert.ok(moved < 0.06 * Math.abs(to[0] + to[1] - from[0] - from[1]) + 3, `${from} to ${to}: an edge jumps ${moved.toFixed(1)} px`);
        assert.ok(now.height > Math.min(from[1], to[1]) * 0.6, `${from} to ${to}: ${now.height.toFixed(1)} long`);
        before = now;
      }
      assert.deepEqual(mark.shape, { top: to[0], bottom: to[0] + to[1], inset: 0 });
    }
  });
}

{
  const near = (actual, expected, tolerance, what) =>
    assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: ${actual.toFixed(2)}, want ${expected.toFixed(2)} ± ${tolerance}`);

  const grab = (s) => {
    s.down(s.see().x);
    s.run(500);
  };

  test("the thumb moves as far as the finger", () => {
    for (const width of [120, 156, 320]) {
      const s = slider({ width });
      grab(s);
      const from = s.see().x;
      const [start, value] = [s.x, s.props.value];
      assert.equal(value, 50, "picking the thumb up doesn't change the value");
      s.drag(start + 30, 300);
      near(s.see().x - from, 30, 0.5, `${width} px slider, finger +30`);
    }
  });

  test("a tap brings the thumb under the finger", () => {
    for (const x of [30, 78, 120]) {
      const s = slider();
      s.down(x);
      s.run(600);
      near(s.see().x, x, 0.5, `tap at ${x}`);
    }
  });

  test("a drag that starts off the thumb catches up and then keeps up", () => {
    const s = slider({ width: 400, value: 10 });
    s.down(200);
    s.run(300);
    s.drag(300, 200);
    near(s.see().x, 300, 1, "thumb under a finger moving at 500 px/s");
  });

  test("letting go of a moving thumb keeps its speed", () => {
    const s = slider({ width: 400, value: 20 });
    grab(s);
    const held = s.drag(s.x + 80, 160);
    const speed = held.at(-1).x - held.at(-2).x;
    s.up();
    const after = s.frame().x - held.at(-1).x;
    assert.ok(after > speed * 0.6, `moved ${speed.toFixed(2)} px a frame, then ${after.toFixed(2)} on release`);
  });

  test("a flick coasts on, and the value it lands on is reported at once", () => {
    const s = slider({ width: 400, value: 20 });
    grab(s);
    s.drag(s.x + 60, 80);
    const released = s.props.value;
    s.up();
    const landing = s.props.value;
    assert.ok(landing > released + 5, `released at ${released.toFixed(1)}, lands at ${landing.toFixed(1)}`);
    const seen = s.run(1500);
    assert.equal(s.props.value, landing, "the value doesn't drift while the thumb coasts");
    for (let i = 1; i < seen.length; i++) assert.ok(seen[i].x >= seen[i - 1].x - 0.6, "coasts forward, without turning back");
  });

  test("a careful release stays exactly where it was let go", () => {
    const s = slider({ width: 400, value: 20 });
    grab(s);
    s.drag(s.x + 60, 800);
    s.run(150);
    const { value } = s.props;
    s.up();
    s.settle();
    assert.equal(s.props.value, value);
  });

  test("a flick into the end stretches the track, and settles", () => {
    const s = slider({ width: 200, value: 70 });
    grab(s);
    s.drag(s.x + 40, 40);
    s.up();
    assert.equal(s.props.value, 100);
    const widest = Math.max(...s.run(400).map((p) => p.trackWidth));
    assert.ok(widest > 201, `the track reached ${widest.toFixed(1)} px`);
    assert.ok(s.settle() < 2000);
    near(s.see().trackWidth, 200, 0.05, "track at rest");
  });

  test("the lifted thumb stretches while it moves", () => {
    const s = slider({ width: 400 });
    grab(s);
    const still = s.see();
    const moving = s.drag(s.x + 120, 160).at(-1);
    const ratio = (p) => p.thumbWidth / p.thumbHeight;
    assert.ok(ratio(moving) > ratio(still) * 1.05, `${ratio(still).toFixed(3)} still, ${ratio(moving).toFixed(3)} moving`);
    s.run(600);
    near(ratio(s.see()), ratio(still), 0.005, "held still again");
  });

  test("a value the parent caps is what the thumb goes back to", () => {
    const s = slider({ accept: (v) => ({ value: Math.min(v, 60) }) });
    grab(s);
    s.drag(130, 300);
    s.up();
    s.run(2000);
    near(s.see().progress, 0.6, 0.002, "thumb");
    assert.equal(s.running, false);
  });

  test("a second finger can't take the thumb away from the first", () => {
    const s = slider();
    grab(s);
    s.fire("pointerdown", 20, { pointerId: 2 });
    s.run(200);
    s.fire("pointerup", 20, { pointerId: 2 });
    s.x = 78;
    s.drag(100, 200);
    near(s.see().x, 100, 1, "thumb under the first finger");
  });

  test("Reduce Motion: no coasting and no stretch, but the thumb still follows", () => {
    setReducedMotion(true);
    try {
      const s = slider({ width: 400, value: 20 });
      grab(s);
      const { thumbWidth: still, x } = s.see();
      s.drag(s.x + 60, 80);
      near(s.see().x, x + 60, 0.5, "thumb under the finger");
      near(s.see().thumbWidth, still, 0.01, "thumb width while moving");
      const { value } = s.props;
      s.up();
      s.settle();
      assert.equal(s.props.value, value);
    } finally {
      setReducedMotion(false);
    }
  });
}

{
  test("a short flick flips the switch, either way", () => {
    for (const checked of [false, true]) {
      const s = toggle({ checked });
      s.down(checked ? 42 : 20);
      s.run(60);
      s.drag(s.x + (checked ? -8 : 8), 25);
      s.up();
      s.settle();
      assert.deepEqual(s.calls, [!checked]);
      assert.equal(s.see().at, checked ? 0 : 1);
    }
  });

  test("a slow drag that stops short springs back", () => {
    const s = toggle();
    s.down(20);
    s.drag(28, 300);
    s.run(150);
    s.up();
    s.settle();
    assert.deepEqual(s.calls, []);
    assert.equal(s.see().at, 0);
  });

  test("a switch the parent refuses goes back", () => {
    const s = toggle({ accept: () => null });
    s.down(20);
    s.up();
    s.run(4000);
    assert.equal(s.see().at, 0);
    assert.equal(s.running, false);
  });

  test("five quick taps end where the last one put it", () => {
    const s = toggle();
    for (let i = 0; i < 5; i++) {
      s.down(30);
      s.run(40);
      s.up();
      s.run(60);
    }
    s.settle();
    assert.equal(s.calls.length, 5);
    assert.equal(s.props.checked, true);
    assert.equal(s.see().at, 1);
  });

  test("Reduce Motion switched on during a press lets every control rest", () => {
    for (const create of [slider, toggle, tabBar]) {
      const c = create();
      c.down(20);
      c.run(100);
      c.drag(50, 60);
      setReducedMotion(true);
      try {
        c.up();
        assert.ok(c.settle() < 1500, `${create.name} keeps redrawing`);
        assert.equal(c.see().lift ?? 0, 0);
      } finally {
        setReducedMotion(false);
      }
    }
  });

  test("slow frames don't slow the motion down", () => {
    const after200ms = (create, change, read, step) => {
      const c = create();
      c.set(change);
      c.frame(step);
      return read(c.run(200, step).at(-1));
    };
    for (const [name, create, change, read, range] of [
      ["tab bar", tabBar, { selected: 3 }, (s) => s.center, 258],
      ["switch", toggle, { checked: true }, (s) => s.at, 1],
      ["slider", slider, { value: 100 }, (s) => s.progress, 0.5],
    ]) {
      const smooth = after200ms(create, change, read, 1000 / 120);
      for (const fps of [60, 20, 10]) {
        const slow = after200ms(create, change, read, 1000 / fps);
        const behind = Math.abs(slow - smooth) / range;
        assert.ok(behind < 0.05, `${name} at ${fps} fps is ${(behind * 100).toFixed(0)}% of the way behind`);
      }
    }
  });
}
