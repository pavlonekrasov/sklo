import { useEffect, useRef, type RefObject } from "react";
import {
  GLASS_MOTION_PRESETS,
  GLASS_VARIANTS,
  formatCssColor,
  type GlassMotionPreset,
  type GlassVariant,
} from "@pavlonekrasov/liquid-glass-web";

type Range = [number, number, number, number];

const START = GLASS_VARIANTS.regular;

/** The DialKit folders the lab and every component page share. DialKit labels each dial with its key. */
export const GLASS_DIALS = {
  Glass: {
    variant: {
      type: "select" as const,
      options: [
        { value: "regular", label: "Regular" },
        { value: "clear", label: "Clear" },
        { value: "tinted", label: "Tinted" },
      ],
      default: "regular",
    },
    frost: [START.blur, 0, 40, 0.5] as Range,
    refraction: [START.strength, 0, 1.3, 0.02] as Range,
    dispersion: [START.loupeDispersion, 0, 1, 0.02] as Range,
    bezel: [START.bezel, 8, 24, 1] as Range,
    tint: { type: "color" as const, default: formatCssColor(START.tintColor, "hex") },
    "tint amount": [START.tintAlpha, 0, 0.75, 0.01] as Range,
  },
  Motion: {
    feel: {
      type: "select" as const,
      options: [
        { value: "snappy", label: "Snappy" },
        { value: "smooth", label: "Smooth" },
        { value: "bouncy", label: "Bouncy" },
      ],
      default: "snappy",
    },
    elasticity: [1, 0, 1.5, 0.05] as Range,
  },
};

/** Choosing a variant or a feel moves the other dials to where that preset starts. */
export function usePresetDials(
  setValue: (path: string, value: string | number) => void,
  variant: GlassVariant,
  feel: GlassMotionPreset,
  /** A tint to keep through the next variant change, such as one from the URL. */
  keepTint?: RefObject<string | null>,
) {
  const lastVariant = useRef(variant);
  useEffect(() => {
    if (lastVariant.current === variant) return;
    lastVariant.current = variant;
    const seed = GLASS_VARIANTS[variant];
    setValue("Glass.tint", keepTint?.current ?? formatCssColor(seed.tintColor, "hex"));
    setValue("Glass.tint amount", seed.tintAlpha);
    setValue("Glass.frost", seed.blur);
    setValue("Glass.dispersion", seed.loupeDispersion);
    if (keepTint) keepTint.current = null;
  }, [variant, setValue, keepTint]);

  const lastFeel = useRef(feel);
  useEffect(() => {
    if (lastFeel.current === feel) return;
    lastFeel.current = feel;
    setValue("Motion.elasticity", GLASS_MOTION_PRESETS[feel].elasticity);
  }, [feel, setValue]);
}
