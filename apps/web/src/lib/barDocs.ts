// What the site, llms.txt and the Markdown pages say about toolbars and what goes beside a tab bar.

import type { ComponentDocSpec } from "./docsContent";

export const BAR_DOCS: readonly ComponentDocSpec[] = [
  {
    slug: "toolbar",
    name: "Toolbar",
    component: "GlassToolbar",
    lead: "A row of actions. Buttons that belong together share one piece of glass, and a gap keeps the rest apart.",
    summary: "Row of buttons and menus in groups that each share one piece of glass, with arrow-key navigation",
    inheritsMaterialProps: true,
    props: [
      {
        prop: "aria-label",
        values: "string",
        defaultValue: "recommended",
        description: "What the toolbar is for, for screen readers",
      },
      {
        prop: "GlassToolbar.Group",
        values: "aria-label",
        defaultValue: "—",
        description: "One piece of glass for the buttons, menus and popovers in it, which have none of their own",
      },
      {
        prop: "GlassToolbar.Spacer",
        values: "no props",
        defaultValue: "—",
        description: "Takes the room that is left, and so pushes what follows to the other end",
      },
    ],
    notes: [
      "The material props are for all glass in the toolbar. A group or a button can have its own.",
      "Tab stops at the toolbar once. The arrow keys go along it, and Home and End to its ends.",
      "Keep it to three groups, and put the one prominent action by itself at the far end.",
      "Beyond that, move actions into a GlassMenu at the end of a group.",
      "aria-pressed on a button marks it as switched on.",
    ],
    example: `"use client";

import { GlassButton, GlassMenu, GlassToolbar } from "@pavlonekrasov/liquid-glass-web";
import "@pavlonekrasov/liquid-glass-web/styles.css";

export function NoteToolbar() {
  return (
    <GlassToolbar aria-label="Note">
      <GlassToolbar.Group aria-label="Edit">
        <GlassButton>Undo</GlassButton>
        <GlassButton>Redo</GlassButton>
        <GlassMenu>
          <GlassMenu.Trigger>More</GlassMenu.Trigger>
          <GlassMenu.Content>
            <GlassMenu.Item>Rename</GlassMenu.Item>
            <GlassMenu.Item destructive>Delete</GlassMenu.Item>
          </GlassMenu.Content>
        </GlassMenu>
      </GlassToolbar.Group>
      <GlassToolbar.Spacer />
      <GlassButton prominent>Done</GlassButton>
    </GlassToolbar>
  );
}`,
  },
  {
    slug: "search-field",
    name: "Search field",
    component: "GlassSearchField",
    lead: "A field that grows into the room beside it when you use it, while a cancel button comes away from its end.",
    summary: "Search form whose glass field grows while it is used, with a clear button and a cancel button",
    inheritsMaterialProps: true,
    props: [
      {
        prop: "value",
        values: "string",
        defaultValue: "uncontrolled",
        description: "Controlled text. Leave it out and use defaultValue to let the field keep its own.",
      },
      {
        prop: "onValueChange",
        values: "(value: string) => void",
        defaultValue: "—",
        description: "Called while someone types, and when the text is cleared",
      },
      {
        prop: "onSearch",
        values: "(value: string) => void",
        defaultValue: "—",
        description: "Called on Return, and on the search key of a phone's keyboard",
      },
      {
        prop: "onCancel",
        values: "() => void",
        defaultValue: "—",
        description: "Called by the cancel button and by Escape in an empty field. The text is gone by then.",
      },
      {
        prop: "onActiveChange",
        values: "(active: boolean) => void",
        defaultValue: "—",
        description: "Called when the field starts to be used and when it no longer is",
      },
      {
        prop: "size",
        values: '"md" | "lg"',
        defaultValue: '"md"',
        description: "Height: md is 44 px, lg is 52 px",
      },
      {
        prop: "align",
        values: '"start" | "center" | "end"',
        defaultValue: '"start"',
        description: "Where the field rests in the room it can grow into",
      },
      {
        prop: "collapsible",
        values: "boolean",
        defaultValue: "false",
        description: "A round button until it is used, as beside a tab bar",
      },
      {
        prop: "clearLabel, cancelLabel",
        values: "string",
        defaultValue: '"Clear", "Cancel"',
        description: "Names of the two buttons, for screen readers",
      },
    ],
    notes: [
      "Accepts the attributes of an input, such as name, autoFocus, and onKeyDown. className and style are for the element around the field, which is as wide as it can grow.",
      "--lgw-search-width sets how wide it is at rest (240px), and --lgw-search-height how high it is.",
      "Escape clears the text first, and leaves the field after that.",
    ],
    example: `"use client";

import { GlassSearchField } from "@pavlonekrasov/liquid-glass-web";
import "@pavlonekrasov/liquid-glass-web/styles.css";

export function PageSearch() {
  return <GlassSearchField placeholder="Search notes" onSearch={(text) => console.log(text)} />;
}`,
  },
];
