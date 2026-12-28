// What the site, llms.txt and the Markdown pages say about the panels that open over a page.

import type { ComponentDocSpec } from "./docsContent";

export const PANEL_DOCS: readonly ComponentDocSpec[] = [
  {
    slug: "popover",
    name: "Popover",
    component: "GlassPopover",
    lead: "A small panel that pours out of its button and holds what the button sets: switches, a slider, a field.",
    summary: "Small panel for controls that morphs out of its button, with the focus kept inside while it is open",
    inheritsMaterialProps: true,
    props: [
      {
        prop: "open",
        values: "boolean",
        defaultValue: "uncontrolled",
        description: "Controlled open state. Leave it out and use defaultOpen to let the popover manage itself.",
      },
      {
        prop: "onOpenChange",
        values: "(open: boolean) => void",
        defaultValue: "—",
        description: "Called when the popover opens or closes",
      },
      {
        prop: "onClosed",
        values: "() => void",
        defaultValue: "—",
        description: "Called once the panel is back in its button",
      },
      {
        prop: "align",
        values: '"auto" | "start" | "center" | "end"',
        defaultValue: '"auto"',
        description: "Which edge of the button the panel lines up with",
      },
      {
        prop: "glassTrigger",
        values: "boolean",
        defaultValue: "true",
        description: "Draws the button as glass that melts into the panel",
      },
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
    ],
    notes: [
      "Compose it from GlassPopover.Trigger, GlassPopover.Content, and GlassPopover.Close.",
      "GlassPopover.Trigger takes the size, icon, and iconOnly of a button. GlassPopover.Close is a button that closes the panel, and takes prominent.",
      "Buttons on the panel are filled instead of glass, because glass never lies on glass.",
      "Use a menu for a list of actions, and a popover for controls that people change and then leave.",
    ],
    example: `"use client";

import { useState } from "react";
import { GlassPopover, GlassSlider } from "@pavlonekrasov/liquid-glass-web";
import "@pavlonekrasov/liquid-glass-web/styles.css";

export function ReadingOptions() {
  const [size, setSize] = useState(0.4);
  return (
    <GlassPopover>
      <GlassPopover.Trigger>Text size</GlassPopover.Trigger>
      <GlassPopover.Content aria-label="Text size">
        <GlassSlider value={size} onValueChange={setSize} aria-label="Text size" />
        <GlassPopover.Close prominent>Done</GlassPopover.Close>
      </GlassPopover.Content>
    </GlassPopover>
  );
}`,
  },
  {
    slug: "alert",
    name: "Alert",
    component: "GlassAlert",
    lead: "A question the page can't go on without, on a pane of glass in the middle of the screen.",
    summary: "Question in the center of a dimmed page, with a title, a message and up to three buttons",
    inheritsMaterialProps: true,
    props: [
      {
        prop: "open",
        values: "boolean",
        defaultValue: "required",
        description: "Whether it is on the screen",
      },
      {
        prop: "onOpenChange",
        values: "(open: boolean) => void",
        defaultValue: "required",
        description: "Called with false by a button on it, a press beside it, and Escape",
      },
      {
        prop: "onClosed",
        values: "() => void",
        defaultValue: "—",
        description: "Called once it is out of sight",
      },
      {
        prop: "title",
        values: "ReactNode",
        defaultValue: "required",
        description: "What has happened or is about to, in a few words. It names the dialog for screen readers.",
      },
      {
        prop: "message",
        values: "ReactNode",
        defaultValue: "—",
        description: "One or two sentences, if the title leaves something open. A long one scrolls.",
      },
    ],
    notes: [
      "Compose it from GlassAlert.Cancel and GlassAlert.Action, three at most. Both take onClick and close the alert.",
      "GlassAlert.Action takes prominent for the likely answer, and destructive where something is lost.",
      "The focus starts on Cancel if an action is destructive, and on the prominent action otherwise. Escape is Cancel, and so is a press beside the alert.",
      "Three buttons, or two with long labels, go below each other with Cancel at the bottom.",
    ],
    example: `"use client";

import { useState } from "react";
import { GlassAlert, GlassButton } from "@pavlonekrasov/liquid-glass-web";
import "@pavlonekrasov/liquid-glass-web/styles.css";

export function DeleteAlbum() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <GlassButton onClick={() => setOpen(true)}>Delete album</GlassButton>
      <GlassAlert open={open} onOpenChange={setOpen} title="Delete this album?" message="The photos stay in your library.">
        <GlassAlert.Cancel>Cancel</GlassAlert.Cancel>
        <GlassAlert.Action destructive onClick={() => console.log("Deleted")}>Delete</GlassAlert.Action>
      </GlassAlert>
    </>
  );
}`,
  },
  {
    slug: "action-sheet",
    name: "Action sheet",
    component: "GlassActionSheet",
    lead: "The choices an action has, out of the button that starts it: throw the draft away, or keep it.",
    summary: "Two to four choices about an action, on a panel that morphs out of the button that starts it",
    inheritsMaterialProps: true,
    props: [
      {
        prop: "open",
        values: "boolean",
        defaultValue: "uncontrolled",
        description: "Controlled open state. Leave it out and use defaultOpen to let it manage itself.",
      },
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
        description: "Called once the panel is back in its button",
      },
      {
        prop: "align",
        values: '"auto" | "start" | "center" | "end"',
        defaultValue: '"auto"',
        description: "Which edge of the button the panel lines up with",
      },
      {
        prop: "glassTrigger",
        values: "boolean",
        defaultValue: "true",
        description: "Draws the button as glass that melts into the panel",
      },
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
    ],
    notes: [
      "Compose it from GlassActionSheet.Trigger and GlassActionSheet.Content, which takes a title and a message and holds the buttons.",
      "GlassActionSheet.Action takes onClick and destructive. GlassActionSheet.Cancel closes it and does nothing else, and so do Escape and a press beside it.",
      "The destructive action is always at the top and Cancel at the bottom, in whatever order they are written. Opened from the keyboard, the focus starts on Cancel if something would be lost.",
      "It comes out of its button on phones too, where older versions of iOS had it at the bottom of the screen.",
      "Use it when people have just asked for something and there is more than one way to do it. For news they didn't ask for, use an alert.",
    ],
    example: `"use client";

import { GlassActionSheet } from "@pavlonekrasov/liquid-glass-web";
import "@pavlonekrasov/liquid-glass-web/styles.css";

export function CloseDraft() {
  return (
    <GlassActionSheet>
      <GlassActionSheet.Trigger>Close</GlassActionSheet.Trigger>
      <GlassActionSheet.Content title="Keep this draft?">
        <GlassActionSheet.Action destructive onClick={() => console.log("Deleted")}>Delete draft</GlassActionSheet.Action>
        <GlassActionSheet.Action onClick={() => console.log("Saved")}>Save draft</GlassActionSheet.Action>
        <GlassActionSheet.Cancel>Cancel</GlassActionSheet.Cancel>
      </GlassActionSheet.Content>
    </GlassActionSheet>
  );
}`,
  },
  {
    slug: "sheet",
    name: "Sheet",
    component: "GlassSheet",
    lead: "A task beside the page it belongs to, on a pane that comes up from the bottom and follows the finger.",
    summary: "Pane that slides up over a dimmed page, rests at several heights, and is thrown away with a swipe",
    inheritsMaterialProps: true,
    props: [
      {
        prop: "open",
        values: "boolean",
        defaultValue: "required",
        description: "Whether it is on the screen",
      },
      {
        prop: "onOpenChange",
        values: "(open: boolean) => void",
        defaultValue: "required",
        description: "Called with false by its close button, a swipe down, a press beside it, and Escape. Left open, it goes back to its place.",
      },
      {
        prop: "onClosed",
        values: "() => void",
        defaultValue: "—",
        description: "Called once it is out of sight",
      },
      {
        prop: "title",
        values: "ReactNode",
        defaultValue: "required",
        description: "At the top, between the close button and the action. It names the dialog for screen readers.",
      },
      {
        prop: "action",
        values: "ReactNode",
        defaultValue: "—",
        description: "A button at the end of the title's line, such as Done",
      },
      {
        prop: "detents",
        values: '("medium" | "large" | "content" | number)[]',
        defaultValue: '["medium", "large"]',
        description: "The heights it rests at: half the window, all of it, as tall as what is on it, or a share from 0 to 1",
      },
      {
        prop: "detent, defaultDetent",
        values: "one of detents",
        defaultValue: "the first",
        description: "The height it is at, controlled or each time it opens",
      },
      {
        prop: "onDetentChange",
        values: "(detent) => void",
        defaultValue: "—",
        description: "Called when it has been pulled to another height",
      },
      {
        prop: "closeLabel, handleLabel",
        values: "string",
        defaultValue: '"Close", "Full height"',
        description: "What screen readers call its two controls",
      },
    ],
    notes: [
      "It is glass at part of the height, with the page showing around it. On the way to full height it turns into a page of its own, and is no longer see-through.",
      "What is on it scrolls once it is at full height. Before that a pull changes the height.",
      "In windows from 640 px on it is a card in the middle, without a handle.",
      "Buttons, tab bars, search fields and segmented controls on it are filled instead of glass. A menu opened from it is glass again.",
      "Where something would be lost by closing, leave open as it is in onOpenChange and ask with an alert first.",
    ],
    example: `"use client";

import { useState } from "react";
import { GlassButton, GlassSheet } from "@pavlonekrasov/liquid-glass-web";
import "@pavlonekrasov/liquid-glass-web/styles.css";

export function Filters() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <GlassButton onClick={() => setOpen(true)}>Filters</GlassButton>
      <GlassSheet
        open={open}
        onOpenChange={setOpen}
        title="Filters"
        action={<GlassButton prominent onClick={() => setOpen(false)}>Done</GlassButton>}
      >
        <p>Whatever can be set</p>
      </GlassSheet>
    </>
  );
}`,
  },
  {
    slug: "sidebar",
    name: "Sidebar",
    component: "GlassSidebar",
    lead: "Every place of an app on one pane as tall as the window, which pours out of its button.",
    summary: "List of an app's pages that morphs out of its button, with sections, a swipe to close, and the back button",
    inheritsMaterialProps: true,
    props: [
      {
        prop: "open",
        values: "boolean",
        defaultValue: "uncontrolled",
        description: "Controlled open state. Leave it out and use defaultOpen to let it manage itself.",
      },
      {
        prop: "onOpenChange",
        values: "(open: boolean) => void",
        defaultValue: "—",
        description: "Called when it opens or closes",
      },
      {
        prop: "onNavigate",
        values: "(href, { replace }) => void",
        defaultValue: "—",
        description: "Goes to the page of a link once the sidebar is out of sight. Hand it to your router. Without it the browser loads the page.",
      },
      {
        prop: "closeOnBack",
        values: "boolean",
        defaultValue: "false",
        description: "Has the back button, and the gesture for it, close the sidebar and stay on the page",
      },
      {
        prop: "onClosed",
        values: "() => void",
        defaultValue: "—",
        description: "Called once the panel is back in its button",
      },
      {
        prop: "align",
        values: '"auto" | "start" | "center" | "end"',
        defaultValue: '"auto"',
        description: "Which side of the window it lies on. With auto it is the side its button is nearer to",
      },
      {
        prop: "glassTrigger",
        values: "boolean",
        defaultValue: "true",
        description: "Draws the button as glass that melts into the panel",
      },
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
    ],
    notes: [
      "Compose it from GlassSidebar.Trigger, GlassSidebar.Content, GlassSidebar.Section and GlassSidebar.Item.",
      "GlassSidebar.Section takes a title of a word or two. Without one there is a line above it, and it needs an aria-label.",
      "GlassSidebar.Item is a link if it has an href and a button otherwise. It takes an icon, current for the page people are on, and disabled.",
      "A new page takes longer than a frame, so onNavigate is called when the panel has folded away and not in the click.",
      "It closes with a swipe to the side it is on, a press beside it, or Escape. Arrow keys go through the pages.",
      "It covers the page, so it is for windows with no room beside it. In a wide one, show the same list next to the content, as this site does.",
      "The page behind it dims in the color of .lgw-sidebar__veil.",
    ],
    example: `"use client";

import { GlassSidebar } from "@pavlonekrasov/liquid-glass-web";
import { useRouter } from "next/navigation";
import "@pavlonekrasov/liquid-glass-web/styles.css";

export function Pages() {
  const router = useRouter();
  return (
    <GlassSidebar closeOnBack onNavigate={(href, { replace }) => router[replace ? "replace" : "push"](href)}>
      <GlassSidebar.Trigger>Pages</GlassSidebar.Trigger>
      <GlassSidebar.Content>
        <GlassSidebar.Section title="Library">
          <GlassSidebar.Item href="/notes" current>Notes</GlassSidebar.Item>
          <GlassSidebar.Item href="/archive">Archive</GlassSidebar.Item>
        </GlassSidebar.Section>
      </GlassSidebar.Content>
    </GlassSidebar>
  );
}`,
  },
];
