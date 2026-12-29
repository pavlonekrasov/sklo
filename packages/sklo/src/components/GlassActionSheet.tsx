"use client";

import { useId, type ReactNode } from "react";
import { Action, Answers, Cancel, CloseContext, likelyAnswer, worstFirst } from "./answers.tsx";
import { loopTab, tabStops } from "./overlays.ts";
import { PourPanel, PourRoot, PourTrigger, usePour, type PourContentProps, type PourProps, type PourTriggerProps } from "./pour.tsx";

export type GlassActionSheetProps = PourProps;

function GlassActionSheetRoot(props: GlassActionSheetProps) {
  return <PourRoot {...props} kind="popover" />;
}

export type GlassActionSheetTriggerProps = PourTriggerProps;

/** The `GlassButton` with the action that it asks about, and that it pours out of. */
function GlassActionSheetTrigger(props: GlassActionSheetTriggerProps) {
  return <PourTrigger {...props} owner="GlassActionSheet" />;
}

export interface GlassActionSheetContentProps extends Omit<PourContentProps, "title"> {
  /** What there is to choose, on one line. */
  readonly title?: ReactNode;
  /** A sentence more, only if the title leaves something open. */
  readonly message?: ReactNode;
  /** `GlassActionSheet.Action` and `GlassActionSheet.Cancel`, four at most. */
  readonly children: ReactNode;
}

/** Whatever destroys something comes first, and Cancel last. */
function GlassActionSheetContent({ title, message, children, className, ...rest }: GlassActionSheetContentProps) {
  const { contentRef, setOpen } = usePour("GlassActionSheet");
  const id = useId();
  return (
    <PourPanel
      owner="GlassActionSheet"
      firstStop={(panel) => likelyAnswer(panel) ?? tabStops(panel)[0]}
      onPanelKeyDown={(event) => loopTab(event, contentRef.current)}
      {...(title && !rest["aria-label"] ? { "aria-labelledby": `${id}-title` } : undefined)}
      {...(message ? { "aria-describedby": `${id}-message` } : undefined)}
      {...rest}
      className={`sklo-action-sheet${className ? ` ${className}` : ""}`}
    >
      {(title || message) && (
        <div className="sklo-alert__text">
          {title && (
            <h2 id={`${id}-title`} className="sklo-alert__title">
              {title}
            </h2>
          )}
          {message && (
            <div id={`${id}-message`} className="sklo-alert__message">
              {message}
            </div>
          )}
        </div>
      )}
      <CloseContext.Provider value={() => setOpen(false)}>
        <Answers stacked>{worstFirst(children)}</Answers>
      </CloseContext.Provider>
    </PourPanel>
  );
}

/**
 * The choices that an action has, out of the button that starts it: to throw a draft away or to keep it. A
 * press outside or Escape is Cancel. What happens unasked is for a `GlassAlert`.
 */
export const GlassActionSheet = /* @__PURE__ */ Object.assign(GlassActionSheetRoot, {
  Trigger: GlassActionSheetTrigger,
  Content: GlassActionSheetContent,
  Action,
  Cancel,
});
