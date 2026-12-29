import assert from "node:assert/strict";
import test from "node:test";
import { SheetMotion } from "../src/core/sheet.ts";

// A phone: 400 px at half, 800 at full height, and 60 px below the window it is out of sight.
const PHONE = { rests: [400, 800], away: -60, fills: true };
const FRAME = 1 / 60;

function sheet(stage = PHONE) {
  const motion = new SheetMotion();
  motion.setStage(stage);
  return motion;
}

function run(motion, seconds, each) {
  for (let t = 0; t < seconds - 1e-9; t += FRAME) {
    motion.advance(FRAME);
    each?.(motion);
  }
}

test("it comes up from under the window to its first height, and is out of sight before it has stopped", () => {
  const motion = sheet();
  assert.equal(motion.isGone, true);
  motion.go(0);
  assert.equal(motion.rise, -60, "it starts where nobody sees it");
  run(motion, 1.2);
  assert.equal(motion.rise, 400);
  assert.equal(motion.isSettled, true);
  motion.go(-1);
  let gone = 0;
  let frames = 0;
  run(motion, 1, () => {
    frames += 1;
    if (!gone && motion.isGone) gone = frames;
  });
  assert.ok(gone > 0 && gone * FRAME < 0.32, `${gone} frames`);
});

test("below its first height it moves as it is, above it grows", () => {
  const motion = sheet();
  motion.go(0);
  run(motion, 0.1);
  assert.ok(motion.rise < 400);
  assert.equal(motion.height, 400);
  assert.equal(motion.drop, 400 - motion.rise);
  motion.go(1);
  run(motion, 1.2);
  assert.equal(motion.height, 800);
  assert.equal(motion.drop, 0);
});

test("it fills the window only on its way to the full height", () => {
  const motion = sheet();
  motion.go(0);
  run(motion, 1.2);
  assert.equal(motion.fullness, 0);
  motion.go(1);
  let last = 0;
  run(motion, 1.2, () => {
    assert.ok(motion.fullness >= last - 1e-9 || last > 0.97, "never less on the way up");
    last = motion.fullness;
  });
  assert.equal(motion.fullness, 1);
  const only = sheet({ ...PHONE, rests: [800] });
  only.go(0);
  run(only, 0.1);
  assert.equal(only.fullness, 1, "one that is never lower is whole from the start");
  const card = sheet({ ...PHONE, rests: [300], fills: false });
  card.go(0);
  run(card, 1.2);
  assert.equal(card.fullness, 0, "a card never fills the window");
});

test("it stays under the finger, and gives less and less where there is no further to go", () => {
  const motion = sheet();
  motion.go(0);
  run(motion, 1.2);
  motion.grab();
  motion.drag(150);
  assert.equal(motion.rise, 550);
  motion.drag(-100);
  assert.equal(motion.rise, 300);
  motion.drag(500);
  const first = motion.rise - 800;
  motion.drag(600);
  const second = motion.rise - 800 - first;
  assert.ok(first > 20 && first < 60 && second > 0 && second < first, `${first} ${second}`);
  assert.ok(motion.isHeld);
  run(motion, 0.5);
  assert.equal(motion.rise, 800 + first + second, "nothing moves it while it is held");
});

test("let go, it goes to the height that is next, and thrown, to one further", () => {
  const from = (rest, dy, speed) => {
    const motion = sheet();
    motion.go(rest);
    run(motion, 1.2);
    motion.grab();
    motion.drag(dy);
    return motion.release(speed);
  };
  assert.equal(from(0, 90, 0), 0);
  assert.equal(from(0, 230, 0), 1);
  assert.equal(from(0, 40, 900), 1, "a flick up");
  assert.equal(from(1, -40, -900), 0, "a flick down stops at half height");
  assert.equal(from(1, -40, -8000), -1, "a hard one doesn't");
  assert.equal(from(0, -40, -900), -1, "and from there it goes");
  assert.equal(from(0, -150, 0), 0);
  assert.equal(from(0, -230, 0), -1);
  assert.equal(from(1, -300, 900), 1, "the way it was going counts, not where it is");
});

test("it leaves the finger at the finger's speed, and is never seen to jump", () => {
  const motion = sheet();
  motion.go(0);
  run(motion, 1.2);
  motion.grab();
  motion.drag(120);
  motion.release(1500);
  const before = motion.rise;
  motion.advance(0.001);
  assert.ok(Math.abs((motion.rise - before) / 0.001 - 1500) < 60, `${(motion.rise - before) / 0.001} px/s`);
  // Caught on its way, it is where it was.
  run(motion, 0.05);
  const caught = motion.rise;
  motion.grab();
  motion.drag(0);
  assert.equal(motion.rise, caught);
});

test("turned around every few frames it never jumps, and ends where the last one said", () => {
  const motion = sheet();
  let last = motion.rise;
  let worst = 0;
  for (const [rest, frames] of [[0, 5], [-1, 4], [1, 6], [-1, 3], [0, 7], [1, 2], [0, 90]]) {
    motion.go(rest);
    run(motion, frames * FRAME, () => {
      worst = Math.max(worst, Math.abs(motion.rise - last));
      last = motion.rise;
    });
  }
  assert.ok(worst < 130, `${worst} px in one frame`);
  assert.equal(motion.rise, 400);
});

test("with Reduce Motion it fades where it stands, and follows a finger all the same", () => {
  const motion = sheet();
  motion.isReduced = true;
  motion.go(0);
  assert.equal(motion.rise, 400);
  assert.equal(motion.opacity, 0);
  run(motion, 0.1);
  assert.equal(motion.rise, 400);
  assert.ok(motion.opacity > 0 && motion.opacity < 1);
  run(motion, 1);
  assert.equal(motion.opacity, 1);
  motion.grab();
  motion.drag(-100);
  assert.equal(motion.rise, 300);
  assert.equal(motion.release(0), 0);
  run(motion, 1);
  motion.go(-1);
  run(motion, 1);
  assert.equal(motion.rise, 400);
  assert.equal(motion.isGone, true);
});

test("a window that changes takes it along, at rest and on its way", () => {
  const motion = sheet();
  motion.go(1);
  run(motion, 1.2);
  motion.setStage({ ...PHONE, rests: [300, 600] });
  assert.equal(motion.rise, 600, "at rest at once");
  motion.go(0);
  run(motion, 0.05);
  const before = motion.rise;
  motion.setStage({ ...PHONE, rests: [320, 640] });
  assert.ok(Math.abs(motion.rise - before) < 45, "and not in one leap on its way");
  run(motion, 1.2);
  assert.equal(motion.rise, 320);
  // Without the height it was at, it takes the nearest that is left.
  motion.go(1);
  run(motion, 1.2);
  motion.setStage({ ...PHONE, rests: [500] });
  assert.equal(motion.rise, 500);
  assert.equal(motion.at, 0);
});

test("the page dims as far as it has come up", () => {
  const motion = sheet();
  assert.equal(motion.share, 0);
  motion.go(0);
  run(motion, 1.2);
  assert.equal(motion.share, 1);
  motion.grab();
  motion.drag(-200);
  assert.ok(Math.abs(motion.share - 0.5) < 0.1);
});
