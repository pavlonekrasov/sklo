// How well what is on the glass can be read, measured from pictures of the page.

/**
 * The contrast of each of `parts` against the middle colour of what it stands on. Runs in the page. With a picture that
 * is `bare` of the text, that is what is under its letters, and otherwise what is `around` it.
 */
const ratios = async ({ png, bare, parts }) => {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const load = async (base64) => {
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    canvas.width = image.width;
    canvas.height = image.height;
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, image.width, image.height);
  };
  const { data, width, height } = await load(png);
  const { data: ground } = bare ? await load(bare) : { data };
  ctx.globalCompositeOperation = "copy";
  const linear = (v) => (v <= 10 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4);
  const luminance = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

  /** The pixels that the letters cover. None if they can't be told from what they stand on. */
  const letters = () => {
    const by = (i) => Math.max(...[0, 1, 2].map((c) => Math.abs(data[i + c] - ground[i + c])));
    let most = 0;
    for (let i = 0; i < data.length; i += 4) most = Math.max(most, by(i));
    const covered = [];
    if (most > 12) for (let i = 0; i < data.length; i += 4) if (by(i) > most / 2) covered.push(i);
    return covered;
  };
  const middle = (at) => [0, 1, 2].map((c) => at.map((i) => ground[i + c]).sort((a, b) => a - b)[at.length >> 1]);

  return parts.map(({ color, opacity, box: [left, top, right, bottom], around = 0 }) => {
    const near = [];
    for (let y = Math.max(0, Math.round(top) - around); y < Math.min(height, Math.round(bottom) + around); y++) {
      for (let x = Math.max(0, Math.round(left) - around); x < Math.min(width, Math.round(right) + around); x++) {
        if (!around || x < left || x >= right || y < top || y >= bottom) near.push((y * width + x) * 4);
      }
    }
    const covered = bare ? letters() : [];
    const under = middle(covered.length ? covered : near);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    const alpha = (a / 255) * opacity;
    const text = [r, g, b].map((v, c) => v * alpha + under[c] * (1 - alpha));
    const [hi, lo] = [luminance(text), luminance(under)].sort((x, y) => y - x);
    return { ratio: +((hi + 0.05) / (lo + 0.05)).toFixed(2), text: text.map(Math.round), under };
  });
};

const shoot = async (page, options) => (await page.screenshot({ scale: "css", ...options })).toString("base64");

/** The colour of the text of `el`, the ink of the glass under it, and as much of its box as is in sight. */
const look = (el) => {
  const inSight = () => {
    let { left, top, right, bottom } = el.getBoundingClientRect();
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
      if (getComputedStyle(up).overflow === "visible") continue;
      const room = up.getBoundingClientRect();
      [left, top, right, bottom] = [Math.max(left, room.left), Math.max(top, room.top), Math.min(right, room.right), Math.min(bottom, room.bottom)];
    }
    // Every pixel that it touches.
    return [Math.floor(Math.max(left, 0)), Math.floor(Math.max(top, 0)), Math.ceil(Math.min(right, innerWidth)), Math.ceil(Math.min(bottom, innerHeight))];
  };
  let box = inSight();
  if (box[2] <= box[0] || box[3] <= box[1]) {
    el.scrollIntoView({ block: "nearest" });
    box = inSight();
  }
  const placeholder = el.matches("input:placeholder-shown") ? getComputedStyle(el, "::placeholder") : null;
  const { color } = placeholder ?? getComputedStyle(el);
  return { box, color, opacity: Number(placeholder?.opacity ?? 1) || 1, fg: el.closest("[data-fg]")?.dataset.fg };
};

/** Takes the text away and leaves everything else, or brings it back. */
const hide = (el, isHidden) => {
  for (const [name, value] of [["-webkit-text-fill-color", "transparent"], ["text-shadow", "none"]]) {
    if (isHidden) el.style.setProperty(name, value, "important");
    else el.style.removeProperty(name);
  }
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
};

/** How far two readings may be apart and still be the same. */
const SAME = 3;

/**
 * The contrast of the text of `part` against the middle colour under its letters, both as they are on the screen. The glass
 * turns its ink when it hears about the page behind it, so this looks until it sees the same thing twice.
 */
export async function contrastOf(page, part) {
  let last = null;
  for (let i = 0; i < 25; i++) {
    const before = await part.evaluate(look);
    const [left, top, right, bottom] = before.box;
    const [width, height] = [right - left, bottom - top];
    const clip = { x: left, y: top, width, height };
    const png = await shoot(page, { clip });
    await part.evaluate(hide, true);
    const bare = await shoot(page, { clip });
    await part.evaluate(hide, false);
    const after = await part.evaluate(look);
    if (JSON.stringify(before) === JSON.stringify(after)) {
      const [now] = await page.evaluate(ratios, { png, bare, parts: [{ ...before, box: [0, 0, width, height] }] });
      if (last?.text.concat(last.under).every((v, c) => Math.abs(v - [...now.text, ...now.under][c]) <= SAME)) return now;
      last = now;
    } else last = null;
    await page.waitForTimeout(60);
  }
  return last ?? { ratio: 0, text: [], under: [] };
}

/** Every label and icon in sight on a pane, but not what is disabled, with its contrast against what is around it. */
async function readOnGlass(page) {
  const parts = await page.evaluate(() => {
    const found = [];
    for (const surface of document.querySelectorAll(".sklo-glass-surface")) {
      const add = (kind, el, name, rect, style = getComputedStyle(el)) => {
        if (el.closest(":disabled, [aria-disabled=true], [inert]") || rect.width < 1 || rect.height < 1) return;
        const at = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
        if (!surface.contains(at) || getComputedStyle(el).visibility === "hidden") return;
        let opacity = kind === "placeholder" ? Number(style.opacity) : 1;
        for (let up = el; up !== surface.parentElement; up = up.parentElement) opacity *= Number(getComputedStyle(up).opacity);
        if (opacity < 0.05) return;
        const { left, top, right, bottom } = rect;
        found.push({ kind, name: name?.trim().slice(0, 24), color: style.color, opacity, box: [left, top, right, bottom], around: kind === "placeholder" ? 0 : 3 });
      };
      const texts = document.createTreeWalker(surface, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const node = texts.currentNode;
        if (!node.data.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        add("label", node.parentElement, node.data, range.getClientRects()[0] ?? new DOMRect());
      }
      for (const icon of surface.querySelectorAll("svg")) {
        const owner = icon.closest("[aria-label], button, a, [role]");
        add("icon", icon, owner?.getAttribute("aria-label") ?? owner?.textContent, icon.getBoundingClientRect());
      }
      for (const input of surface.querySelectorAll("input:placeholder-shown")) add("placeholder", input, input.placeholder, input.getBoundingClientRect(), getComputedStyle(input, "::placeholder"));
    }
    return found;
  });
  const read = await page.evaluate(ratios, { png: await shoot(page), parts });
  return parts.map(({ kind, name }, i) => ({ kind, name, ...read[i] }));
}

/** The least that a label and an icon may have. */
const LEAST = { label: 4.5, placeholder: 4.5, icon: 3 };

/** How many of them there are, and those that can't be read. */
export async function weakOnGlass(page) {
  const all = await readOnGlass(page);
  const weak = all.filter(({ kind, ratio }) => !(ratio >= LEAST[kind]));
  return { read: all.length, weak: weak.map(({ name, ratio, text, under }) => `${name} ${ratio} (${text} on ${under})`) };
}
