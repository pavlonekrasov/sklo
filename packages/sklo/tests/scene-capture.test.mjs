/** What the glass sees of a page: everything but other glass, wherever it is scrolled to. */
import test from "node:test";
import assert from "node:assert/strict";
import { canvas, el, FakeAtlas, frame, image, page } from "./helpers/fake-page.mjs";

const { SceneCapture } = await import("../src/engine/page/capture.ts");
const { DisplayList } = await import("../src/core/displayList.ts");

const RED = "rgb(255, 0, 0)";
const box = (x, y, width, height, css = {}) => ({ box: [x, y, width, height], css: { backgroundColor: RED, ...css } });

/** Reads the page; `seen()` is where every box and picture shows right now. */
function capturing(atlas = new FakeAtlas()) {
  const list = new DisplayList();
  const capture = new SceneCapture(atlas, list, () => {});
  return {
    atlas,
    list,
    capture,
    read(scale = 1) {
      capture.start(scale);
      while (!capture.advance(Infinity));
      return capture.shown;
    },
    seen: (kind) =>
      [...list.items.values()]
        .filter((item) => !kind || item.kind === kind)
        .map((item) => list.visible(item.rect, item, capture.moved()))
        .filter(Boolean),
  };
}
const tops = (rects) => rects.map((rect) => rect.y);

test("glass is not part of what glass sees", () => {
  page([
    el(box(0, 0, 100, 100)),
    el({ ...box(0, 0, 200, 60), className: "sklo-glass-surface sklo-tabbar" }, el(box(0, 0, 50, 50))),
    el({ ...box(0, 0, 63, 28), className: "sklo-switch" }),
    el({ ...box(0, 0, 63, 28), className: "sklo-slider" }),
    el({ ...box(0, 0, 63, 28), attrs: { "data-sklo-ignore": "" } }, el(box(0, 0, 50, 50))),
  ]);
  const { read, seen } = capturing();
  read();
  assert.deepEqual(seen(), [{ x: 0, y: 0, width: 100, height: 100 }]);
});

test("the page scrolls under the glass without being read again", () => {
  const { scrollTo } = page([el(box(0, 300, 100, 100))]);
  const { read, seen } = capturing();
  read();
  scrollTo(120);
  assert.deepEqual(tops(seen()), [180]);
});

test("a sticky header stays put while the page scrolls past it", () => {
  const { scrollTo } = page([
    el({ box: [0, 100, 1000, 50], css: { backgroundColor: RED, position: "sticky", top: "10px" } }, el(box(20, 110, 40, 20))),
    el(box(0, 600, 100, 100)),
  ]);
  const { read, seen } = capturing();
  read();
  assert.deepEqual(tops(seen()).sort((a, b) => a - b), [100, 110, 600]);
  for (const y of [40, 90, 200, 900]) {
    scrollTo(y);
    const stuck = Math.max(100 - y, 10);
    assert.deepEqual(tops(seen()).sort((a, b) => a - b), [stuck, stuck + 10, 600 - y].sort((a, b) => a - b), `scrolled ${y}`);
  }
  // Read while it is stuck, then scrolled back to where it isn't.
  scrollTo(300);
  read();
  scrollTo(0);
  assert.deepEqual(tops(seen()).sort((a, b) => a - b), [100, 110, 600]);
});

test("the page's own overflow clips nothing: it belongs to the window", () => {
  for (const css of [{ body: { overflowX: "hidden" } }, { html: { overflowY: "scroll" } }]) {
    const { scrollTo } = page([el(box(0, 900, 100, 100))], css);
    document.body.box.height = 100;
    const { read, seen } = capturing();
    read();
    scrollTo(500);
    assert.deepEqual(tops(seen()), [400], JSON.stringify(css));
  }
});

test("a page read in slices comes out where it is, however far it scrolled in between", () => {
  const rows = Array.from({ length: 40 }, (_, i) => el(box(0, 20 * i, 100, 20)));
  const { scrollTo } = page(rows);
  const { capture, seen } = capturing();
  capture.start(1);
  let slices = 0;
  while (!capture.advance(0)) {
    assert.equal(seen().length, 0, "nothing shows before all of it is there");
    scrollTo(3 * ++slices);
  }
  assert.ok(slices > 10, `${slices} slices`);
  scrollTo(0);
  assert.deepEqual(tops(seen()), rows.map((_, i) => 20 * i));
});

test("while a new read is under way, the last one still scrolls", () => {
  const { scrollTo } = page([el(box(0, 300, 100, 100)), el(box(0, 500, 100, 100))]);
  const { capture, read, seen } = capturing();
  read();
  capture.start(1);
  capture.advance(0);
  scrollTo(100);
  assert.deepEqual(tops(seen()), [200, 400]);
});

test("every bitmap is drawn before the page that needs it shows", () => {
  page(["one", "two", "three"].map((text, i) => el(box(0, 40 * i, 100, 20), text)));
  const { atlas, capture, list } = capturing();
  capture.start(1);
  while (!capture.advance(0)) assert.equal(list.items.size, 0);
  const bitmaps = [...list.items.values()].filter((item) => item.kind === "bitmap");
  assert.equal(bitmaps.length, 3);
  for (const { bitmap } of bitmaps) assert.ok(atlas.get(bitmap));
});

test("a page too large for the atlas gets coarser, not incomplete", () => {
  const gradient = (i) => ({ backgroundImage: `linear-gradient(red, rgb(0, 0, ${i}))` });
  page(Array.from({ length: 6 }, (_, i) => el(box(0, 200 * i, 400, 200, gradient(i)))));
  const { atlas, list, read } = capturing(new FakeAtlas(6 * 400 * 200 * 2));
  read(2);
  const bitmaps = [...list.items.values()].filter((item) => item.kind === "bitmap");
  assert.equal(bitmaps.length, 6);
  for (const { bitmap, source } of bitmaps) {
    assert.ok(atlas.get(bitmap), "drawn");
    assert.equal(source.width, 400, "at half the detail");
  }
});

test("a tiled background takes one tile's worth of the atlas, not the page's", () => {
  const grid = { backgroundImage: "linear-gradient(red 1px, transparent 1px)", backgroundSize: "24px 24px" };
  page([el(box(0, 0, 960, 2400, grid))]);
  const { atlas, read, seen } = capturing();
  read(2);
  assert.ok(atlas.used <= 1000 * 1000, `${atlas.used} texels`);
  const covered = seen("bitmap").reduce((sum, { width, height }) => sum + width * height, 0);
  assert.ok(covered >= 960 * 1600 && covered <= 960 * 2400, "all of it within a screen of the window, once");
});

test("what the page may not read is a blind spot, and only there", () => {
  const { scrollTo } = page([
    el(box(0, 0, 1000, 200)),
    frame({ box: [100, 300, 400, 200] }),
    image({ box: [600, 300, 100, 50], props: { currentSrc: "https://elsewhere.test/b.png", crossOrigin: null } }),
  ]);
  const { capture, list, read } = capturing();
  const { blind } = read();
  const spots = () => blind.map((spot) => list.visible(spot.rect, spot, capture.moved()));
  assert.deepEqual(spots(), [{ x: 100, y: 300, width: 400, height: 200 }, { x: 600, y: 300, width: 100, height: 50 }]);
  const blindAt = (x, y) => capture.isBlind({ x, y, width: 50, height: 50 }, capture.moved());
  assert.deepEqual([blindAt(120, 280), blindAt(520, 280), blindAt(120, 520)], [true, false, false]);
  scrollTo(100);
  assert.deepEqual(spots()[0], { x: 100, y: 200, width: 400, height: 200 });
  assert.deepEqual([blindAt(120, 180), blindAt(120, 420)], [true, false]);
});

test("blending falls on what is below it, and a blend the painter can't do is left out", () => {
  page([
    el(box(0, 0, 100, 100, { mixBlendMode: "multiply" }), el(box(0, 0, 10, 10))),
    el(box(0, 0, 100, 100, { mixBlendMode: "overlay" })),
    el(box(0, 200, 100, 100)),
  ]);
  const { list, read } = capturing();
  read();
  const items = [...list.items.values()];
  assert.deepEqual(items.map((item) => item.blend), ["normal", "multiply", "multiply"]);
  const { runs } = list.instances(new FakeAtlas());
  assert.deepEqual(runs.map(({ start, count, blend }) => [start, count, blend]), [[0, 1, "normal"], [1, 2, "multiply"]]);
});

test("reading a page that hasn't changed changes nothing", () => {
  page([el(box(0, 0, 100, 100), "text"), el({ box: [0, 0, 1000, 50], css: { position: "sticky", top: "0px", backgroundColor: RED } })]);
  const { list, read } = capturing();
  read();
  const { version } = list;
  read();
  assert.equal(list.version, version);
});

test("a page that turns over shows its boxes at once, and its text as that is painted", () => {
  page([el(box(0, 0, 100, 20), "before")]);
  const { capture, list, read, atlas } = capturing();
  read();
  document.body.childNodes[0].remove();
  document.body.append(el(box(0, 300, 100, 20), "one"), el(box(0, 340, 100, 20), "two"));
  capture.start(1, true);
  const placed = () => [...list.items.values()].filter((item) => item.kind === "bitmap" && atlas.get(item.bitmap)).length;
  const steps = [];
  while (!capture.advance(0)) if (list.items.size === 4) steps.push(placed());
  assert.deepEqual([steps[0], placed()], [0, 2]);
});

test("another theme shows around the glass at once, wherever that has scrolled to", () => {
  const BLUE = "rgb(0, 0, 255)";
  const card = (y, text) => el(box(0, y, 200, 40, { borderTopLeftRadius: "8px", overflowX: "hidden" }), el(box(10, y, 50, 20), text));
  const cards = [card(300, "under"), card(700, "far away")];
  const { scrollTo } = page(cards, { body: { backgroundColor: "rgb(255, 255, 255)" } });
  const { capture, list, atlas, read, seen } = capturing();
  read();
  const orders = [...list.items.values()].map(({ key, order }) => [key, order]);
  scrollTo(280);
  const before = seen();

  document.body.css.backgroundColor = "rgb(0, 0, 0)";
  for (const each of cards) for (const element of [each, each.children[0]]) Object.assign(element.css, { backgroundColor: BLUE, color: BLUE });
  capture.recolor([{ x: 0, y: 0, width: 300, height: 60 }]);

  assert.deepEqual(capture.shown.floor, [0, 0, 0, 1]);
  assert.deepEqual(seen(), before, "everything is where it was");
  assert.deepEqual([...list.items.values()].map(({ key, order }) => [key, order]), orders, "in the same order");
  const boxes = [...list.items.values()].filter((item) => item.kind === "box");
  assert.deepEqual(boxes.map(({ fill }) => fill[2]), [1, 1, 0, 0], "only what is near is blue");
  for (const item of list.items.values()) if (item.kind === "bitmap") assert.ok(atlas.get(item.bitmap), "its text is painted");

  // The reading that follows does the rest, and paints nothing twice.
  const painted = atlas.placed.size;
  read();
  assert.deepEqual([...list.items.values()].flatMap((item) => (item.kind === "box" ? [item.fill[2]] : [])), [1, 1, 1, 1]);
  assert.equal(atlas.placed.size, painted);
  assert.deepEqual(seen(), before);
});

test("the page's background is what is behind everything, whichever element has it", () => {
  const white = [1, 1, 1, 1];
  for (const [css, floor, boxes] of [
    [{ body: { backgroundColor: RED } }, [1, 0, 0, 1], 0],
    [{ html: { backgroundColor: RED } }, [1, 0, 0, 1], 0],
    [{ html: { backgroundColor: RED }, body: { backgroundColor: "rgb(0, 0, 255)" } }, [1, 0, 0, 1], 1],
    [{}, white, 0],
  ]) {
    page([], css);
    const { list, read } = capturing();
    assert.deepEqual(read().floor, floor, JSON.stringify(css));
    assert.equal(list.items.size, boxes);
  }
});

test("clip-path cuts off an element and what is in it; hidden text is not there", () => {
  page([
    el({ box: [0, 0, 200, 100], css: { backgroundColor: RED, clipPath: "inset(10px 20px)" } }, el(box(0, 50, 200, 100))),
    el({ ...box(0, 300, 100, 100, { clipPath: "inset(50%)" }) }, "for screen readers"),
  ]);
  const { read, seen } = capturing();
  read();
  assert.deepEqual(seen(), [
    { x: 20, y: 10, width: 160, height: 80 },
    { x: 20, y: 50, width: 160, height: 40 },
  ]);
});

test("a visible element in a hidden one is there", () => {
  page([el(box(0, 0, 100, 100, { visibility: "hidden" }), el(box(0, 0, 50, 50)))]);
  const { read, seen } = capturing();
  read();
  assert.deepEqual(seen(), [{ x: 0, y: 0, width: 50, height: 50 }]);
});

test("gradient text is text, not a box with a gradient", () => {
  const css = { backgroundImage: "linear-gradient(red, blue)", backgroundClip: "text", color: "rgba(0, 0, 0, 0)" };
  page([el({ box: [0, 0, 300, 100], css }, "Headline")]);
  const { read, seen } = capturing();
  read();
  assert.equal(seen().length, 1);
  assert.equal(seen("bitmap")[0].height, 32, "one line of it");
});

test("a fixed background stays with the window", () => {
  const fixed = { backgroundImage: "linear-gradient(red, blue)", backgroundAttachment: "fixed" };
  const { scrollTo } = page([el({ box: [0, 400, 1000, 200], css: fixed })]);
  const { list, read, seen } = capturing();
  read();
  const [item] = list.items.values();
  assert.equal(item.scroller, 0);
  const covers = () => seen("bitmap").reduce((sum, { height, width }) => sum + width * height, 0);
  assert.equal(covers(), 1000 * 200);
  scrollTo(300);
  assert.equal(Math.min(...tops(seen("bitmap"))), 100, "but shows only where its element is");
});

test("a canvas is followed while it changes, left alone once it doesn't, and noticed when it does again", () => {
  const chart = canvas({ box: [0, 0, 200, 100] });
  page([chart]);
  const { read, capture } = capturing();
  read();
  const frames = (count, draw = () => {}) => {
    let busy = 0;
    for (let i = 0; i < count; i++) {
      draw();
      busy += capture.refreshLive() ? 1 : 0;
    }
    return busy;
  };
  assert.equal(frames(120, () => (chart.look += 1)), 120, "on the move");
  assert.ok(frames(120) < 60, "it stops within a second of the last change");
  const { version } = capture.pictures;
  assert.equal(frames(60), 0);
  assert.equal(capture.pictures.version, version, "and is not painted again");
  const stirs = () => [1, 2, 3].some(() => capture.stirs());
  assert.equal(stirs(), false);
  chart.look += 1;
  assert.equal(stirs(), true);
  assert.equal(frames(1), 1);
  assert.ok(capture.pictures.version > version);
});
