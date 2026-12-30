import assert from "node:assert/strict";
import test from "node:test";

/** Enough of a page for a press and a key: elements that know their children, and a window that listens. */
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
const page = new Box("page");
const body = new Box("body", page);
globalThis.window = new EventTarget();
globalThis.document = { body };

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
/** What is left of `type` for the page: whether it gets there, and may do what it usually does. */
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
  // The page heard it first.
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
  // A finger clicks once it is up. By then the panel has let go of the page.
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
  // A row was chosen: the menu can't be used any more, and its button has yet to get the focus.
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
  /** As much of an element as Tab needs. Its place in the document is when it was made. */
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
  // Safari leaves the focus on the panel, and WebKit on Linux puts it on the button. From there it would go to the button again.
  assert.deepEqual(tab(panel, true), [true, "close"]);
  assert.deepEqual(tab(done, true), [true, "close"]);
  assert.deepEqual(tab(done, false), [false, "done"], "on from there every browser finds the next one");
  assert.deepEqual(tab(last, true), [false, "last"], "and back from where nothing was pressed");
  release();
});
