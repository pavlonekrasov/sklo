import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { BackEntry } from "../src/components/backEntry.ts";
import { dotSize, firstShown, MOST_DOTS } from "../src/core/pages.ts";
import { Repeat, stepBy } from "../src/core/stepper.ts";
import { foldAt, ScrollSense } from "../src/core/tabFold.ts";
import { TypeAhead } from "../src/core/typeAhead.ts";

{
  test("a step stays a round number", () => {
    assert.equal(stepBy(0.1, 1, { step: 0.2 }), 0.3);
    assert.equal(stepBy(0.7, 1, { step: 0.1 }), 0.8);
    assert.equal(stepBy(1.25, -1, { step: 0.5 }), 0.75);
    assert.equal(stepBy(1e-7, 1, { step: 1e-7 }), 2e-7);
    assert.equal(stepBy(1e21, 1, { step: 1 }), 1e21);
  });

  test("it stops at both ends, and comes back from beyond them", () => {
    const range = { min: 0, max: 10, step: 4 };
    assert.deepEqual([stepBy(8, 1, range), stepBy(2, -1, range), stepBy(40, -1, range), stepBy(-9, 1, range)], [10, 0, 10, 0]);
    assert.equal(stepBy(3, Infinity, range), 10);
    assert.equal(stepBy(3, -Infinity, range), 0);
    assert.equal(stepBy(3, Infinity, { step: 1 }), 3, "without an end there is nowhere to go");
  });

  test("a step that is no number is one", () => {
    assert.equal(stepBy(3, 1, { step: 0 }), 4);
    assert.equal(stepBy(3, 1, { step: Number.NaN }), 4);
    assert.equal(stepBy(Number.NaN, 1, { min: 5, max: 9, step: 1 }), 6);
    assert.equal(stepBy(Number.NaN, 1, { step: 1 }), 1);
  });

  function clock() {
    let now = 0;
    let next = null;
    return {
      set: (run, ms) => (next = { run, at: now + ms }),
      clear: () => (next = null),
      pass(ms) {
        const end = now + ms;
        const went = [];
        while (next && next.at <= end) {
          now = next.at;
          went.push(now);
          const { run } = next;
          next = null;
          run();
        }
        now = end;
        return went;
      },
      get isRunning() {
        return next !== null;
      },
    };
  }

  test("held down it waits, then repeats, faster and faster up to a limit", () => {
    const time = clock();
    const repeat = new Repeat(() => true, time);
    repeat.start();
    const went = time.pass(4000);
    assert.ok(went[0] >= 350 && went[0] <= 500, `a click is over before it repeats: ${went[0]}`);
    const gaps = went.slice(1).map((at, i) => at - went[i]);
    assert.ok(gaps[0] <= 150 && gaps.every((gap, i) => i === 0 || gap <= gaps[i - 1] + 1e-6), gaps.join());
    assert.ok(gaps.at(-1) >= 30, "slow enough to be stopped at a number");
    assert.ok(repeat.count === went.length);
  });

  test("it stops when it is let go, and by itself when there is nothing more to do", () => {
    const time = clock();
    let left = 3;
    const repeat = new Repeat(() => --left > 0, time);
    repeat.start();
    time.pass(5000);
    assert.deepEqual([left, time.isRunning], [0, false]);
    left = 100;
    repeat.start();
    time.pass(600);
    repeat.stop();
    const at = left;
    time.pass(5000);
    assert.deepEqual([left, time.isRunning], [at, false]);
  });

  const FRUIT = ["Apple", "Apricot", "Banana", "Blood orange", "Éclair", "Cherry"];
  const typed = (keys, from = -1, gap = 100) => {
    const ahead = new TypeAhead();
    let at = from;
    let now = 0;
    for (const key of keys) at = ahead.find(key, FRUIT, at, (now += gap));
    return at;
  };

  test("a letter goes to the first row that starts with it, and again to the next one", () => {
    assert.equal(typed("a"), 0);
    assert.equal(typed("a", 0), 1);
    assert.equal(typed("a", 1), 0, "round to the first");
    assert.equal(typed("aa"), 1);
    assert.equal(typed("aaa"), 0);
  });

  test("several letters are one word, unless there was a pause", () => {
    assert.equal(typed("bl"), 3);
    assert.equal(typed("blood o"), 3, "spaces too");
    assert.equal(typed("ap", -1, 2000), -1, "p after a pause: nothing starts with it");
    assert.equal(typed("apr"), 1);
  });

  test("accents and capitals don't matter, and what isn't there changes nothing", () => {
    assert.equal(typed("e"), 4);
    assert.equal(typed("CH"), 5);
    assert.equal(typed("x", 2), -1);
  });

  test("only what writes something counts", () => {
    const ahead = new TypeAhead();
    for (const key of ["Shift", "F2", "ArrowDown", "Enter"]) assert.equal(TypeAhead.writes({ key }), false, key);
    assert.equal(TypeAhead.writes({ key: "a", ctrlKey: true }), false);
    assert.equal(TypeAhead.writes({ key: "a" }), true);
    assert.equal(TypeAhead.writes({ key: "é" }), true);
    assert.equal(ahead.isTyping(0), false);
    ahead.find("b", FRUIT, -1, 0);
    assert.deepEqual([ahead.isTyping(300), ahead.isTyping(3000)], [true, false], "a space right after a letter is part of the word");
  });
}

{
  test("as many dots as fit are all there, in full size", () => {
    for (const count of [2, 5, MOST_DOTS]) {
      for (let page = 0; page < count; page++) {
        assert.equal(firstShown(count, page, 0), 0);
        assert.equal(dotSize(page, 0, count), 1);
      }
    }
  });

  test("of more it shows a part, which only moves on when the page comes near its end", () => {
    const count = 40;
    const seen = [];
    let first = 0;
    for (let page = 0; page < count; page++) {
      first = firstShown(count, page, first);
      seen.push(first);
      assert.ok(page >= first && page < first + MOST_DOTS, `page ${page} is in sight from ${first}`);
      assert.equal(dotSize(page, first, count), 1, `page ${page} is in full size`);
    }
    assert.deepEqual([seen[0], seen.at(-1)], [0, count - MOST_DOTS]);
    assert.ok(seen.every((at, i) => i === 0 || (at - seen[i - 1] >= 0 && at - seen[i - 1] <= 1)), seen.join());
    assert.equal(firstShown(count, count - 3, first), first);
    assert.equal(firstShown(count, 0, first), 0);
  });

  test("dots shrink towards an end that has more behind it", () => {
    const count = 40;
    const sizes = Array.from({ length: MOST_DOTS }, (_, i) => dotSize(10 + i, 10, count));
    assert.ok(sizes[0] < sizes[1] && sizes[1] < 1 && sizes[2] === 1, sizes.join());
    assert.deepEqual(sizes, [...sizes].reverse(), "the same on both sides");
    assert.equal(dotSize(0, 0, count), 1, "nothing before the first one");
    assert.equal(dotSize(count - 1, count - MOST_DOTS, count), 1, "nothing after the last one");
    assert.equal(dotSize(5, 10, count), 0);
  });

  test("on its way there is no jump in a dot's size", () => {
    const count = 40;
    for (const dot of [0, 1, 2, 11, 20, 28, 38, 39]) {
      let before = dotSize(dot, 0, count);
      for (let first = 0; first <= count - MOST_DOTS; first += 0.02) {
        const now = dotSize(dot, first, count);
        assert.ok(Math.abs(now - before) < 0.03, `dot ${dot} at ${first}: ${before} ${now}`);
        before = now;
      }
    }
  });
}

{
  const follow = (sense, places, end = 2000) => places.map((at) => sense.follow(at, end));

  test("going down the page folds the bar, and going up unfolds it, after a few px of either", () => {
    const sense = new ScrollSense(0);
    assert.deepEqual(follow(sense, [4, 8, 30, 60, 400]), [null, null, true, null, null]);
    assert.deepEqual(follow(sense, [396, 392, 370, 300]), [null, null, false, null]);
    assert.deepEqual(follow(sense, [304, 298, 303, 299]), [null, null, null, null]);
  });

  test("at the top of the page it is always unfolded", () => {
    const sense = new ScrollSense(0);
    sense.follow(100, 2000);
    assert.equal(sense.follow(0, 2000), false);
    const near = new ScrollSense(0);
    assert.equal(near.follow(18, 2000), true);
    assert.equal(near.follow(6, 2000), null);
    assert.equal(near.follow(0, 2000), false);
  });

  test("the bounce at either end of the page on iOS counts for nothing", () => {
    const sense = new ScrollSense(0);
    assert.deepEqual(follow(sense, [-40, -80, -30, 0]), [null, null, null, null]);
    sense.follow(1990, 2000);
    assert.deepEqual(follow(sense, [2000, 2060, 2090, 2030, 2000]), [null, null, null, null, null]);
  });

  test("a page that has nothing to scroll leaves it as it is", () => {
    const sense = new ScrollSense(0);
    assert.deepEqual(follow(sense, [30, 0, 30], 0), [null, null, null]);
  });

  test("unfolded it is the whole bar, and folded only the tab, which it never loses sight of", () => {
    const bar = { width: 360, tab: 70.4, center: 215.2, inset: 4 };
    assert.deepEqual(foldAt(bar, 0), { width: 360, shift: 0 });
    const folded = foldAt(bar, 1);
    assert.ok(Math.abs(folded.width - 78.4) < 1e-9 && Math.abs(folded.shift - (215.2 - 39.2)) < 1e-9, JSON.stringify(folded));
    let before = foldAt(bar, 0);
    for (let share = 0; share <= 1; share += 0.01) {
      const { width, shift } = foldAt(bar, share);
      assert.ok(width <= before.width && shift >= before.shift, "one way all the way");
      assert.ok(bar.center - shift - 35.2 >= -0.001 && bar.center - shift + 35.2 <= width + 0.001, `the tab is inside at ${share}`);
      before = { width, shift };
    }
  });

  test("the last tab stays inside as well, and so does the first", () => {
    for (const center of [39.2, 320.8]) {
      const bar = { width: 360, tab: 70.4, center, inset: 4 };
      for (let share = 0; share <= 1; share += 0.05) {
        const { width, shift } = foldAt(bar, share);
        assert.ok(center - shift - 35.2 >= 0 && center - shift + 35.2 <= width, `${center} at ${share}: ${width} ${shift}`);
      }
    }
  });
}

describe("back-entry", () => {
  let entries;
  let at;
  let hear;
  let waiting;

  function arrive() {
    const steps = waiting.splice(0);
    for (const by of steps) {
      if (!entries[at + by]) continue;
      at += by;
      let isStopped = false;
      hear?.({ stopImmediatePropagation: () => (isStopped = true) });
      heard.push(isStopped ? "stopped" : "heard");
    }
  }
  let heard;

  beforeEach(() => {
    entries = [{ href: "/a", state: { router: 7 } }];
    at = 0;
    hear = null;
    waiting = [];
    heard = [];
    globalThis.window = {
      history: {
        get state() {
          return entries[at].state;
        },
        pushState: (state) => {
          entries = [...entries.slice(0, at + 1), { href: entries[at].href, state }];
          at += 1;
        },
        back: () => waiting.push(-1),
      },
      location: {
        get href() {
          return entries[at].href;
        },
      },
      addEventListener: (_, listener) => (hear = listener),
      removeEventListener: () => (hear = null),
    };
  });
  afterEach(() => delete globalThis.window);

  function panel() {
    const said = [];
    const entry = new BackEntry((open) => {
      said.push(open);
      if (open) entry.open();
      else entry.close();
    });
    const deafen = entry.listen();
    return { entry, said, deafen };
  }

  test("an open panel has one entry, which keeps what the router wrote", () => {
    const { entry } = panel();
    entry.open();
    assert.equal(entries.length, 2);
    assert.equal(entries[1].state.router, 7);
  });

  test("back closes it, and the router doesn't hear of that", () => {
    const { entry, said } = panel();
    entry.open();
    window.history.back();
    arrive();
    assert.deepEqual([said, at, heard], [[false], 0, ["stopped"]]);
  });

  test("closed in another way it takes its entry along, and tells nobody", () => {
    const { entry, said } = panel();
    entry.open();
    entry.close();
    arrive();
    assert.deepEqual([said, at], [[], 0]);
  });

  test("opened again before the history has arrived, it ends with an entry", () => {
    const { entry, said } = panel();
    entry.open();
    entry.close();
    entry.open();
    entry.close();
    entry.open();
    assert.deepEqual(waiting, [-1], "it goes back once, however often it is closed");
    arrive();
    assert.deepEqual([said, at, entries.length, Boolean(window.history.state.skloPanel)], [[], 1, 2, true]);
  });

  test("a page that was chosen takes the place of the entry", () => {
    const { entry } = panel();
    entry.open();
    entry.leave();
    entry.close();
    assert.deepEqual(waiting, []);
    assert.equal(entry.yields(), true);
  });

  test("forward opens it again", () => {
    const { entry, said } = panel();
    entry.open();
    window.history.back();
    arrive();
    waiting.push(1);
    arrive();
    assert.deepEqual([said, entries.length], [[false, true], 2]);
  });

  test("what the history does while no panel is open is none of its business", () => {
    const { said } = panel();
    entries = [{ href: "/z", state: null }, ...entries];
    at = 1;
    window.history.back();
    arrive();
    assert.deepEqual([said, heard], [[], ["heard"]]);
  });
});

{
  class Box extends EventTarget {
    children = [];
    inert = false;
    constructor(name, ...children) {
      super();
      this.name = name;
      for (const child of children) this.append(child);
    }
    append(child) {
      this.children.push(child);
    }
    contains(other) {
      return other === this || this.children.some((child) => child.contains(other));
    }
  }
  let page;
  let body;
  let savedGlobals;

  const { openOverlay } = await import("../src/components/overlays.ts");

  const key = (name, extra = {}) => {
    const event = new Event("keydown", { cancelable: true });
    Object.assign(event, { key: name, ...extra });
    window.dispatchEvent(event);
    return event;
  };
  const press = (target) => {
    const event = new Event("pointerdown");
    Object.defineProperty(event, "target", { value: target });
    window.dispatchEvent(event);
  };
  const reaches = (type, detail = 1) => {
    const event = new Event(type, { cancelable: true });
    Object.assign(event, { detail });
    let isStopped = false;
    event.stopPropagation = () => (isStopped = true);
    window.dispatchEvent(event);
    return !isStopped && !event.defaultPrevented;
  };
  const overlay = (name, options = {}) => {
    const root = new Box(name);
    body.append(root);
    const heard = [];
    const close = openOverlay({ holds: (node) => root.contains(node), dismiss: () => heard.push("closed"), root, ...options });
    return { root, heard, close };
  };

  describe("overlays", () => {
    beforeEach(() => {
      savedGlobals = ["window", "document", "requestAnimationFrame", "Node"].map(
        (name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)],
      );
      page = new Box("page");
      body = new Box("body", page);
      globalThis.window = new EventTarget();
      globalThis.document = { body };
    });

    afterEach(() => {
      for (const [name, descriptor] of savedGlobals) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete globalThis[name];
      }
    });

  test("Escape and a press outside go to the topmost panel that is open", () => {
    const under = overlay("popover");
    const over = overlay("menu");
    assert.ok(key("Escape").defaultPrevented);
    assert.deepEqual([under.heard, over.heard], [[], ["closed"]], "Escape closes one at a time");
    press(over.root);
    assert.deepEqual([under.heard, over.heard], [[], ["closed"]], "a press on it leaves both alone");
    press(under.root);
    assert.deepEqual([under.heard, over.heard], [[], ["closed", "closed"]], "a press on the one below closes the one above");
    over.close();
    press(page);
    assert.deepEqual(under.heard, ["closed"]);
    under.close();
    assert.equal(key("Escape").defaultPrevented, false, "nothing is open any more");
  });

  test("Escape that something else has used, or that ends an input method's word, closes nothing", () => {
    const panel = overlay("popover");
    const early = (event) => event.preventDefault();
    const event = new Event("keydown", { cancelable: true });
    Object.assign(event, { key: "Escape" });
    early(event);
    window.dispatchEvent(event);
    key("Escape", { isComposing: true });
    assert.deepEqual(panel.heard, []);
    panel.close();
  });

  test("a modal panel is alone: what is behind it is inert, and a press there reaches nothing below", () => {
    const popover = overlay("popover");
    const already = new Box("already inert");
    already.inert = true;
    body.append(already);
    const alert = overlay("alert", { modal: true });
    assert.deepEqual([page.inert, popover.root.inert, alert.root.inert], [true, true, false]);
    press(page);
    assert.deepEqual([popover.heard, alert.heard], [[], ["closed"]], "the popover under an alert stays");
    alert.close();
    assert.deepEqual([page.inert, popover.root.inert, already.inert], [false, false, true], "each as it was before");
    popover.close();
  });

  test("a press beside a modal panel closes it, and does nothing else to the page", () => {
    const closing = (options) => {
      const panel = overlay("panel", options);
      press(page);
      panel.close();
      return panel.heard.length;
    };
    assert.equal(closing({ modal: true }), 1);
    assert.equal(reaches("click", 0), true, "a key or a script that clicks is no part of the press");
    assert.deepEqual([reaches("mousedown"), reaches("click")], [false, false]);
    assert.deepEqual([reaches("mousedown"), reaches("click")], [true, true], "the next press is for the page");

    closing({ modal: true });
    press(page);
    assert.equal(reaches("click"), true, "the first press never clicked, and this is another one");

    closing({});
    assert.equal(reaches("click"), true, "beside a menu or a popover the page can be used");
  });

  test("two modal panels that close in the order they opened leave the page usable, and not before", () => {
    const first = overlay("sheet", { modal: true });
    const second = overlay("alert", { modal: true });
    assert.deepEqual([first.root.inert, second.root.inert], [true, false]);
    first.close();
    assert.equal(page.inert, true, "the second one is still there");
    second.close();
    assert.deepEqual([page.inert, first.root.inert], [false, false]);
  });

  test("what opens as a menu closes knows where the focus is going", async () => {
    const { focusedNow, giveBackFocus } = await import("../src/components/overlays.ts");
    const body = {};
    const button = { focus() { document.activeElement = button; } };
    const frames = [];
    globalThis.document = { ...globalThis.document, body, activeElement: body };
    globalThis.requestAnimationFrame = (callback) => frames.push(callback);
    assert.equal(focusedNow(), null, "nothing has it");
    giveBackFocus(null, button);
    assert.equal(focusedNow(), button);
    for (const frame of frames) frame();
    assert.equal(document.activeElement, button);
    document.activeElement = body;
    assert.equal(focusedNow(), null, "it has arrived, and gone elsewhere since");
  });

  test("Shift+Tab goes back from the button that was pressed, not to it again", async () => {
    const { loopTab } = await import("../src/components/overlays.ts");
    globalThis.Node = { DOCUMENT_POSITION_PRECEDING: 2, DOCUMENT_POSITION_FOLLOWING: 4 };
    let at = 0;
    const element = (name, ...children) => {
      const made = Object.assign(new Box(name, ...children), {
        place: at++,
        tabIndex: 0,
        matches: () => false,
        getClientRects: () => [{}],
        focus: () => (document.activeElement = made),
        compareDocumentPosition: (other) => (other.place < made.place ? 2 : 4),
      });
      return made;
    };
    const close = element("close");
    const label = element("the label of Done");
    const done = element("done", label);
    const last = element("last");
    const panel = Object.assign(new Box("panel", close, done, last), { querySelectorAll: () => [close, done, last] });
    body.append(panel);
    globalThis.document = { body, activeElement: null };
    const release = openOverlay({ holds: (node) => panel.contains(node), dismiss() {}, root: panel });
    const tab = (from, shiftKey) => {
      document.activeElement = from;
      let isOurs = false;
      loopTab({ key: "Tab", shiftKey, preventDefault: () => (isOurs = true) }, panel);
      return [isOurs, document.activeElement.name];
    };
    press(label);
    assert.deepEqual(tab(panel, true), [true, "close"]);
    assert.deepEqual(tab(done, true), [true, "close"]);
    assert.deepEqual(tab(done, false), [false, "done"], "on from there every browser finds the next one");
    assert.deepEqual(tab(last, true), [false, "last"], "and back from where nothing was pressed");
    release();
  });
  });
}
