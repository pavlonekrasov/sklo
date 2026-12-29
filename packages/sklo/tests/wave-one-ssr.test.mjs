import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";

// The server knows nothing of the page behind, the pointer or the window: controls come out whole and usable.
const lib = await import(new URL("../dist/index.js", import.meta.url));
const { GlassAlert, GlassButton, GlassMenu, GlassPopover, GlassSearchField, GlassToolbar } = lib;

test("the server renders a toolbar whose buttons can be used, with one piece of glass for each group", () => {
  const html = renderToString(
    h(GlassToolbar, { "aria-label": "Tools" },
      h(GlassToolbar.Group, { "aria-label": "Style" },
        h(GlassButton, { iconOnly: true, "aria-label": "Bold", "aria-pressed": true }),
        h(GlassMenu, null, h(GlassMenu.Trigger, null, "More"), h(GlassMenu.Content, null, h(GlassMenu.Item, null, "One")))),
      h(GlassToolbar.Spacer),
      h(GlassButton, { prominent: true }, "Done")),
  );
  assert.match(html, /role="toolbar" aria-label="Tools"/);
  assert.equal(html.match(/sklo-gl-canvas/g).length, 2, "the group and the button beside it, not the ones in the group");
  assert.doesNotMatch(html, /tabindex="-1"/i, "every button can be reached until the page is there");
  assert.doesNotMatch(html, /role="menu"/);
});

test("a search field is a form with a name, and its cancel button is there but out of sight", () => {
  const html = renderToString(h(GlassSearchField, { placeholder: "Find a page", defaultValue: "glass" }));
  assert.match(html, /<form role="search"/);
  assert.match(html, /<input[^>]*aria-label="Find a page"[^>]*value="glass"/);
  assert.match(html, /aria-label="Cancel"/);
  assert.match(html, /aria-label="Clear"/);
});

test("closed panels leave nothing in the page but their buttons", () => {
  const popover = renderToString(h(GlassPopover, null, h(GlassPopover.Trigger, null, "Options"), h(GlassPopover.Content, null, "Text")));
  assert.match(popover, /aria-haspopup="dialog" aria-expanded="false"/);
  assert.doesNotMatch(popover, /role="dialog"/);
  for (const open of [false, true]) {
    const alert = h(GlassAlert, { open, onOpenChange() {}, title: "Delete?" }, h(GlassAlert.Cancel, null, "Cancel"));
    assert.equal(renderToString(alert), "", "an alert needs a page to stand on");
  }
});

test("a part without its whole says what is missing", () => {
  assert.throws(() => renderToString(h(GlassPopover.Content, null, "Text")), /GlassPopover subcomponents must be rendered inside <GlassPopover>/);
  assert.throws(() => renderToString(h(GlassMenu.Item, null, "Text")), /GlassMenu subcomponents must be rendered inside <GlassMenu>/);
});

test("a prominent button has its white label and its colour, whatever the glass around it is", () => {
  const optics = { tintColor: "#404040", bodyOpacity: 0.2, foreground: "dark" };
  const html = renderToString(h(GlassToolbar, { "aria-label": "Note", adaptiveContrast: false, optics }, h(GlassButton, { prominent: true }, "Done"), h(GlassButton, null, "View")));
  const [done, view] = html.split("<button").slice(1);
  assert.match(done, /data-fg="light"/);
  assert.match(view, /data-fg="dark"/);
});
