import test from "node:test";
import assert from "node:assert/strict";

import { assignOrders, paintSequence } from "../src/core/paintOrder.ts";

// ---------------------------------------------------------------------------------------------
// Paint order
// ---------------------------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------------------------
// Display list
// ---------------------------------------------------------------------------------------------

import { DisplayList, INSTANCE_FLOATS, KIND_BITMAP, KIND_BOX, KIND_SHADOW } from "../src/core/displayList.ts";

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

// ---------------------------------------------------------------------------------------------
// Atlas planner: shelves, 1024 -> 2048
// pages, a hard 32 MiB budget, and compaction of space released by content scrolled away.
// ---------------------------------------------------------------------------------------------

import { ATLAS_BUDGET_BYTES, ATLAS_GAP, AtlasPlanner, nextPageSize, shelfFit } from "../src/engine/page/atlasPlanner.ts";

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
    // Text runs at 2x: 600-700 px wide, 80 px tall; content that scrolled away is released.
    const placed = planner.allocate(id, 600 + (id % 5) * 20, 80, () => {
      compactions++;
      return true;
    });
    assert.ok(placed, `item ${id} placed`);
    peak = Math.max(peak, planner.bytes);
    live.push(id);
    // Cards leave out of order (unmounted, re-keyed), so pages keep holes instead of emptying.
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

// ---------------------------------------------------------------------------------------------
// Scene capture math (pure parts of the DOM capture)
// ---------------------------------------------------------------------------------------------

import {
  backgroundChunks,
  bitmapScale,
  composeFloor,
  cornerRadii,
  parseBoxShadows,
  snapRectToDevice,
  snapTileToDevice,
} from "../src/core/sceneCaptureMath.ts";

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
  // The lab checker on a 2x mirror: the tile origin lands 0.09 device px off the grid.
  assert.deepEqual(snapTileToDevice({ a: 2, b: 0, c: 0, d: 2, e: 0, f: -408.0938 }, 1, 0, 28, 28), {
    x: 2,
    y: -408,
    width: 56,
    height: 56,
  });
  // A bitmap scaled a hair under 3x still gets a whole-pixel tile.
  assert.deepEqual(snapTileToDevice({ a: 2.997, b: 0, c: 0, d: 2.997, e: -0.4, f: 0.6 }, 14, -14, 28, 28), {
    x: 42,
    y: -41,
    width: 84,
    height: 84,
  });
  // Never a zero-sized tile.
  assert.equal(snapTileToDevice({ a: 0.01, b: 0, c: 0, d: 0.01, e: 0, f: 0 }, 0, 0, 10, 10).width, 1);
  // Rotated or skewed contexts are left alone.
  assert.equal(snapTileToDevice({ a: 1, b: 0.5, c: 0, d: 1, e: 0, f: 0 }, 0, 0, 10, 10), null);
});

test("snapRectToDevice rounds each edge to a whole device pixel, like a browser places a background", () => {
  // The lab checker band at 2x: top 372.9531 is 745.906 device px, so its bitmap blended a row.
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
  // Edges round on their own, so the size can differ from round(size * scale): device 0.6 to 4.2
  // snaps to 1 to 4, three pixels wide, where round(1.8 * 2) would say four.
  const odd = snapRectToDevice({ x: 0.3, y: 0, width: 1.8, height: 1 }, 2);
  assert.equal(odd.deviceX, 1);
  assert.equal(odd.deviceWidth, 3);
  assert.equal(odd.x, 0.5);
  assert.equal(odd.width, 1.5);
  // Neighbours that share an edge stay flush: no gap, no overlap, whatever the offset.
  for (const y of [0, 0.25, 372.9531, -408.09, 1000.7]) {
    for (const scale of [1, 1.5, 2, 2.625, 3]) {
      const a = snapRectToDevice({ x: 0, y, width: 10, height: 500 }, scale);
      const b = snapRectToDevice({ x: 0, y: y + 500, width: 10, height: 500 }, scale);
      assert.equal(a.deviceY + a.deviceHeight, b.deviceY, `y ${y} at ${scale}x`);
      assert.ok(Math.abs(a.y + a.height - b.y) < 1e-9);
      assert.ok(Number.isInteger(a.y * scale) || Math.abs(a.y * scale - Math.round(a.y * scale)) < 1e-9);
    }
  }
  // A rect thinner than half a device pixel can snap to nothing, as in a browser.
  assert.equal(snapRectToDevice({ x: 0, y: 10.3, width: 5, height: 0.15 }, 2).deviceHeight, 0);
  // No usable scale: the rect is left as it is.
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
