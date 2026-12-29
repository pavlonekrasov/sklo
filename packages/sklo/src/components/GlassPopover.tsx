"use client";

import type { ReactElement } from "react";
import { GlassButton, type GlassButtonProps } from "./GlassButton.tsx";
import { loopTab, tabStops } from "./overlays.ts";
import { PourPanel, PourRoot, PourTrigger, usePour, type PourContentProps, type PourProps, type PourTriggerProps } from "./pour.tsx";

export type GlassPopoverProps = PourProps;

function GlassPopoverRoot(props: GlassPopoverProps) {
  return <PourRoot {...props} kind="popover" />;
}

export type GlassPopoverTriggerProps = PourTriggerProps;

/** The `GlassButton` that the popover pours out of. */
function GlassPopoverTrigger(props: GlassPopoverTriggerProps) {
  return <PourTrigger {...props} owner="GlassPopover" />;
}

export type GlassPopoverContentProps = PourContentProps;

function GlassPopoverContent(props: GlassPopoverContentProps) {
  const { contentRef } = usePour("GlassPopover");
  return (
    <PourPanel
      owner="GlassPopover"
      firstStop={(panel) => tabStops(panel)[0]}
      onPanelKeyDown={(event) => loopTab(event, contentRef.current)}
      {...props}
    />
  );
}

export type GlassPopoverCloseProps = GlassButtonProps & { readonly iconOnly?: boolean };

/** A button on the popover that closes it. */
function GlassPopoverClose({ onClick, ...rest }: GlassPopoverCloseProps): ReactElement {
  const { setOpen } = usePour("GlassPopover");
  return (
    <GlassButton
      {...rest}
      iconOnly={rest.iconOnly as false}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) setOpen(false);
      }}
    />
  );
}

/**
 * A small panel that pours out of its button like a menu, for whatever people can use there: a few switches,
 * a slider, a short form. A press outside or Escape closes it.
 */
export const GlassPopover = /* @__PURE__ */ Object.assign(GlassPopoverRoot, {
  Trigger: GlassPopoverTrigger,
  Content: GlassPopoverContent,
  Close: GlassPopoverClose,
});
