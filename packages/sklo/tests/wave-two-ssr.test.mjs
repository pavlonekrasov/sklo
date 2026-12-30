import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";

// Sheets, action sheets and sidebars on the server, which knows nothing of the page or the window.
const { GlassActionSheet, GlassButton, GlassSheet, GlassSidebar } = await import(new URL("../dist/index.js", import.meta.url));

const labels = (html) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(([, inside]) => inside.replace(/<[^>]*>/g, ""));

test("a closed panel leaves nothing in the page but its button", () => {
  const ask = renderToString(h(GlassActionSheet, null, h(GlassActionSheet.Trigger, null, "Close"), h(GlassActionSheet.Content, { title: "Keep it?" })));
  const bar = renderToString(h(GlassSidebar, null, h(GlassSidebar.Trigger, null, "Pages"), h(GlassSidebar.Content, null, "Text")));
  for (const html of [ask, bar]) {
    assert.match(html, /aria-haspopup="dialog" aria-expanded="false"/);
    assert.doesNotMatch(html, /role="dialog"/);
  }
  for (const open of [false, true]) {
    assert.equal(renderToString(h(GlassSheet, { open, onOpenChange() {}, title: "Notes" }, "Text")), "", "a sheet needs a page to stand on");
  }
});

test("on an action sheet what destroys comes first and Cancel last, however they are written", () => {
  const { Action, Cancel, Content, Trigger } = GlassActionSheet;
  const html = renderToString(
    h(GlassActionSheet, { defaultOpen: true },
      h(Trigger, null, "Close"),
      h(Content, { title: "Keep it?", message: "Nobody has it yet." },
        h(Cancel, null, "Cancel"), h(Action, null, "Save"), h(Action, { destructive: true }, "Delete"))),
  );
  assert.deepEqual(labels(html), ["Close", "Delete", "Save", "Cancel"]);
  assert.match(html, /<h2[^>]*>Keep it\?<\/h2>/);
  assert.match(html, /aria-describedby=/);
});

test("a sidebar is a dialog with a navigation, its sections have names, and what has an address is a link", () => {
  const { Content, Item, Section, Trigger } = GlassSidebar;
  const html = renderToString(
    h(GlassSidebar, { defaultOpen: true, onNavigate() {} },
      h(Trigger, { iconOnly: true, "aria-label": "Pages" }),
      h(Content, null,
        h(Section, { title: "Library" }, h(Item, { href: "/notes", current: true }, "Notes"), h(Item, { href: "/old", disabled: true }, "Old")),
        h(Section, { "aria-label": "More" }, h(Item, null, "Empty bin")))),
  );
  assert.match(html, /role="dialog" aria-modal="true"/);
  assert.match(html, /<nav class="sklo-sidebar__nav" aria-labelledby="([^"]+)"/);
  const [, title] = html.match(/<section aria-labelledby="([^"]+)"/);
  assert.ok(html.includes(`<h2 id="${title}"`), "a section is named by its title");
  assert.match(html, /<section aria-label="More"/);
  assert.match(html, /<li><a href="\/notes"[^>]*aria-current="page"/);
  assert.equal(html.match(/<a /g).length, 1, "one that can't be used is no link");
  assert.deepEqual(labels(html).slice(1), ["Old", "Empty bin"]);
});

test("a part without its whole says what is missing", () => {
  assert.throws(() => renderToString(h(GlassSidebar.Item, { href: "/" }, "Home")), /GlassSidebar subcomponents must be rendered inside <GlassSidebar>/);
  assert.throws(() => renderToString(h(GlassActionSheet.Content, null, "Text")), /GlassActionSheet subcomponents must be rendered inside <GlassActionSheet>/);
});

test("a button in a sheet's title line is one of the library's own", () => {
  assert.doesNotThrow(() => renderToString(h(GlassSheet, { open: true, onOpenChange() {}, title: "Notes", action: h(GlassButton, { prominent: true }, "Done") })));
});
