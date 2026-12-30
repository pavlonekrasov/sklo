import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";

// Selects, context menus, steppers, page controls and the folding tab bar on the server.
const { GlassContextMenu, GlassPageControl, GlassSelect, GlassSlider, GlassStepper, GlassTabBar } = await import(new URL("../dist/index.js", import.meta.url));

const orders = [{ id: "new", label: "Newest first" }, { id: "old", label: "Oldest first" }];
const tabs = [{ id: "home", label: "Home" }, { id: "you", label: "You" }];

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
