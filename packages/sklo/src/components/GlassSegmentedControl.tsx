"use client";

import type { CSSProperties } from "react";
import type { GlassMaterialProps } from "../core/presets.ts";
import type { GlassIconInput } from "./iconSlot.ts";
import { SEGMENTS, SelectionBar } from "./SelectionBar.tsx";
import { useMaterialProps } from "./useGlass.ts";

export interface GlassSegmentItem {
  readonly id: string;
  readonly label: string;
  readonly icon?: GlassIconInput;
  readonly ariaLabel?: string;
}

export interface GlassSegmentedControlProps extends GlassMaterialProps {
  readonly items: readonly GlassSegmentItem[];
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly size?: "sm" | "md";
  readonly "aria-label"?: string;
  readonly className?: string;
  readonly style?: CSSProperties;
}

/** Glass segmented control (`role="radiogroup"`): a `GlassTabBar` for a setting rather than a place. */
export function GlassSegmentedControl(props: GlassSegmentedControlProps) {
  const [material, { size = "md", "aria-label": label = "Segmented control", ...rest }] = useMaterialProps(props);
  return <SelectionBar {...rest} material={material} parts={SEGMENTS} size={size} label={label} />;
}
