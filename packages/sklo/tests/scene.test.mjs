import assert from "node:assert/strict";
import test from "node:test";
import { DisplayList, INSTANCE_FLOATS, KIND_BITMAP, KIND_BOX, KIND_SHADOW } from "../src/core/displayList.ts";
import { assignOrders, paintSequence } from "../src/core/paintOrder.ts";
import {
  backgroundChunks,
  bitmapScale,
  composeFloor,
  cornerRadii,
  parseBoxShadows,
  snapRectToDevice,
  snapTileToDevice,
} from "../src/core/sceneCaptureMath.ts";
import { ATLAS_BUDGET_BYTES, ATLAS_GAP, AtlasPlanner, nextPageSize, shelfFit } from "../src/engine/page/atlasPlanner.ts";
import { isScrollDriven, ScrollMotion } from "../src/engine/page/scrollMotion.ts";
import { canvas, el, FakeAtlas, frame, image, page } from "./helpers/fake-page.mjs";

{
  const draft = (name) => ({ name, order: Number.NaN });
  const el = (name, opts = {}, children = []) => ({
    drafts: [draft(name)],
    children,
    layered: opts.layered ?? false,
    context: opts.context ?? false,
    z: opts.z ?? 0,
    top: opts.top ?? false,
  });
  const names = (seq) => seq.map((d) => d.name);

  test("paintSequence follows CSS stacking: negative z, in-flow, z-auto positioned, positive z, top layer", () => {
    const root = el("root", { context: true }, [
      el("a", {}, [el("a1")]),
      el("b", { layered: true, context: true, z: -1 }),
      el("c", { layered: true, z: 0 }, [el("c1"), el("d", { layered: true, context: true, z: 2 })]),
      el("e", { layered: true, context: true, z: 1 }),
      el("t", { top: true }),
    ]);
    assert.deepEqual(names(paintSequence(root)), ["root", "b", "a", "a1", "c", "c1", "e", "d", "t"]);
  });

  test("paintSequence paints a stacking context's subtree as one unit, even with a high inner z", () => {
    const root = el("root", { context: true }, [
      el("low", { layered: true, context: true, z: 1 }, [el("inner", { layered: true, context: true, z: 99 })]),
      el("high", { layered: true, context: true, z: 2 }),
    ]);
    assert.deepEqual(names(paintSequence(root)), ["root", "low", "inner", "high"]);
  });

  test("assignOrders numbers a fresh sequence ascending and keeps orders across an insertion (LIS)", () => {
    const seq = ["a", "b", "c", "d", "e"].map(draft);
    assignOrders(seq);
    for (let i = 1; i < seq.length; i++) assert.ok(seq[i].order > seq[i - 1].order);
    const before = seq.map((d) => d.order);

    const inserted = draft("x");
    const next = [seq[0], seq[1], inserted, seq[2], seq[3], seq[4]];
    assignOrders(next);
    assert.deepEqual(
      [seq[0], seq[1], seq[2], seq[3], seq[4]].map((d) => d.order),
      before,
      "every other draft keeps its order",
    );
    assert.ok(inserted.order > seq[1].order && inserted.order < seq[2].order);
  });

  test("assignOrders renumbers only the moved draft when one item jumps to the end", () => {
    const seq = ["a", "b", "c", "d"].map(draft);
    assignOrders(seq);
    const kept = seq.slice(1).map((d) => d.order);
    assignOrders([seq[1], seq[2], seq[3], seq[0]]);
    assert.deepEqual(seq.slice(1).map((d) => d.order), kept);
    assert.ok(seq[0].order > seq[3].order);
  });

  test("assignOrders falls back to a full renumber when the gap between kept orders is exhausted", () => {
    const a = { name: "a", order: 1 };
    const b = { name: "b", order: 1 + 5e-5 };
    const x = draft("x");
    assignOrders([a, x, b]);
    assert.ok(a.order < x.order && x.order < b.order, `${a.order} < ${x.order} < ${b.order}`);
    assert.equal(a.order, 1024);
  });

  const rect = (x, y, width, height) => ({ x, y, width, height });
  const box = (key, order, over = {}) => ({
    kind: "box",
    key,
    order,
    scroller: 0,
    clip: 0,
    opacity: 1,
    blend: "normal",
    rect: rect(0, 0, 10, 10),
    radii: [0, 0, 0, 0],
    fill: [1, 1, 1, 1],
    border: [0, 0, 0, 0],
    borderColor: [0, 0, 0, 0],
    shadows: [],
    ...over,
  });
  const bitmap = (key, order, id, over = {}) => ({
    kind: "bitmap",
    key,
    order,
    scroller: 0,
    clip: 0,
    opacity: 1,
    blend: "normal",
    rect: rect(0, 0, 30, 40),
    radii: [0, 0, 0, 0],
    bitmap: id,
    source: rect(0, 0, 30, 40),
    ...over,
  });
  const atlasOf = (places) => ({ generation: 0, get: (id) => places.get(id) ?? null });

  test("DisplayList knows when what it is given is what it has", () => {
    const list = new DisplayList();
    const clip = { id: 7, parent: 0, scroller: 0, rect: rect(0, 0, 9, 9), radii: [0, 0, 0, 0] };
    assert.equal(list.show([box(1, 1), box(2, 2)], [clip]), true);
    const { version } = list;
    assert.equal(list.show([box(1, 1), box(2, 2)], [{ ...clip }]), false);
    assert.equal(list.version, version, "nothing is uploaded");
    assert.equal(list.show([box(1, 1), box(2, 2, { fill: [0, 0, 0, 1] })], [clip]), true, "another color");
    assert.equal(list.show([box(2, 2, { fill: [0, 0, 0, 1] })], [clip]), true, "one fewer");
    assert.equal(list.show([box(2, 2, { fill: [0, 0, 0, 1] })], [{ ...clip, rect: rect(0, 0, 9, 8) }]), true, "cut off elsewhere");
    assert.equal(list.version, version + 3);
    assert.equal(list.orderOf(2), 2);
    assert.ok(Number.isNaN(list.orderOf(1)));
  });

  test("DisplayList packs shadows under boxes, premultiplies colors, and splits runs per atlas page", () => {
    const list = new DisplayList();
    const shadow = { x: 0, y: 4, blur: 12, spread: 2, color: [0, 0, 0, 0.5] };
    list.show(
      [
        box(1, 1, { fill: [1, 0.5, 0, 0.5], shadows: [shadow], radii: [4, 4, 4, 4] }),
        bitmap(2, 2, 100),
        bitmap(3, 3, 200),
        box(4, 4, { border: [1, 2, 3, 4], borderColor: [0, 0, 1, 1] }),
        bitmap(5, 5, 999),
      ],
      [],
    );
    const atlas = atlasOf(
      new Map([
        [100, { page: 0, x: 10, y: 20, width: 30, height: 40, pageWidth: 1024, pageHeight: 1024 }],
        [200, { page: 1, x: 0, y: 0, width: 30, height: 40, pageWidth: 2048, pageHeight: 2048 }],
      ]),
    );
    const { data, runs, rebuilt } = list.instances(atlas);
    assert.equal(rebuilt, true);
    assert.equal(data.length, 5 * INSTANCE_FLOATS, "shadow + box + 2 placed bitmaps + box; unplaced bitmap skipped");
    assert.deepEqual(runs, [
      { start: 0, count: 3, page: 0, blend: "normal" },
      { start: 3, count: 2, page: 1, blend: "normal" },
    ]);
    const at = (i, o) => data[i * INSTANCE_FLOATS + o];
    assert.equal(at(0, 20), KIND_SHADOW);
    assert.deepEqual([at(0, 12), at(0, 13), at(0, 14), at(0, 15)], [6, 2, 0, 4], "sigma = blur / 2, spread, x, y");
    assert.deepEqual([at(0, 16), at(0, 17), at(0, 18), at(0, 19)], [0, 0, 0, 0.5]);
    assert.equal(at(1, 20), KIND_BOX);
    assert.deepEqual([at(1, 8), at(1, 9), at(1, 10), at(1, 11)], [0.5, 0.25, 0, 0.5], "premultiplied fill");
    assert.deepEqual([at(1, 4), at(1, 5), at(1, 6), at(1, 7)], [4, 4, 4, 4]);
    assert.equal(at(2, 20), KIND_BITMAP);
    assert.deepEqual([at(2, 8), at(2, 9), at(2, 10), at(2, 11)], [10 / 1024, 20 / 1024, 40 / 1024, 60 / 1024]);
    assert.deepEqual([at(2, 12), at(2, 13)], [1 / 1024, 1 / 1024]);
    assert.deepEqual([at(4, 12), at(4, 13), at(4, 14), at(4, 15)], [1, 2, 3, 4], "border widths");
    assert.equal(at(4, 21), -1, "no clip");
    assert.equal(at(4, 23), 1, "opacity");

    assert.equal(list.instances(atlas).rebuilt, false, "no change: instances are not rebuilt");
    atlas.generation += 1;
    assert.equal(list.instances(atlas).rebuilt, true, "an atlas repack rebuilds texel coordinates");
  });

  test("DisplayList puts how far each scroller has moved in that scroller's row", () => {
    const list = new DisplayList();
    list.show([box(1, 1, { scroller: 5 }), box(2, 2, { scroller: 1 }), box(3, 3)], []);
    const { data } = list.instances(atlasOf(new Map()));
    const moved = new Map([[1, [0, -100]], [5, [-2, -130]], [8, [7, 7]]]);
    const table = list.scrollData(moved);
    const rowOf = (item) => data[item * INSTANCE_FLOATS + 22];
    const at = (item) => Array.from(table.subarray(rowOf(item) * 4, rowOf(item) * 4 + 2));
    assert.deepEqual([at(0), at(1), at(2)], [[-2, -130], [0, -100], [0, 0]]);
  });

  test("DisplayList clip table links each clip to its scroller and parent (3 texels per clip)", () => {
    const list = new DisplayList();
    list.show(
      [box(1, 1, { clip: 9 })],
      [
        { id: 7, parent: 0, scroller: 5, rect: rect(0, 0, 100, 50), radii: [8, 8, 8, 8] },
        { id: 9, parent: 7, scroller: 0, rect: rect(10, 10, 20, 20), radii: [0, 0, 0, 0] },
      ],
    );
    const { data } = list.instances(atlasOf(new Map()));
    const { data: table, count } = list.clipData();
    assert.equal(count, 2);
    const [c7, c9, scroller5] = [0, 1, 1];
    assert.deepEqual(Array.from(table.subarray(c7 * 12, c7 * 12 + 8)), [0, 0, 100, 50, 8, 8, 8, 8]);
    assert.deepEqual(Array.from(table.subarray(c7 * 12 + 8, c7 * 12 + 12)), [scroller5, -1, 0, 0]);
    assert.deepEqual(Array.from(table.subarray(c9 * 12 + 8, c9 * 12 + 12)), [0, c7, 0, 0]);
    assert.equal(data[21], c9);
  });

  test("shelfFit fills a shelf left to right, opens a new shelf for a much shorter bitmap, and reports full pages", () => {
    const page = { width: 100, height: 50, shelves: [], top: 0 };
    assert.deepEqual(shelfFit(page, 40, 20), [0, 0]);
    assert.deepEqual(shelfFit(page, 40, 18), [40, 0], "similar height shares the shelf");
    assert.deepEqual(shelfFit(page, 40, 20), [0, 20], "no room left on the first shelf");
    assert.deepEqual(shelfFit(page, 30, 5), [0, 40], "a 5 px bitmap does not waste a 20 px shelf");
    assert.deepEqual(shelfFit(page, 30, 20), [40, 20], "the second shelf still has room");
    assert.equal(shelfFit(page, 70, 20), null, "page full");
  });

  test("nextPageSize grows 1024 -> 2048, then fits what the 32 MiB budget has left", () => {
    const MiB = 1024 * 1024;
    assert.equal(ATLAS_BUDGET_BYTES, 32 * MiB);
    assert.equal(nextPageSize(0, 0, 100, 100, 8192), 1024);
    assert.equal(nextPageSize(0, 0, 1500, 100, 8192), 2048, "a wide bitmap gets a page it fits in");
    assert.equal(nextPageSize(1, 4 * MiB, 100, 100, 8192), 2048);
    assert.equal(nextPageSize(2, 20 * MiB, 100, 100, 8192), 1024, "a 2048 page would pass 32 MiB; a 1024 one fits");
    assert.equal(nextPageSize(5, 32 * MiB, 100, 100, 8192), null, "budget spent");
    assert.equal(nextPageSize(0, 0, 3000, 10, 8192), null, "never larger than 2048");
    assert.equal(nextPageSize(0, 0, 100, 100, 512), 512, "respects MAX_TEXTURE_SIZE");
  });

  test("AtlasPlanner keeps a 200-item scrolling feed inside 32 MiB by compacting released shelves", () => {
    const planner = new AtlasPlanner(8192);
    const live = [];
    let compactions = 0;
    let peak = 0;
    for (let id = 1; id <= 240; id++) {
      const placed = planner.allocate(id, 600 + (id % 5) * 20, 80, () => {
        compactions++;
        return true;
      });
      assert.ok(placed, `item ${id} placed`);
      peak = Math.max(peak, planner.bytes);
      live.push(id);
      while (live.length > 60) planner.free(live.splice((id * 7919) % live.length, 1)[0]);
    }
    assert.ok(peak <= ATLAS_BUDGET_BYTES, `peak ${peak} <= 32 MiB`);
    assert.ok(compactions > 0, "released space was reclaimed");
    for (const id of live) assert.ok(planner.get(id), `live item ${id} still placed`);
  });

  test("AtlasPlanner compaction moves every live bitmap to a non-overlapping spot of the same size", () => {
    const planner = new AtlasPlanner(8192);
    for (let id = 1; id <= 120; id++) planner.allocate(id, 300 + (id % 7) * 30, 40 + (id % 3) * 10);
    for (let id = 1; id <= 120; id++) if (id % 4 !== 0) planner.free(id);
    const plan = planner.compactPlan({ force: true });
    assert.ok(plan);
    assert.equal(plan.moves.length, 30);
    for (const move of plan.moves) {
      assert.equal(move.to.width, move.from.width);
      assert.equal(move.to.height, move.from.height);
    }
    for (let i = 0; i < plan.moves.length; i++) {
      for (let j = i + 1; j < plan.moves.length; j++) {
        const a = plan.moves[i].to;
        const b = plan.moves[j].to;
        if (a.page !== b.page) continue;
        const overlap =
          a.x < b.x + b.width + ATLAS_GAP && b.x < a.x + a.width + ATLAS_GAP && a.y < b.y + b.height + ATLAS_GAP && b.y < a.y + a.height + ATLAS_GAP;
        assert.ok(!overlap, `moves ${i} and ${j} overlap`);
      }
    }
    const before = planner.bytes;
    planner.commitPlan(plan);
    assert.ok(planner.bytes <= before, "compaction never grows the atlas");
    assert.equal(planner.get(4).width, plan.moves.find((m) => m.id === 4).to.width);
  });

  test("parseBoxShadows reads computed outer shadows and skips inset or transparent ones", () => {
    assert.deepEqual(parseBoxShadows("none"), []);
    assert.deepEqual(parseBoxShadows("rgba(0, 0, 0, 0.2) 0px 4px 12px 0px"), [
      { x: 0, y: 4, blur: 12, spread: 0, color: [0, 0, 0, 0.2] },
    ]);
    assert.deepEqual(parseBoxShadows("rgb(255, 0, 0) 1px 2px 3px 4px, rgba(0, 0, 0, 0.5) 0px 0px 0px 2px inset"), [
      { x: 1, y: 2, blur: 3, spread: 4, color: [1, 0, 0, 1] },
    ]);
    assert.deepEqual(parseBoxShadows("rgba(0, 0, 0, 0) 0px 4px 12px 0px"), []);
    assert.deepEqual(parseBoxShadows("rgba(0, 0, 0, 0.3) 2px 3px"), [{ x: 2, y: 3, blur: 0, spread: 0, color: [0, 0, 0, 0.3] }]);
  });

  test("cornerRadii resolves px, % and elliptical radii, then scales overlapping corners down like CSS", () => {
    assert.deepEqual(cornerRadii(["8px", "50%", "10px 20px", "0px"], 100, 40), [8, 20, 10, 0]);
    assert.deepEqual(cornerRadii(["30px", "30px", "30px", "30px"], 40, 40), [20, 20, 20, 20]);
    assert.deepEqual(cornerRadii(["", "0px", "0px", "0px"], 10, 10), [0, 0, 0, 0]);
  });

  test("composeFloor stacks html, body and stage backgrounds into one premultiplied clear color", () => {
    assert.deepEqual(
      composeFloor([
        { r: 255, g: 255, b: 255, alpha: 1 },
        null,
        { r: 0, g: 0, b: 0, alpha: 0.5 },
      ]),
      [0.5, 0.5, 0.5, 1],
    );
    assert.deepEqual(composeFloor([null, { r: 0, g: 0, b: 0, alpha: 0 }]), [0, 0, 0, 0]);
  });

  test("backgroundChunks tiles a large background into <= 500 CSS px chunks inside the capture window", () => {
    const chunks = backgroundChunks({ x: -100, y: 0, width: 1200, height: 300 }, { x: 0, y: 0, width: 800, height: 600 }, 500);
    assert.deepEqual(chunks, [
      { x: 0, y: 0, width: 500, height: 300 },
      { x: 500, y: 0, width: 500, height: 300 },
    ]);
    assert.deepEqual(backgroundChunks({ x: 2000, y: 0, width: 10, height: 10 }, { x: 0, y: 0, width: 800, height: 600 }, 500), []);
  });

  test("bitmapScale keeps a bitmap within the atlas's largest page", () => {
    assert.equal(bitmapScale(100, 50, 2, 2047), 2);
    assert.equal(bitmapScale(2047, 10, 2, 2047), 1);
    assert.equal(bitmapScale(10, 4094, 2, 2047), 0.5);
  });

  test("snapTileToDevice puts a repeating tile on whole device pixels, like a browser does", () => {
    assert.deepEqual(snapTileToDevice({ a: 2, b: 0, c: 0, d: 2, e: 0, f: -408.0938 }, 1, 0, 28, 28), {
      x: 2,
      y: -408,
      width: 56,
      height: 56,
    });
    assert.deepEqual(snapTileToDevice({ a: 2.997, b: 0, c: 0, d: 2.997, e: -0.4, f: 0.6 }, 14, -14, 28, 28), {
      x: 42,
      y: -41,
      width: 84,
      height: 84,
    });
    assert.equal(snapTileToDevice({ a: 0.01, b: 0, c: 0, d: 0.01, e: 0, f: 0 }, 0, 0, 10, 10).width, 1);
    assert.equal(snapTileToDevice({ a: 1, b: 0.5, c: 0, d: 1, e: 0, f: 0 }, 0, 0, 10, 10), null);
  });

  test("snapRectToDevice rounds each edge to a whole device pixel, like a browser places a background", () => {
    assert.deepEqual(snapRectToDevice({ x: 0, y: 372.9531, width: 414, height: 264.9531 }, 2), {
      x: 0,
      y: 373,
      width: 414,
      height: 265,
      deviceX: 0,
      deviceY: 746,
      deviceWidth: 828,
      deviceHeight: 530,
    });
    const odd = snapRectToDevice({ x: 0.3, y: 0, width: 1.8, height: 1 }, 2);
    assert.equal(odd.deviceX, 1);
    assert.equal(odd.deviceWidth, 3);
    assert.equal(odd.x, 0.5);
    assert.equal(odd.width, 1.5);
    for (const y of [0, 0.25, 372.9531, -408.09, 1000.7]) {
      for (const scale of [1, 1.5, 2, 2.625, 3]) {
        const a = snapRectToDevice({ x: 0, y, width: 10, height: 500 }, scale);
        const b = snapRectToDevice({ x: 0, y: y + 500, width: 10, height: 500 }, scale);
        assert.equal(a.deviceY + a.deviceHeight, b.deviceY, `y ${y} at ${scale}x`);
        assert.ok(Math.abs(a.y + a.height - b.y) < 1e-9);
        assert.ok(Number.isInteger(a.y * scale) || Math.abs(a.y * scale - Math.round(a.y * scale)) < 1e-9);
      }
    }
    assert.equal(snapRectToDevice({ x: 0, y: 10.3, width: 5, height: 0.15 }, 2).deviceHeight, 0);
    assert.deepEqual(snapRectToDevice({ x: 0.3, y: 0.7, width: 2, height: 2 }, 0), {
      x: 0.3,
      y: 0.7,
      width: 2,
      height: 2,
      deviceX: 0.3,
      deviceY: 0.7,
      deviceWidth: 2,
      deviceHeight: 2,
    });
  });
}

{
  const { SceneCapture } = await import("../src/engine/page/capture.ts");
  const { DisplayList } = await import("../src/core/displayList.ts");

  const RED = "rgb(255, 0, 0)";
  const box = (x, y, width, height, css = {}) => ({ box: [x, y, width, height], css: { backgroundColor: RED, ...css } });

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
}

{
  class ScrollTimeline {}
  class ViewTimeline extends ScrollTimeline {}
  class KeyframeEffect {
    progress = 0;
    constructor(target, props, pseudoElement = null) {
      Object.assign(this, { target, props, pseudoElement });
    }
    getKeyframes() {
      return [{ offset: 0, computedOffset: 0, easing: "linear", composite: "auto", ...this.props }];
    }
    getComputedTiming() {
      return { progress: this.progress };
    }
  }
  Object.assign(globalThis, { ScrollTimeline, KeyframeEffect });

  const scrubbed = (target, props = { opacity: "0", transform: "none" }, pseudo) => ({
    timeline: new ViewTimeline(),
    effect: new KeyframeEffect(target, props, pseudo),
  });
  const watching = (...animations) => {
    const motion = new ScrollMotion((el) => !!el.glass, (el) => el.aside);
    motion.record(animations);
    return motion;
  };

  test("an animation on a scroll or view timeline is scroll-driven, one on the clock isn't", () => {
    assert.equal(isScrollDriven({ timeline: new ScrollTimeline() }), true);
    assert.equal(isScrollDriven({ timeline: new ViewTimeline() }), true);
    assert.equal(isScrollDriven({ timeline: {} }), false);
    assert.equal(isScrollDriven({ timeline: null }), false);
  });

  test("a browser without scroll timelines has no scroll-driven animations", () => {
    delete globalThis.ScrollTimeline;
    assert.equal(isScrollDriven({ timeline: new ViewTimeline() }), false);
    globalThis.ScrollTimeline = ScrollTimeline;
  });

  test("a scroll-driven animation that glass sees counts once it has gone on, not while it stands still", () => {
    const animation = scrubbed({ aside: false });
    const motion = watching(animation);
    assert.equal(motion.moved, false);
    animation.effect.progress = 0.3;
    assert.equal(motion.moved, true);
    motion.record([animation]);
    assert.equal(motion.moved, false, "read again");
  });

  test("a scroll-driven animation away from all glass doesn't count until it comes near, and then once more as it leaves", () => {
    const target = { aside: true };
    const animation = scrubbed(target);
    const motion = watching(animation);
    animation.effect.progress = 0.3;
    assert.equal(motion.moved, false);
    target.aside = false;
    assert.equal(motion.moved, true, "glass would show it as it was");
    motion.record([animation]);
    Object.assign(target, { aside: true });
    animation.effect.progress = 0.6;
    assert.equal(motion.moved, true, "glass still shows it where it was");
    motion.record([animation]);
    animation.effect.progress = 0.9;
    assert.equal(motion.moved, false);
  });

  test("a scroll-driven animation that can show outside its element counts wherever that is", () => {
    for (const animation of [
      scrubbed({ aside: true }, { height: "0px" }),
      scrubbed({ aside: true }, { "--progress": "0" }),
      scrubbed({ aside: true }, { opacity: "0" }, "::before"),
    ]) {
      const motion = watching(animation);
      animation.effect.progress = 0.3;
      assert.equal(motion.moved, true);
    }
  });

  test("scroll-driven glass and animations on the clock are not looked at", () => {
    const glass = scrubbed({ aside: false, glass: true });
    const timed = { timeline: {}, effect: new KeyframeEffect({ aside: false }, {}) };
    const motion = watching(glass, timed);
    glass.effect.progress = timed.effect.progress = 0.5;
    assert.equal(motion.moved, false);
    assert.equal(motion.has(glass), false);
  });
}
