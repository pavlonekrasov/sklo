"use client";

import {
  useContext,
  useId,
  useMemo,
  useRef,
  type AnchorHTMLAttributes,
  type ButtonHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import type { GlassMaterialProps } from "../core/presets.ts";
import { ButtonLayer } from "../engine/layers/buttonLayer.ts";
import { hasIcon, iconSlotContent, type GlassAccessibleName, type GlassIconInput } from "./iconSlot.ts";
import { AskedContrast, UnderGlass } from "./underGlass.ts";
import { useGlass, useLayer, useMaterialProps, useSharedRef } from "./useGlass.ts";

export type GlassButtonSize = "sm" | "md" | "lg";

export interface GlassButtonProps
  extends GlassMaterialProps,
    Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children">,
    Pick<AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "target" | "rel"> {
  children?: ReactNode;
  /** 44 px high, or 52 px for `"lg"`. */
  size?: GlassButtonSize;
  /** Icon before the label: a React node or a `GlassIconDescriptor`. */
  leadingIcon?: GlassIconInput;
  /** Icon after the label. */
  trailingIcon?: GlassIconInput;
  /** The one action that matters most in a view: in `--sklo-accent`, blue unless the page sets it. */
  prominent?: boolean;
  /** The `<button>`, or the `<a>` that it is with an `href`. */
  ref?: Ref<HTMLElement>;
}

/**
 * A round button with nothing but an icon. That is hidden from screen readers, so the button needs a
 * name: `aria-label` or `aria-labelledby`.
 */
export type GlassIconOnlyButtonProps = GlassButtonProps & {
  readonly iconOnly: true;
} & GlassAccessibleName;

type AnyButtonProps = GlassButtonProps & { readonly iconOnly?: boolean };

/**
 * Glass button that lights up under a finger, swells and gives. With an `href` it is a link. In a group of a
 * `GlassToolbar` and on a panel it has no glass of its own.
 */
export function GlassButton(props: GlassIconOnlyButtonProps): ReactElement;
export function GlassButton(props: GlassButtonProps & { readonly iconOnly?: false }): ReactElement;
export function GlassButton(props: AnyButtonProps): ReactElement {
  const under = useContext(UnderGlass);
  return under ? <FlatButton {...props} filled={under === "panel"} /> : <ButtonOfGlass {...props} />;
}

/** The accent colour through the glass, under a white label. */
const PROMINENT = { tintColor: "var(--sklo-accent, #0058c6)", bodyOpacity: 0.85, foreground: "light" } as const;
/** So much of it that the label can be read over a white page too, whose light the glass adds to it. */
const PROMINENT_ALPHA = 0.97;

function ButtonOfGlass(props: AnyButtonProps) {
  const [given, slots] = useMaterialProps(props);
  const { prominent = false, ref, ...face } = slots;
  const material = useMemo<GlassMaterialProps>(
    () => (prominent ? { ...given, adaptiveContrast: false, optics: { ...given.optics, ...PROMINENT } } : given),
    [given, prominent],
  );
  const { config, options, drawn } = useGlass(material);
  const [buttonRef, setButton] = useSharedRef(ref);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const contrast = useContext(AskedContrast);
  const layerOptions = useMemo(() => {
    const { interactive, pressCompression } = config;
    if (!prominent) return { ...options, contrast, interactive, pressCompression };
    const { r, g, b } = config.tintColor;
    const tint = [r / 255, g / 255, b / 255, Math.max(config.tintAlpha, PROMINENT_ALPHA)] as const;
    return { ...options, glass: { ...options.glass, tint }, interactive, pressCompression };
  }, [options, config, prominent, contrast]);
  useLayer(ButtonLayer, buttonRef, canvasRef, drawn, layerOptions);
  return (
    <ButtonFace
      data-fg={options.foreground}
      {...face}
      prominent={prominent}
      elementRef={setButton}
      look="sklo-glass-surface"
      canvas={<canvas ref={canvasRef} className="sklo-gl-canvas" aria-hidden="true" />}
    />
  );
}

function FlatButton({ filled, ...props }: AnyButtonProps & { readonly filled: boolean }) {
  const [, { ref, ...face }] = useMaterialProps(props);
  return <ButtonFace {...face} elementRef={ref} look={filled ? "sklo-button--flat sklo-button--filled" : "sklo-button--flat"} />;
}

interface ButtonFaceProps extends Omit<AnyButtonProps, keyof GlassMaterialProps | "ref"> {
  /** What it is made of, as a class name. */
  readonly look: string;
  readonly elementRef?: Ref<HTMLElement>;
  /** The canvas of its glass. */
  readonly canvas?: ReactNode;
}

/** The element, its icons and its label, whatever it is made of. */
function ButtonFace({
  look,
  elementRef,
  canvas,
  children,
  size = "md",
  leadingIcon,
  trailingIcon,
  iconOnly = false,
  prominent = false,
  className,
  ...rest
}: ButtonFaceProps) {
  const id = useId();
  const icon = (end: "leading" | "trailing", content: GlassIconInput) =>
    hasIcon(content) && (
      <span
        className={`sklo-button__icon sklo-button__icon--${end}`}
        aria-hidden="true"
        {...iconSlotContent(content, `${id}-${end}`)}
      />
    );
  const leading = icon("leading", leadingIcon);
  const trailing = iconOnly && leading ? null : icon("trailing", trailingIcon);
  const classes = [
    `${look} sklo-button sklo-button--${size}`,
    prominent && "sklo-button--prominent",
    (leading || trailing) && "sklo-button--has-icon",
    iconOnly && "sklo-button--icon-only",
    className,
  ];
  const Element = (rest.href === undefined ? "button" : "a") as "button";

  return (
    <Element
      ref={elementRef as Ref<HTMLButtonElement>}
      type={rest.href === undefined ? "button" : undefined}
      {...rest}
      className={classes.filter(Boolean).join(" ")}
    >
      {canvas}
      {leading}
      {children}
      {trailing}
    </Element>
  );
}
