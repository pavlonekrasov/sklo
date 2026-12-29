import assert from "node:assert/strict";
import test from "node:test";
import { button, pressable } from "./helpers/motion-rig.mjs";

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
