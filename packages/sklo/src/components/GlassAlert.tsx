"use client";

import {
  Children,
  useId,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
} from "react";
import { Presence } from "../core/presence.ts";
import type { GlassMaterialProps } from "../core/presets.ts";
import { isReducedMotion } from "../engine/capabilities.ts";
import { PanelLayer, preparePanel, type Veil } from "../engine/layers/panelLayer.ts";
import { isDarkAround, type LayerOptions } from "../engine/layers/shared.ts";
import { Action, Answers, Cancel, CloseContext, likelyAnswer, type GlassActionProps, type GlassAnswerProps } from "./answers.tsx";
import { pageDim, PANEL_FROST, useModal, type ModalMotion } from "./modal.tsx";
import { UNDER_FILLS, UnderGlass } from "./underGlass.ts";
import { useGlass, useLayer, useMaterialProps, usePrepared } from "./useGlass.ts";

export interface GlassAlertProps
  extends GlassMaterialProps,
    Omit<HTMLAttributes<HTMLDivElement>, "title" | "role"> {
  readonly open: boolean;
  /** Told that it wants to close: by a button on it, a press beside it, or Escape. */
  readonly onOpenChange: (open: boolean) => void;
  /** Called when it is out of sight. */
  readonly onClosed?: () => void;
  /** What has happened or is about to, in a few words. */
  readonly title: ReactNode;
  /** One or two sentences, only if the title leaves something open. */
  readonly message?: ReactNode;
  /** `GlassAlert.Cancel` and `GlassAlert.Action`, three at most. */
  readonly children: ReactNode;
}

function GlassAlertRoot(props: GlassAlertProps) {
  const [given, rest] = useMaterialProps(props);
  const { open, onOpenChange, onClosed, title, message, children, className, ...attributes } = rest;
  const material = useMemo<GlassMaterialProps>(() => ({ ...given, frost: given.frost ?? PANEL_FROST }), [given]);
  const glass = useGlass(material);
  const { config, options, drawn } = glass;
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const dimmer = useRef<HTMLDivElement>(null);
  const [veil] = useState<Veil>(() => ({ now: 0, atRest: 0 }));
  usePrepared(preparePanel, glass);

  const motion = (): ModalMotion => {
    const presence = new Presence();
    if (options.feel) presence.feel = options.feel;
    const dim = pageDim(!!panel.current && isDarkAround(panel.current));
    const show = () => {
      if (!panel.current || !dimmer.current) return;
      const { opacity, scale } = presence;
      panel.current.style.opacity = opacity.toFixed(4);
      panel.current.style.transform = scale === 1 ? "" : `scale(${scale.toFixed(5)})`;
      dimmer.current.style.opacity = (dim * opacity).toFixed(4);
      // On one layer with the page the whole window would be painted again in every frame.
      const moves = !presence.isSettled;
      panel.current.style.willChange = moves ? "transform, opacity" : "";
      dimmer.current.style.willChange = moves ? "opacity" : "";
      Object.assign(veil, { now: dim * opacity, atRest: dim });
    };
    return {
      get isGone() {
        return presence.isGone;
      },
      turn: (to) => {
        presence.turn(to, isReducedMotion());
        show();
      },
      step: (seconds) => {
        presence.advance(seconds);
        show();
        return !presence.isSettled;
      },
    };
  };

  const modal = useModal({
    open,
    panel,
    onClosed,
    motion,
    firstStop: likelyAnswer,
    dismiss: () => {
      const cancel = panel.current?.querySelector<HTMLElement>(".sklo-alert__cancel");
      if (cancel) cancel.click();
      else onOpenChange(false);
    },
  });

  return modal.show(
    <>
      <div ref={dimmer} className="sklo-overlay__dimmer" />
      <AlertPanel
        {...attributes}
        className={className}
        panel={panel}
        veil={veil}
        drawn={drawn}
        options={options}
        interactive={config.interactive}
        labelledBy={`${id}-title`}
        describedBy={message ? `${id}-message` : undefined}
      >
        <div className="sklo-alert__text">
          <h2 id={`${id}-title`} className="sklo-alert__title">
            {title}
          </h2>
          {message && (
            <div id={`${id}-message`} className="sklo-alert__message">
              {message}
            </div>
          )}
        </div>
        <CloseContext.Provider value={() => onOpenChange(false)}>
          {/* Two lie side by side, and more are a stack. */}
          <Answers stacked={Children.toArray(children).length > 2}>{children}</Answers>
        </CloseContext.Provider>
      </AlertPanel>
    </>,
  );
}

interface AlertPanelProps extends HTMLAttributes<HTMLDivElement> {
  readonly panel: RefObject<HTMLDivElement | null>;
  readonly veil: Veil;
  readonly drawn: boolean;
  readonly options: LayerOptions;
  readonly interactive: boolean;
  readonly labelledBy: string;
  readonly describedBy?: string;
}

/** Only in the page while the alert is, and its layer with it. */
function AlertPanel(props: AlertPanelProps) {
  const { panel, veil, drawn, options, interactive, labelledBy, describedBy, className, children, ...rest } = props;
  const canvas = useRef<HTMLCanvasElement>(null);
  const layerOptions = useMemo(
    () => ({ ...options, contrast: UNDER_FILLS, interactive, veil }),
    [options, interactive, veil],
  );
  useLayer(PanelLayer, panel, canvas, drawn, layerOptions);
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      tabIndex={-1}
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      data-fg={options.foreground}
      {...rest}
      ref={panel}
      className={`sklo-glass-surface sklo-alert${className ? ` ${className}` : ""}`}
    >
      <canvas ref={canvas} className="sklo-gl-canvas" aria-hidden="true" />
      <UnderGlass.Provider value="panel">{children}</UnderGlass.Provider>
    </div>
  );
}

export type GlassAlertButtonProps = GlassAnswerProps;
export type GlassAlertActionProps = GlassActionProps;

/**
 * A question that can't wait, in the middle of a page that dims behind it. It goes with an answer: one of its
 * buttons, or Escape and a press beside it, which are `Cancel`.
 */
export const GlassAlert = /* @__PURE__ */ Object.assign(GlassAlertRoot, {
  Cancel,
  Action,
});
