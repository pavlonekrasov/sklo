// What the site, llms.txt and the Markdown pages say about the controls that open a menu, count or turn pages.

import type { ComponentDocSpec, PropRow } from "./docsContent";

const POURS: readonly PropRow[] = [
  {
    prop: "cornerRadius",
    values: "number (px)",
    defaultValue: "28",
    description: "Corner radius of the open panel",
  },
  {
    prop: "jelly, morphBlur",
    values: "0 .. 1",
    defaultValue: "1",
    description: "How much the panel stretches while it is dragged, and how much its content blurs as it opens",
  },
];

export const CHOICE_DOCS: readonly ComponentDocSpec[] = [
  {
    slug: "select",
    name: "Select",
    component: "GlassSelect",
    lead: "A button that says what is chosen. The options pour out of it, with a check mark at the current one.",
    summary: "Button that shows the current option, and a listbox that morphs out of it, with type-ahead and form support",
    inheritsMaterialProps: true,
    props: [
      {
        prop: "items",
        values: "readonly GlassSelectItem[]",
        defaultValue: "required",
        description: "The options, each with an id, a label, and optionally an icon and disabled",
      },
      {
        prop: "value",
        values: "string",
        defaultValue: "uncontrolled",
        description: "The id of the current option. Leave it out and use defaultValue to let the select keep it itself.",
      },
      {
        prop: "onChange",
        values: "(value: string) => void",
        defaultValue: "—",
        description: "Called with the id of the option that people choose",
      },
      {
        prop: "placeholder",
        values: "string",
        defaultValue: "—",
        description: "What the button says while nothing is chosen",
      },
      {
        prop: "name",
        values: "string",
        defaultValue: "—",
        description: "Sends the id with a form under this name. Resetting the form brings back defaultValue.",
      },
      {
        prop: "size",
        values: '"sm" | "md" | "lg"',
        defaultValue: '"md"',
        description: "Height and padding of the button",
      },
      {
        prop: "disabled",
        values: "boolean",
        defaultValue: "false",
        description: "Turns the button off and leaves the value out of the form",
      },
      {
        prop: "onOpenChange, onClosed",
        values: "(open: boolean) => void, () => void",
        defaultValue: "—",
        description: "Called when the list opens or closes, and once it is back in its button",
      },
      ...POURS,
    ],
    notes: [
      "The button is as wide as its longest option, so nothing next to it moves when another one is chosen.",
      "A long list opens with the current option in its middle, and scrolls.",
      "Arrow keys, Home, End and the first letters of an option go to it. Return chooses, Escape changes nothing.",
      "Give it a name with a label and its id, or with aria-label.",
      "Start with a useful option instead of a placeholder where there is one.",
      "Use a segmented control for two to five short options that fit side by side, and a menu for actions.",
    ],
    example: `"use client";

import { useState } from "react";
import { GlassSelect, type GlassSelectItem } from "@pavlonekrasov/liquid-glass-web";
import "@pavlonekrasov/liquid-glass-web/styles.css";

const orders: readonly GlassSelectItem[] = [
  { id: "newest", label: "Newest first" },
  { id: "oldest", label: "Oldest first" },
  { id: "name", label: "By name" },
];

export function SortBy() {
  const [order, setOrder] = useState("newest");
  return <GlassSelect items={orders} value={order} onChange={setOrder} aria-label="Sort by" />;
}`,
  },
  {
    slug: "context-menu",
    name: "Context menu",
    component: "GlassContextMenu",
    lead: "The menu of something on the page. It pours out where you right-click, or press and hold.",
    summary: "Menu that opens at the pointer on a right click, a long press or the menu key, in place of the browser's own",
    inheritsMaterialProps: true,
    props: [
      {
        prop: "onOpenChange",
        values: "(open: boolean) => void",
        defaultValue: "—",
        description: "Called when it opens or closes",
      },
      {
        prop: "onClosed",
        values: "() => void",
        defaultValue: "—",
        description: "Called once the menu is out of sight",
      },
      {
        prop: "disabled",
        values: "boolean",
        defaultValue: "false",
        description: "Leaves the browser's own menu alone",
      },
      ...POURS,
    ],
    notes: [
      "Compose it from GlassContextMenu.Trigger, GlassContextMenu.Content, GlassContextMenu.Item, GlassContextMenu.Separator and GlassContextMenu.Label.",
      "GlassContextMenu.Trigger is a div around what the menu is about. GlassContextMenu.Item takes an icon, a shortcut, destructive, keepOpen and onSelect.",
      "After a long press the same finger can slide to an item and choose it by letting go.",
      "Shift+F10 and the menu key open it at whatever has the focus.",
      "Text fields keep the browser's own menu, with its spelling and paste.",
      "It closes when the page scrolls, and a right click elsewhere opens it there.",
      "Nobody can see that it is there, so offer everything on it somewhere else too.",
    ],
    example: `"use client";

import { GlassContextMenu } from "@pavlonekrasov/liquid-glass-web";
import "@pavlonekrasov/liquid-glass-web/styles.css";

export function Photo() {
  return (
    <GlassContextMenu>
      <GlassContextMenu.Trigger>
        <img src="/lake.jpg" alt="A lake at dawn" />
      </GlassContextMenu.Trigger>
      <GlassContextMenu.Content aria-label="Photo">
        <GlassContextMenu.Item onSelect={() => console.log("Copy")}>Copy</GlassContextMenu.Item>
        <GlassContextMenu.Separator />
        <GlassContextMenu.Item destructive onSelect={() => console.log("Delete")}>Delete</GlassContextMenu.Item>
      </GlassContextMenu.Content>
    </GlassContextMenu>
  );
}`,
  },
  {
    slug: "stepper",
    name: "Stepper",
    component: "GlassStepper",
    lead: "Two buttons on one piece of glass that make a number smaller or larger. Hold one and it goes on by itself.",
    summary: "Accessible role='spinbutton' with two buttons, faster and faster steps while one is held, and form support",
    inheritsMaterialProps: true,
    props: [
      {
        prop: "value",
        values: "number",
        defaultValue: "uncontrolled",
        description: "The number. Leave it out and use defaultValue to let the stepper keep it itself.",
      },
      {
        prop: "onValueChange",
        values: "(value: number) => void",
        defaultValue: "—",
        description: "Called with every step",
      },
      {
        prop: "min, max",
        values: "number",
        defaultValue: "—",
        description: "The ends. The button that would go past one is off there.",
      },
      {
        prop: "step",
        values: "number",
        defaultValue: "1",
        description: "How far one press goes. With Shift it is ten times as far.",
      },
      {
        prop: "decrementLabel, incrementLabel",
        values: "string",
        defaultValue: '"Decrease", "Increase"',
        description: "What the two buttons are called",
      },
      {
        prop: "name",
        values: "string",
        defaultValue: "—",
        description: "Sends the number with a form under this name",
      },
      {
        prop: "disabled",
        values: "boolean",
        defaultValue: "false",
        description: "Turns both buttons off",
      },
    ],
    notes: [
      "It doesn't show the number, so put that next to it.",
      "Supports ArrowUp, ArrowDown, PageUp, PageDown, Home and End. ArrowLeft and ArrowRight count too, except in a toolbar, where they go to the next button.",
      "Steps of a tenth stay tenths, without the rounding errors of adding them up.",
      "It is for small changes. Let people type a number that can be far away.",
    ],
    example: `"use client";

import { useState } from "react";
import { GlassStepper } from "@pavlonekrasov/liquid-glass-web";
import "@pavlonekrasov/liquid-glass-web/styles.css";

export function Copies() {
  const [copies, setCopies] = useState(1);
  return (
    <>
      <output>{copies}</output>
      <GlassStepper value={copies} onValueChange={setCopies} min={1} max={99} aria-label="Copies" />
    </>
  );
}`,
  },
  {
    slug: "page-control",
    name: "Page control",
    component: "GlassPageControl",
    lead: "A row of dots for the pages of a list. Tap beside the current one, or draw a finger along them all.",
    summary: "Row of dots with a gliding mark for paged content, with taps, scrubbing, long rows and the keyboard",
    inheritsMaterialProps: true,
    props: [
      {
        prop: "count",
        values: "number",
        defaultValue: "required",
        description: "How many pages there are. With one page there is nothing to see.",
      },
      {
        prop: "page",
        values: "number",
        defaultValue: "uncontrolled",
        description: "The current page, from 0. Leave it out and use defaultPage to let the control keep it itself.",
      },
      {
        prop: "onPageChange",
        values: "(page, { scrubbing }) => void",
        defaultValue: "—",
        description: "Called with the page to show. While scrubbing is true a finger is on its way along the dots, so show the page at once.",
      },
      {
        prop: "background",
        values: '"automatic" | "prominent"',
        defaultValue: '"automatic"',
        description: "Glass behind the dots only while they are used, or always",
      },
      {
        prop: "pageText",
        values: "(page, count) => string",
        defaultValue: '"2 of 5"',
        description: "What a screen reader says for a page",
      },
    ],
    notes: [
      "A finger that taps goes one page to that side. A mouse goes to the dot that it clicks.",
      "Of more than eleven pages it shows eleven, and the ones at the ends are smaller. Hold a finger at an end to go on.",
      "Supports the arrow keys, Home and End.",
      "Put it in the middle below what it turns, and leave it out where people need to see which page is which.",
    ],
    example: `"use client";

import { useState } from "react";
import { GlassPageControl } from "@pavlonekrasov/liquid-glass-web";
import "@pavlonekrasov/liquid-glass-web/styles.css";

export function Photos() {
  const [page, setPage] = useState(0);
  return <GlassPageControl count={5} page={page} onPageChange={setPage} aria-label="Photos" />;
}`,
  },
];
