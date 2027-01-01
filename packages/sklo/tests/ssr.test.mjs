import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";

// The server knows nothing of the page behind, the pointer or the window: controls come out whole and usable.
const {
  GlassActionSheet,
  GlassAlert,
  GlassButton,
  GlassContextMenu,
  GlassMenu,
  GlassPageControl,
  GlassPopover,
  GlassSearchField,
  GlassSelect,
  GlassSheet,
  GlassSidebar,
  GlassSlider,
  GlassStepper,
  GlassTabBar,
  GlassToolbar,
} = await import(new URL("../dist/index.js", import.meta.url));

const labels = (html) => [...html.matchAll(/<button[^>]*>(.*?)<\/button>/g)].map(([, inside]) => inside.replace(/<[^>]*>/g, ""));
const orders = [{ id: "new", label: "Newest first" }, { id: "old", label: "Oldest first" }];
const tabs = [{ id: "home", label: "Home" }, { id: "you", label: "You" }];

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

test("closed popovers, alerts, action sheets, sidebars and sheets leave nothing in the page but their buttons", () => {
  const popover = renderToString(h(GlassPopover, null, h(GlassPopover.Trigger, null, "Options"), h(GlassPopover.Content, null, "Text")));
  const ask = renderToString(h(GlassActionSheet, null, h(GlassActionSheet.Trigger, null, "Close"), h(GlassActionSheet.Content, { title: "Keep it?" })));
  const bar = renderToString(h(GlassSidebar, null, h(GlassSidebar.Trigger, null, "Pages"), h(GlassSidebar.Content, null, "Text")));
  for (const html of [popover, ask, bar]) {
    assert.match(html, /aria-haspopup="dialog" aria-expanded="false"/);
    assert.doesNotMatch(html, /role="dialog"/);
  }
  for (const open of [false, true]) {
    const alert = h(GlassAlert, { open, onOpenChange() {}, title: "Delete?" }, h(GlassAlert.Cancel, null, "Cancel"));
    assert.equal(renderToString(alert), "", "an alert needs a page to stand on");
    assert.equal(renderToString(h(GlassSheet, { open, onOpenChange() {}, title: "Notes" }, "Text")), "", "a sheet needs a page to stand on");
  }
});

test("a part without its whole says what is missing", () => {
  assert.throws(() => renderToString(h(GlassPopover.Content, null, "Text")), /GlassPopover subcomponents must be rendered inside <GlassPopover>/);
  assert.throws(() => renderToString(h(GlassMenu.Item, null, "Text")), /GlassMenu subcomponents must be rendered inside <GlassMenu>/);
  assert.throws(() => renderToString(h(GlassSidebar.Item, { href: "/" }, "Home")), /GlassSidebar subcomponents must be rendered inside <GlassSidebar>/);
  assert.throws(() => renderToString(h(GlassActionSheet.Content, null, "Text")), /GlassActionSheet subcomponents must be rendered inside <GlassActionSheet>/);
});

test("a prominent button has its white label and its colour, whatever the glass around it is", () => {
  const optics = { tintColor: "#404040", bodyOpacity: 0.2, foreground: "dark" };
  const html = renderToString(h(GlassToolbar, { "aria-label": "Note", adaptiveContrast: false, optics }, h(GlassButton, { prominent: true }, "Done"), h(GlassButton, null, "View")));
  const [done, view] = html.split("<button").slice(1);
  assert.match(done, /data-fg="light"/);
  assert.match(view, /data-fg="dark"/);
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

test("a button in a sheet's title line is one of the library's own", () => {
  assert.doesNotThrow(() => renderToString(h(GlassSheet, { open: true, onOpenChange() {}, title: "Notes", action: h(GlassButton, { prominent: true }, "Done") })));
});

test("a select says what is chosen, is as wide as any option, and goes with a form", () => {
  const html = renderToString(h(GlassSelect, { items: orders, defaultValue: "old", name: "order", "aria-label": "Sort by" }));
  assert.match(html, /<button[^>]*role="combobox"[^>]*>/);
  for (const has of [/aria-haspopup="listbox"/, /aria-expanded="false"/]) assert.match(html, has);
  assert.match(html, /<span>Newest first<\/span><span data-current="true">Oldest first<\/span>/, "both options hold its width open");
  assert.match(html, /<input type="hidden" name="order" value="old"\/>/);
  assert.doesNotMatch(html, /role="listbox"/, "the list comes when it is opened");
  assert.doesNotMatch(renderToString(h(GlassSelect, { items: orders, name: "order", disabled: true })), /type="hidden"/);
  const empty = renderToString(h(GlassSelect, { items: orders, placeholder: "Choose" }));
  assert.match(empty, /<span class="sklo-select__placeholder" data-current="true">Choose<\/span>/);
});

test("a context menu leaves nothing in the page but what it is about", () => {
  const html = renderToString(
    h(GlassContextMenu, null, h(GlassContextMenu.Trigger, { className: "photo" }, "A lake"), h(GlassContextMenu.Content, null, h(GlassContextMenu.Item, null, "Copy"))),
  );
  assert.equal(html, '<div class="sklo-context-menu__area photo">A lake</div>');
  assert.throws(() => renderToString(h(GlassContextMenu.Trigger)), /GlassContextMenu subcomponents must be rendered inside <GlassContextMenu>/);
});

test("a stepper is one spin button, and the button that would go past an end is off", () => {
  const html = renderToString(h(GlassStepper, { value: 1, min: 1, max: 9, name: "copies", "aria-label": "Copies" }));
  assert.match(html, /role="spinbutton" tabindex="0" aria-valuenow="1" aria-valuemin="1" aria-valuemax="9"/i);
  const [less, more] = html.match(/<button[^>]*>/g);
  assert.match(less, /disabled=""[^>]*aria-label="Decrease"|aria-label="Decrease"[^>]*disabled=""/);
  assert.doesNotMatch(more, /disabled/);
  assert.match(html, /<input type="hidden" name="copies" value="1"\/>/);
  assert.doesNotMatch(renderToString(h(GlassStepper)), /aria-value(min|max)/, "no ends, none said");
});

test("a page control counts from one, shows eleven dots at most, and nothing for one page", () => {
  const html = renderToString(h(GlassPageControl, { count: 5, page: 1, "aria-label": "Photos" }));
  assert.match(html, /role="slider"/);
  assert.match(html, /aria-valuemin="1" aria-valuemax="5" aria-valuenow="2" aria-valuetext="2 of 5"/);
  assert.equal(html.match(/sklo-pages__dot/g).length, 5);
  const width = (count) => Number(renderToString(h(GlassPageControl, { count })).match(/sklo-pages__row" style="width:(\d+)px/)[1]);
  assert.equal(width(40), width(11));
  assert.ok(width(5) < width(11));
  for (const count of [0, 1, NaN, -3]) assert.equal(renderToString(h(GlassPageControl, { count })), "", String(count));
});

test("a tab bar is what it was until it folds or has an accessory", () => {
  const bar = (more) => renderToString(h(GlassTabBar, { items: tabs, value: "home", onChange() {}, className: "dock", ...more }));
  const plain = bar();
  assert.equal(bar({ minimizeOnScroll: false, accessory: undefined }), plain);
  assert.equal(plain.match(/<div [^>]*role="tablist"[^>]*>/)[0].includes("dock"), true, "the class is on the bar itself");
  const folding = bar({ minimizeOnScroll: true, accessory: "Clair de lune" });
  assert.equal(folding.match(/role="tablist"/g).length, 1);
  assert.equal(folding.match(/dock/g).length, 1, "the class is on the element around both");
  assert.match(folding, /Clair de lune/);
});

test("a slider has marks only where they were asked for", () => {
  const slider = (more) => renderToString(h(GlassSlider, { value: 0.5, onValueChange() {}, "aria-label": "Level", ...more }));
  assert.equal(slider({ ticks: false }), slider());
  assert.doesNotMatch(slider(), /sklo-slider__ticks/);
  assert.match(slider({ step: 0.25, ticks: true }), /sklo-slider__ticks" aria-hidden="true"/);
  assert.doesNotMatch(slider({ step: 0.001, ticks: true }), /sklo-slider__ticks/, "too many to tell apart");
});
