import type { ReactNode } from "react";
import { isGlassIconDescriptor, renderGlassIconToString, type GlassIconDescriptor } from "../core/icon.ts";

/** React node (`<HomeIcon />`, `<svg>`, text) or framework-neutral `GlassIconDescriptor`. */
export type GlassIconInput = ReactNode | GlassIconDescriptor;

/** Accessible name required on icon-only controls (`aria-hidden` icon). */
export type GlassAccessibleName = { readonly "aria-label": string } | { readonly "aria-labelledby": string };

type SlotContent = { children: ReactNode } | { dangerouslySetInnerHTML: { __html: string } };

/** Renders React nodes as children or sanitised descriptors with `idScope`-prefixed SVG ids. */
export function iconSlotContent(icon: GlassIconInput, idScope: string): SlotContent {
  if (!isGlassIconDescriptor(icon)) return { children: icon };
  return { dangerouslySetInnerHTML: { __html: renderGlassIconToString(icon, { idScope }) } };
}

export function hasIcon(icon: GlassIconInput | undefined): boolean {
  return icon !== undefined && icon !== null && icon !== false;
}
