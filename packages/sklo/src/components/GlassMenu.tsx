"use client";

import { PourRoot, PourTrigger, type PourContentProps, type PourProps, type PourTriggerProps } from "./pour.tsx";
import { Row, RowsLine, RowsPanel, RowsTitle, type RowProps } from "./rows.tsx";

export type GlassMenuProps = PourProps;

function GlassMenuRoot(props: GlassMenuProps) {
  return <PourRoot {...props} kind="menu" />;
}

export type GlassMenuTriggerProps = PourTriggerProps;

/** The `GlassButton` that the menu pours out of. */
function GlassMenuTrigger(props: GlassMenuTriggerProps) {
  return <PourTrigger {...props} owner="GlassMenu" />;
}

export type GlassMenuContentProps = PourContentProps;

function GlassMenuContent(props: GlassMenuContentProps) {
  return <RowsPanel {...props} owner="GlassMenu" rowRole="menuitem" />;
}

export type GlassMenuItemProps = RowProps;

function GlassMenuItem(props: GlassMenuItemProps) {
  return <Row {...props} owner="GlassMenu" rowRole="menuitem" />;
}

/**
 * A menu that pours out of its button and back, gives when it is dragged, and works from the keyboard
 * like any ARIA menu. `MenuLayer` draws it; without WebGL2 it is a frosted panel that fades in.
 */
export const GlassMenu = /* @__PURE__ */ Object.assign(GlassMenuRoot, {
  Trigger: GlassMenuTrigger,
  Content: GlassMenuContent,
  Item: GlassMenuItem,
  Separator: RowsLine,
  Label: RowsTitle,
});
