/**
 * A page small enough to run in Node: elements with a box, computed styles and text, that scroll and
 * stick like the real ones. Just what `SceneCapture` reads.
 */

const INITIAL = {
  display: "block",
  visibility: "visible",
  opacity: "1",
  position: "static",
  zIndex: "auto",
  overflowX: "visible",
  overflowY: "visible",
  transform: "none",
  filter: "none",
  perspective: "none",
  contain: "none",
  isolation: "auto",
  mixBlendMode: "normal",
  clipPath: "none",
  maskImage: "none",
  color: "rgb(0, 0, 0)",
  backgroundColor: "rgba(0, 0, 0, 0)",
  backgroundImage: "none",
  backgroundSize: "auto",
  backgroundPosition: "0% 0%",
  backgroundRepeat: "repeat",
  backgroundAttachment: "scroll",
  backgroundClip: "border-box",
  boxShadow: "none",
  fontSize: "16px",
  fontFamily: "sans-serif",
  textTransform: "none",
};
const EDGES = /^(border(Top|Right|Bottom|Left)Width|border\w+Radius|padding\w+)$/;

const view = { width: 1000, height: 800, x: 0, y: 0 };

class FakeNode {
  parentElement = null;
  nodeType = 1;
  get nextSibling() {
    const { childNodes } = this.parentElement ?? { childNodes: [] };
    return childNodes[childNodes.indexOf(this) + 1] ?? null;
  }
}

class FakeText extends FakeNode {
  nodeType = 3;
  constructor(text) {
    super();
    this.textContent = text;
  }
}

/** `element` and everything it is in. */
function* upFrom(element) {
  for (let el = element; el; el = el.parentElement) yield el;
}

class FakeElement extends FakeNode {
  childNodes = [];
  scrollTop = 0;
  scrollLeft = 0;
  isConnected = true;
  constructor({ box = [0, 0, 0, 0], css = {}, className = "", attrs = {} } = {}, children = []) {
    super();
    const [x, y, width, height] = box;
    Object.assign(this, { box: { x, y, width, height }, css, attrs, classes: className.split(" ").filter(Boolean) });
    this.append(...children);
  }
  append(...nodes) {
    for (const node of nodes) {
      const child = typeof node === "string" ? new FakeText(node) : node;
      child.parentElement = this;
      this.childNodes.push(child);
    }
  }
  remove() {
    const { childNodes } = this.parentElement;
    childNodes.splice(childNodes.indexOf(this), 1);
    this.parentElement = null;
  }
  get localName() {
    return this instanceof FakeFrame ? "iframe" : "div";
  }
  hasAttribute(name) {
    return name in this.attrs;
  }
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  get children() {
    return this.childNodes.filter((node) => node.nodeType === 1);
  }
  get firstElementChild() {
    return this.children[0] ?? null;
  }
  get nextElementSibling() {
    const { children } = this.parentElement ?? { children: [] };
    const at = children.indexOf(this);
    return at < 0 ? null : (children[at + 1] ?? null);
  }
  matches(selector) {
    return selector.split(",").some((part) => {
      const one = part.trim();
      if (one.startsWith(".")) return this.classes.includes(one.slice(1));
      return one.startsWith("[") && one.slice(1, -1) in this.attrs;
    });
  }
  /** `box` is where it lies on the page; `css.top` is where a sticky element stops. */
  getBoundingClientRect() {
    let { x: left, y: top } = this.box;
    const { width, height } = this.box;
    let fixed = false;
    for (const el of upFrom(this)) {
      if (el.css.position === "fixed") fixed = true;
      if (el !== this && !fixed) {
        left -= el.scrollLeft;
        top -= el.scrollTop;
      }
    }
    if (!fixed) {
      left -= view.x;
      top -= view.y;
    }
    for (const el of upFrom(this)) {
      if (el.css.position !== "sticky") continue;
      const held = Math.max(0, Number.parseFloat(el.css.top) - (el.box.y - view.y));
      top += held;
    }
    return { left, top, x: left, y: top, width, height, right: left + width, bottom: top + height };
  }
}

export class FakeImage extends FakeElement {
  complete = true;
  naturalWidth = 100;
  naturalHeight = 50;
  currentSrc = "https://example.test/a.png";
  addEventListener() {}
  get offsetWidth() {
    return this.box.width;
  }
  get offsetHeight() {
    return this.box.height;
  }
}
export class FakeVideo extends FakeElement {}
/** What is on it is a number, `look`. */
export class FakeCanvas extends FakeElement {
  look = 0;
  width = 100;
  height = 50;
  get offsetWidth() {
    return this.box.width;
  }
  get offsetHeight() {
    return this.box.height;
  }
}
export class FakeFrame extends FakeElement {}
class FakeSvg extends FakeElement {}

/** A Canvas 2D context that draws nothing, but takes on the `look` of the canvases it is given. */
function drawing() {
  const canvas = { width: 0, height: 0, look: 0 };
  const known = {
    canvas,
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    drawImage: (source) => void (canvas.look = source.look ?? 0),
    getImageData: () => {
      throw new Error("A frame waits for the GPU");
    },
  };
  return new Proxy(known, { get: (own, name) => own[name] ?? (() => ({})), set: () => true });
}

/** The text of the last `selectNodeContents`, one line high, across the element it is in. */
class FakeRange {
  selectNodeContents(node) {
    this.node = node;
  }
  getClientRects() {
    const { left, top, width } = this.node.parentElement.getBoundingClientRect();
    return [{ left, top, right: left + width, bottom: top + 16, x: left, y: top, width, height: 16 }];
  }
}

export const el = (options, ...children) => new FakeElement(options, children);
export const image = (options) => Object.assign(new FakeImage(options), options.props);
export const frame = (options) => new FakeFrame(options);
export const canvas = (options) => new FakeCanvas(options);

/** Makes `html > body` with `children` the page; returns its body and how to scroll it. */
export function page(children, { html = {}, body = {} } = {}) {
  Object.assign(view, { x: 0, y: 0 });
  const box = [0, 0, view.width, 5000];
  const bodyEl = el({ box, css: body }, ...children);
  const htmlEl = el({ box, css: html }, bodyEl);
  globalThis.document = {
    documentElement: htmlEl,
    body: bodyEl,
    createRange: () => new FakeRange(),
    createElement: () => ({ width: 0, height: 0, getContext: drawing }),
  };
  return { body: bodyEl, scrollTo: (y) => (view.y = y) };
}

Object.assign(globalThis, {
  location: { origin: "https://example.test", href: "https://example.test/" },
  /** An image from somewhere else, which never arrives. */
  Image: class {
    complete = false;
  },
  HTMLElement: FakeElement,
  HTMLImageElement: FakeImage,
  HTMLVideoElement: FakeVideo,
  HTMLCanvasElement: FakeCanvas,
  HTMLIFrameElement: FakeFrame,
  SVGSVGElement: FakeSvg,
  window: {
    get innerWidth() {
      return view.width;
    },
    get innerHeight() {
      return view.height;
    },
    get scrollX() {
      return view.x;
    },
    get scrollY() {
      return view.y;
    },
    devicePixelRatio: 1,
  },
  getComputedStyle: ({ css }) =>
    new Proxy(css, {
      get: (own, name) => own[name] ?? INITIAL[name] ?? (EDGES.test(name) ? "0px" : ""),
    }),
});

/** An atlas that holds `texels` in all and hands out one spot per bitmap. */
export class FakeAtlas {
  generation = 0;
  bytes = 0;
  placed = new Map();
  /** What each picture last looked like. */
  looks = new Map();
  constructor(texels = Infinity) {
    this.room = texels;
  }
  get used() {
    return [...this.placed.values()].reduce((sum, { width, height }) => sum + width * height, 0);
  }
  put(id, source, width, height) {
    if (!this.placed.has(id) && this.used + width * height > this.room) return null;
    const spot = { page: 0, x: 0, y: 0, width, height, pageWidth: 2048, pageHeight: 2048 };
    this.placed.set(id, spot);
    this.looks.set(id, source.look ?? 0);
    return spot;
  }
  /** Its pixels as they are now, for whoever asks for them later. */
  glance(id) {
    const pixels = Uint8Array.of(this.looks.get(id), 0, 0, 255);
    return { take: () => pixels };
  }
  get(id) {
    return this.placed.get(id) ?? null;
  }
  release(id) {
    this.placed.delete(id);
  }
  maybeCompact() {
    return false;
  }
}
