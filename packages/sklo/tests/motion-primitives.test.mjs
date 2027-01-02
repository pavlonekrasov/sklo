import assert from "node:assert/strict";
import test from "node:test";
import { PointerSpeed, projectFlick } from "../src/core/gesture.ts";
import { SheetMotion } from "../src/core/sheet.ts";
import { Squircle } from "../src/core/squircle.ts";
import { GaussianField } from "../src/engine/gaussianField.ts";
import { MenuJelly, MenuMorph } from "../src/engine/layers/menuMotion.ts";
import { Box } from "../src/engine/primitives.ts";

{
  const move = (from, by, ms, every, rest = 0) => {
    const finger = new PointerSpeed();
    finger.start(from, 0);
    let at = rest;
    for (let t = every; t <= ms + 1e-6; t += every) finger.add(from + (by * t) / ms, (at = rest + t));
    return { finger, at };
  };

  test("a steady finger reads the same speed however often it is sampled", () => {
    for (const every of [4, 8, 16, 33]) {
      const { finger, at } = move(0, 200, 400, every);
      assert.ok(Math.abs(finger.read(at) - 500) < 1, `every ${every} ms: ${finger.read(at)}`);
    }
  });

  test("resting before a flick doesn't slow it down, resting after it stops it", () => {
    const { finger, at } = move(0, 8, 24, 8, 60);
    assert.ok(Math.abs(finger.read(at) - 333) < 5, `${finger.read(at)}`);
    assert.equal(finger.read(at + 120), 0);
  });

  test("a tap has no speed", () => {
    const finger = new PointerSpeed();
    finger.start(40, 0);
    assert.equal(finger.read(5), 0);
  });

  test("a careful release goes nowhere; a flick goes as far as Apple's projection, both ways", () => {
    assert.equal(projectFlick(120), 0);
    assert.ok(Math.abs(projectFlick(1150) - 99) < 0.01);
    assert.equal(projectFlick(-1150), -projectFlick(1150));
  });

  test("a flick is a flick when a busy page hears of it in one event", () => {
    const finger = new PointerSpeed();
    finger.start(100, 0);
    const moves = [[108, 80], [116, 88], [124, 96]].map(([clientX, timeStamp]) => ({ clientX, timeStamp }));
    finger.follow({ ...moves[2], getCoalescedEvents: () => moves });
    assert.ok(Math.abs(finger.read(98) - 1000) < 1, `${finger.read(98).toFixed(0)} px/s`);

    const plain = new PointerSpeed();
    plain.start(100, 0);
    plain.follow({ clientX: 116, timeStamp: 16 });
    plain.follow({ clientX: 132, timeStamp: 32, getCoalescedEvents: () => [] });
    assert.ok(Math.abs(plain.read(32) - 1000) < 1, "without getCoalescedEvents (older Safari), or with none");
  });
}

{
  const { Presence } = await import("../src/core/presence.ts");

  const run = (presence, ms, step = 1000 / 120) => {
    const seen = [];
    for (let t = 0; t < ms; t += step) {
      presence.advance(step / 1000);
      seen.push({ opacity: presence.opacity, scale: presence.scale });
    }
    return seen;
  };
  const settle = (presence) => {
    let ms = 0;
    while (!presence.isSettled && ms < 5000) {
      presence.advance(1 / 120);
      ms += 1000 / 120;
    }
    return ms;
  };

  test("a panel comes up in its place a little small, and rests at its size", () => {
    const p = new Presence();
    assert.deepEqual([p.opacity, p.isGone], [0, true]);
    p.turn(true);
    const seen = run(p, 60);
    assert.ok(seen[0].scale < 0.95 && seen[0].opacity > 0, JSON.stringify(seen[0]));
    assert.ok(settle(p) < 1000);
    assert.deepEqual([p.opacity, p.scale, p.isGone], [1, 1, false]);
  });

  test("it can turn around at any moment without a jump, and ends as it was last told", () => {
    for (const at of [8, 40, 90, 160, 260]) {
      const p = new Presence();
      p.turn(true);
      let last = { opacity: 0, scale: null };
      for (let i = 0; i < 6; i++) {
        for (const now of run(p, at)) {
          assert.ok(Math.abs(now.opacity - last.opacity) < 0.2, `opacity ${last.opacity} -> ${now.opacity}`);
          if (last.scale !== null && last.opacity > 0.1) assert.ok(Math.abs(now.scale - last.scale) < 0.02, `scale ${last.scale} -> ${now.scale}`);
          last = now;
        }
        p.turn(i % 2 === 1);
      }
      settle(p);
      assert.equal(p.opacity, 1, "the last word was to open");
    }
  });

  test("closing is quicker than opening, and over within a quarter of a second to the eye", () => {
    const p = new Presence();
    p.turn(true);
    settle(p);
    p.turn(false);
    run(p, 220);
    assert.ok(p.opacity < 0.05, `opacity ${p.opacity} after 220 ms`);
    settle(p);
    assert.ok(p.isGone);
  });

  test("with Reduce Motion it only fades", () => {
    const p = new Presence();
    p.turn(true, true);
    for (const { scale } of run(p, 300)) assert.equal(scale, 1);
    p.turn(false, true);
    for (const { scale } of run(p, 300)) assert.equal(scale, 1);
    assert.ok(p.isGone);
  });
}

{
  const { SearchMotion } = await import("../src/core/search.ts");

  const HEIGHT = 44;
  const run = (motion, ms, step = 1000 / 120) => {
    const seen = [];
    for (let t = 0; t < ms; t += step) {
      motion.advance(step / 1000);
      seen.push(motion.pose(HEIGHT));
    }
    return seen;
  };
  const settle = (motion) => {
    let ms = 0;
    while (!motion.isSettled && ms < 5000) {
      motion.advance(1 / 120);
      ms += 1000 / 120;
    }
    return ms;
  };

  test("at rest the drop is inside the end of the field, and an active field has let go of it", () => {
    const m = new SearchMotion();
    assert.deepEqual(m.pose(HEIGHT), { grow: 0, room: 0, neck: 0, cross: 0 });
    m.turn(true);
    settle(m);
    const { grow, room, neck, cross } = m.pose(HEIGHT);
    assert.deepEqual([grow, neck, cross], [1, 0, 1]);
    assert.ok(room > HEIGHT, `${room} px for a drop of ${HEIGHT}`);
  });

  test("it knows where it will be before it leaves", () => {
    const m = new SearchMotion();
    m.turn(true);
    const end = m.end(HEIGHT);
    assert.equal(m.pose(HEIGHT).grow, 0);
    settle(m);
    assert.deepEqual(m.pose(HEIGHT), end);
  });

  test("the drop hangs on to the field by a neck on its way, in both directions", () => {
    const m = new SearchMotion();
    for (const active of [true, false]) {
      m.turn(active);
      const seen = run(m, 250);
      assert.ok(seen.some(({ neck, room }) => neck > 8 && room > HEIGHT / 2), "joined while it comes away");
      settle(m);
      assert.equal(m.pose(HEIGHT).neck, 0);
    }
  });

  test("focus that comes and goes never makes it jump, and it ends as it was last told", () => {
    for (const at of [8, 50, 110, 190, 300]) {
      const m = new SearchMotion();
      let last = m.pose(HEIGHT);
      for (let i = 0; i < 7; i++) {
        m.turn(i % 2 === 0);
        for (const now of run(m, at)) {
          assert.ok(Math.abs(now.room - last.room) < 9, `room ${last.room} -> ${now.room}`);
          assert.ok(Math.abs(now.grow - last.grow) < 0.16, `grow ${last.grow} -> ${now.grow}`);
          assert.ok(Math.abs(now.neck - last.neck) < 9, `neck ${last.neck} -> ${now.neck}`);
          last = now;
        }
      }
      assert.ok(settle(m) < 1200);
      assert.equal(m.pose(HEIGHT).grow, 1);
    }
  });

  test("with Reduce Motion the field is there at once", () => {
    const m = new SearchMotion();
    m.turn(true, true);
    m.advance(1 / 120);
    assert.equal(m.pose(HEIGHT).grow, 1);
    assert.ok(m.isSettled);
  });
}

{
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
}

{
  test("GaussianField computes smoothed SDF with unit normals and accurate RGBA8 iOS 16 round-trip", () => {
    const field = new GaussianField(4);
    const panel = Box.ofEdges(100, 120, 320, 360);
    const trigger = Box.ofEdges(100, 60, 148, 108);

    const ok = field.update(panel, 28, trigger, 24, 24);
    assert.equal(ok, true);
    assert.ok(field.width >= 4 && field.height >= 4);
    assert.ok(field.range > 10);

    const nPixels = field.width * field.height;
    for (let i = 0; i < nPixels; i++) {
      const d = field.cells[i * 3];
      const nx = field.cells[i * 3 + 1];
      const ny = field.cells[i * 3 + 2];
      assert.ok(Number.isFinite(d) && Number.isFinite(nx) && Number.isFinite(ny));
      const len = Math.hypot(nx, ny);
      assert.ok(len <= 1.001, `normal length must be <= 1, got ${len}`);
    }

    const bytes = field.encodeRgba8();
    assert.equal(bytes.length, nPixels * 4);
    const maxDistErr = field.range / 127 + 0.01;
    let observedMaxDistErr = 0;
    let observedMaxNormErr = 0;
    for (let i = 0; i < nPixels; i++) {
      const dRaw = field.cells[i * 3];
      const nxRaw = field.cells[i * 3 + 1];
      const nyRaw = field.cells[i * 3 + 2];

      const dDec = ((bytes[i * 4] / 255) * 2 - 1) * field.range;
      const nxDec = (bytes[i * 4 + 1] / 255) * 2 - 1;
      const nyDec = (bytes[i * 4 + 2] / 255) * 2 - 1;

      observedMaxDistErr = Math.max(observedMaxDistErr, Math.abs(dRaw - dDec));
      observedMaxNormErr = Math.max(
        observedMaxNormErr,
        Math.abs(nxRaw - nxDec),
        Math.abs(nyRaw - nyDec),
      );
    }
    assert.ok(
      observedMaxDistErr <= maxDistErr,
      `RGBA8 distance decode error ${observedMaxDistErr} exceeded ${maxDistErr}`,
    );
    assert.ok(
      observedMaxNormErr <= 0.01,
      `RGBA8 normal decode error ${observedMaxNormErr} exceeded 0.01`,
    );
  });

  test("the smoothed outline of a menu and its button takes in the whole button, and nothing beyond its far side", () => {
    const button = Box.ofEdges(200, 400, 534, 488);
    const pill = new Squircle().place(button, 44);
    for (const [left, top, right, bottom] of [[90, 100, 640, 380], [150, 250, 584, 470], [200, 376, 534, 450]]) {
      const field = new GaussianField(4);
      const panel = Box.ofEdges(left, top, right, bottom);
      assert.equal(field.update(panel, 37, button, 44, 40, 8, [0, -1]), true);
      let inside = 0;
      let below = 0;
      for (let i = 0; i < field.width * field.height; i++) {
        const x = field.originX + (i % field.width) * field.step;
        const y = field.originY + Math.floor(i / field.width) * field.step;
        const past = field.cells[i * 3] - pill.sampleAt(x, y).distance;
        inside = Math.max(inside, past);
        if (y > button.bottom - field.step && x > button.left + 44 && x < button.right - 44) below = Math.max(below, -past);
      }
      assert.ok(inside < 0.1, `panel at ${top}: ${inside.toFixed(1)} px inside the button`);
      assert.ok(below < 0.5, `panel at ${top}: ${below.toFixed(1)} px out of its far side`);
    }
  });

  const PANEL = Box.ofEdges(80, 140, 300, 380);

  const arrive = (morph) => {
    for (let i = 1; i <= 120; i++) if (morph.advance(1 / 60)) return i / 60;
    return Infinity;
  };

  test("a menu pours out of its trigger as one piece of glass, and back into it", () => {
    const trigger = Box.ofEdges(80, 80, 128, 128);
    const morph = new MenuMorph();
    morph.start(trigger, PANEL, 28, 2);
    assert.ok(morph.pose.panel.width <= trigger.width, "closed, the panel fits in its trigger");

    morph.turn(true);
    morph.advance(0.08);
    assert.ok(morph.pose.neck > 1, "a neck joins the two");
    assert.ok(morph.pose.clarity > 0.1, "the frost clears while the glass moves");
    assert.ok(morph.pose.panel.width > trigger.width, "the panel grows");
    assert.ok(arrive(morph) < 2);
    const { panel, rowsAlpha, neck, blur, zoom } = morph.pose;
    assert.deepEqual([panel.left, panel.top, panel.right, panel.bottom], [80, 140, 300, 380]);
    assert.deepEqual({ rowsAlpha, neck, blur, zoom }, { rowsAlpha: 1, neck: 0, blur: 0, zoom: 1 });

    morph.turn(false);
    morph.advance(0.06);
    assert.ok(morph.pose.neck > 1, "a neck again");
    assert.ok(arrive(morph) < 2);
    assert.ok(morph.pose.progress === 0 && morph.pose.triggerAlpha === 1);
  });

  test("the way a menu goes doesn't depend on the frame rate", () => {
    const [fast, slow] = [0, 1].map(() => {
      const morph = new MenuMorph();
      morph.start(Box.ofEdges(80, 80, 128, 128), PANEL, 28, 2);
      morph.turn(true);
      return morph;
    });
    for (let i = 1; i <= 24; i++) {
      fast.advance(1 / 120);
      if (i % 4 === 0) slow.advance(4 / 120);
      if (i % 4 !== 0) continue;
      const off = Math.max(
        ...["left", "top", "right", "bottom"].map((side) => Math.abs(fast.pose.panel[side] - slow.pose.panel[side])),
      );
      assert.ok(off < 0.05, `${off.toFixed(3)} px apart after ${i} frames at 120 fps`);
    }
  });

  test("with reduced motion a menu fades in where it is", () => {
    const morph = new MenuMorph();
    morph.start(Box.ofEdges(40, 40, 84, 84), PANEL, 24, 2);
    morph.turn(true, true);
    morph.advance(0.05);
    const { panel, neck, lens, blur, progress } = morph.pose;
    assert.deepEqual([panel.left, panel.top, panel.width, panel.height], [80, 140, 220, 240]);
    assert.deepEqual({ neck, lens, blur }, { neck: 0, lens: 0, blur: 0 });
    assert.ok(progress > 0 && progress < 1);
  });

  test("with reduced motion a menu fades out where it is, and leaves its button alone", () => {
    const morph = new MenuMorph();
    morph.start(Box.ofEdges(40, 40, 84, 84), PANEL, 24, 2);
    morph.turn(true, true);
    for (let i = 0; i < 60; i++) morph.advance(1 / 60);
    assert.equal(morph.fades, true, "none of its glass is the button's");
    morph.turn(false, true);
    for (let done = false, i = 0; !done; i++) {
      assert.ok(i < 60, "never closed");
      done = morph.advance(1 / 60);
      const { panel } = morph.pose;
      assert.deepEqual([panel.left, panel.top, panel.width, panel.height], [80, 140, 220, 240], `frame ${i + 1}`);
    }
    morph.turn(true, false);
    assert.equal(morph.fades, false, "poured again once motion is allowed");
  });

  test("an open menu gives under a finger that pulls it, and springs back", () => {
    const jelly = new MenuJelly();
    jelly.down(100, 100);
    jelly.move(100, 180);
    jelly.advance(0.12);
    const pulled = jelly.deform(PANEL, 1, 1, 2, 1);
    assert.ok(pulled.height > PANEL.height && pulled.width < PANEL.width, "longer along the pull, thinner across");
    assert.ok(pulled.y > PANEL.y, "and it goes along");
    jelly.release();
    for (let i = 0; i < 180; i++) jelly.advance(1 / 60);
    assert.equal(jelly.isSettled, true);
    assert.deepEqual({ ...jelly.deform(PANEL, 1, 1, 2, 1) }, { ...PANEL });
  });
}

{
  let waiting = new Map();
  let id = 0;
  globalThis.requestAnimationFrame = (callback) => (waiting.set(++id, callback), id);
  globalThis.cancelAnimationFrame = (which) => void waiting.delete(which);
  const frame = (now) => {
    const due = waiting;
    waiting = new Map();
    for (const callback of due.values()) callback(now);
  };

  const { Steps } = await import("../src/engine/steps.ts");

  test("steps run on every frame until they say they are done, and then ask for none", () => {
    const seen = [];
    const steps = new Steps((seconds) => (seen.push(seconds), seen.length < 3));
    steps.start();
    steps.start();
    for (const now of [1000, 1010, 1020, 1030]) frame(now);
    assert.equal(seen.length, 3, "three frames, although it was started twice");
    assert.ok(Math.abs(seen[1] - 0.01) < 1e-9, "told how long the frame took");
    assert.equal(waiting.size, 0, "no frame is asked for at rest");
  });

  test("glass that asks for this frame's steps gets them before it draws, and they run once", () => {
    let ran = 0;
    const steps = new Steps(() => ++ran < 5);
    steps.start();
    Steps.run(2000);
    assert.equal(ran, 1);
    frame(2000);
    assert.equal(ran, 1, "the page's own turn comes later in that frame, and has nothing left to do");
    frame(2016);
    assert.equal(ran, 2);
    steps.stop();
    frame(2032);
    assert.equal(ran, 2, "stopped");
    assert.equal(waiting.size, 0);
  });

  test("steps that throw don't hold up the others, nor the glass", (t) => {
    let ran = 0;
    const heard = [];
    t.mock.method(globalThis, "queueMicrotask", (task) => heard.push(task));
    const bad = new Steps(() => {
      throw new Error("no");
    });
    const good = new Steps(() => ++ran < 2);
    bad.start();
    good.start();
    frame(3000);
    frame(3016);
    assert.equal(heard.length, 1, "it is given up after the first time");
    assert.throws(heard[0], /no/, "and the page hears of it");
    assert.equal(ran, 2);
    assert.equal(waiting.size, 0);
  });
}
