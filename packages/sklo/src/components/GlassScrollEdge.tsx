"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { clamp01 } from "../core/math.ts";
import { scrollerUnder } from "./scroller.ts";

export interface GlassScrollEdgeProps {
  /** Edge the effect sits on (default "bottom"). */
  readonly position?: "bottom" | "top";
  /** Band height in CSS pixels (default 112). */
  readonly height?: number;
  /** CSS color of the tonal fade behind the blur bands. */
  readonly tintColor?: string;
  /** Keep the effect visible when scrolled all the way to the edge (default false). */
  readonly alwaysVisible?: boolean;
  /** Distance in px over which the effect fades near the scroll edge (default 72). */
  readonly fadeDistance?: number;
  readonly className?: string;
  readonly style?: CSSProperties;
}

/** Blur that builds up towards an edge of whatever scrolls there, and clears at the end of it. */
export function GlassScrollEdge({
  position = "bottom",
  height = 112,
  tintColor = "var(--bg, #faf8f4)",
  alwaysVisible = false,
  fadeDistance = 72,
  className,
  style,
}: GlassScrollEdgeProps) {
  const edgeRef = useRef<HTMLDivElement>(null);
  const [opacity, setOpacity] = useState(alwaysVisible ? 1 : 0);

  useEffect(() => {
    if (alwaysVisible) {
      setOpacity(1);
      return;
    }
    const edge = edgeRef.current;
    if (!edge) return;
    const distance = Number.isFinite(fadeDistance) && fadeDistance > 0 ? fadeDistance : 72;
    let scroller = scrollerUnder(edge);
    const update = (event?: Event) => {
      const scrolled = event?.target === document ? document.scrollingElement : event?.target;
      if (scrolled !== scroller) scroller = scrollerUnder(edge);
      const { scrollTop, scrollHeight, clientHeight } = scroller;
      const left = position === "top" ? scrollTop : scrollHeight - clientHeight - scrollTop;
      setOpacity(Number(clamp01(left / distance).toFixed(3)));
    };
    update();
    // Scrolling doesn't bubble, but anything can be seen on the way down.
    const passive = { passive: true, capture: true };
    window.addEventListener("scroll", update, passive);
    window.addEventListener("resize", update, passive);
    const sizes = new ResizeObserver(() => update());
    sizes.observe(document.documentElement);
    if (edge.parentElement) sizes.observe(edge.parentElement);
    return () => {
      window.removeEventListener("scroll", update, passive);
      window.removeEventListener("resize", update, passive);
      sizes.disconnect();
    };
  }, [alwaysVisible, fadeDistance, position]);

  const safeHeight = Number.isFinite(height) && height > 0 ? height : 112;
  const edgeStyle = {
    height: `${safeHeight}px`,
    "--sklo-edge-tint": tintColor,
    "--sklo-edge-opacity": opacity,
    ...style,
  } as CSSProperties;

  return (
    <div
      ref={edgeRef}
      className={`sklo-scroll-edge sklo-scroll-edge--${position}${className ? ` ${className}` : ""}`}
      style={edgeStyle}
      data-sklo-scroll-edge={position}
      aria-hidden="true"
    >
      <span className="sklo-scroll-edge__band sklo-scroll-edge__band--far" />
      <span className="sklo-scroll-edge__band sklo-scroll-edge__band--mid" />
      <span className="sklo-scroll-edge__band sklo-scroll-edge__band--near" />
      <span className="sklo-scroll-edge__tint" />
    </div>
  );
}
