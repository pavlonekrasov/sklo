"use client";

/** The buttons under a question, on an alert and on an action sheet: Cancel, and whatever else there is to say. */

import { Children, createContext, isValidElement, useContext, type ReactElement, type ReactNode } from "react";
import { GlassButton, type GlassButtonProps } from "./GlassButton.tsx";

/** Closes what the question is on. */
export const CloseContext = createContext<() => void>(() => {});

export type GlassAnswerProps = Omit<GlassButtonProps, "href" | "target" | "rel" | "size">;

/** Closes the panel after its own work, unless that prevents the default. */
function Answer({ onClick, className, look, ...rest }: GlassAnswerProps & { readonly look: string | false }) {
  const close = useContext(CloseContext);
  return (
    <GlassButton
      {...rest}
      className={[look, className].filter(Boolean).join(" ") || undefined}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) close();
      }}
    />
  );
}

export type GlassCancelProps = Omit<GlassAnswerProps, "prominent">;

/** Leaves everything as it is. Escape and a press beside the panel do the same. */
export function Cancel(props: GlassCancelProps) {
  return <Answer {...props} look="sklo-alert__cancel" />;
}

export interface GlassActionProps extends GlassAnswerProps {
  /** Something is lost by it. There is a `Cancel` too then, which gets the focus. */
  readonly destructive?: boolean;
}

/** One of the things to do. The one that people most likely want is `prominent`. */
export function Action({ destructive = false, ...rest }: GlassActionProps) {
  return <Answer {...rest} look={destructive && "sklo-button--destructive"} />;
}

const isCancel = (button: ReactNode) => isValidElement(button) && button.type === Cancel;
const isDestructive = (button: ReactNode) =>
  isValidElement<GlassActionProps>(button) && button.type === Action && button.props.destructive === true;

/** In a stack Cancel comes last, and side by side it comes first. */
export function Answers({ children, stacked }: { readonly children: ReactNode; readonly stacked: boolean }): ReactElement {
  const buttons = Children.toArray(children);
  const [cancel, others] = [buttons.filter(isCancel), buttons.filter((button) => !isCancel(button))];
  return (
    <div className={`sklo-alert__buttons${stacked ? " sklo-alert__buttons--stacked" : ""}`}>
      {stacked ? [...others, ...cancel] : [...cancel, ...others]}
    </div>
  );
}

/** Those that something is lost by come first. */
export const worstFirst = (children: ReactNode): ReactNode[] => {
  const buttons = Children.toArray(children);
  return [...buttons.filter(isDestructive), ...buttons.filter((button) => !isDestructive(button))];
};

/** Nobody should throw something away by pressing Enter, so then it is Cancel. */
export const likelyAnswer = (panel: HTMLElement): HTMLElement | null =>
  panel.querySelector(panel.querySelector(".sklo-button--destructive") ? ".sklo-alert__cancel" : ".sklo-button--prominent");
