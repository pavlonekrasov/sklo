import type { SVGProps } from "react";
import type { Icon, IconProps as PhosphorProps } from "@phosphor-icons/react/dist/lib/types";
import { ArrowLeftIcon as ArrowLeft } from "@phosphor-icons/react/dist/ssr/ArrowLeft";
import { ArrowRightIcon as ArrowRight } from "@phosphor-icons/react/dist/ssr/ArrowRight";
import { ArrowUpRightIcon as ArrowUpRight } from "@phosphor-icons/react/dist/ssr/ArrowUpRight";
import { ArrowUUpLeftIcon as ArrowUUpLeft } from "@phosphor-icons/react/dist/ssr/ArrowUUpLeft";
import { ArrowUUpRightIcon as ArrowUUpRight } from "@phosphor-icons/react/dist/ssr/ArrowUUpRight";
import { CaretRightIcon as CaretRight } from "@phosphor-icons/react/dist/ssr/CaretRight";
import { CheckIcon as Check } from "@phosphor-icons/react/dist/ssr/Check";
import { CopyIcon as Copy } from "@phosphor-icons/react/dist/ssr/Copy";
import { DotsSixVerticalIcon as DotsSixVertical } from "@phosphor-icons/react/dist/ssr/DotsSixVertical";
import { DotsThreeIcon as DotsThree } from "@phosphor-icons/react/dist/ssr/DotsThree";
import { ExportIcon as Export } from "@phosphor-icons/react/dist/ssr/Export";
import { HeartIcon as Heart } from "@phosphor-icons/react/dist/ssr/Heart";
import { HouseIcon as House } from "@phosphor-icons/react/dist/ssr/House";
import { MagnifyingGlassIcon as MagnifyingGlass } from "@phosphor-icons/react/dist/ssr/MagnifyingGlass";
import { MoonIcon as Moon } from "@phosphor-icons/react/dist/ssr/Moon";
import { StackIcon as Stack } from "@phosphor-icons/react/dist/ssr/Stack";
import { SunIcon as Sun } from "@phosphor-icons/react/dist/ssr/Sun";

/** One of Phosphor's icons: bold, as heavy as the labels on glass, or filled in for what is selected. */
const icon = (Glyph: Icon, usualSize: number) =>
  function PhosphorIcon({ filled = false, ...rest }: PhosphorProps & { filled?: boolean }) {
    return <Glyph size={usualSize} weight={filled ? "fill" : "bold"} aria-hidden="true" {...rest} />;
  };

export const HomeIcon = icon(House, 20);
export const SearchIcon = icon(MagnifyingGlass, 20);
export const HeartIcon = icon(Heart, 20);
export const LayersIcon = icon(Stack, 20);
export const UndoIcon = icon(ArrowUUpLeft, 20);
export const RedoIcon = icon(ArrowUUpRight, 20);
export const ShareIcon = icon(Export, 20);
export const MoreIcon = icon(DotsThree, 20);
export const ArrowLeftIcon = icon(ArrowLeft, 16);
export const ArrowRightIcon = icon(ArrowRight, 16);
export const ArrowUpRightIcon = icon(ArrowUpRight, 14);
export const ChevronRightIcon = icon(CaretRight, 14);
export const GripIcon = icon(DotsSixVertical, 14);
export const SunIcon = icon(Sun, 16);
export const MoonIcon = icon(Moon, 16);
export const CopyIcon = icon(Copy, 14);
export const CheckIcon = icon(Check, 14);

/** GitHub's own mark, which isn't to be redrawn. */
export function GitHubIcon({ size = 18, ...rest }: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" {...rest}>
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.589 2 12.248c0 4.528 2.865 8.37 6.839 9.725.5.095.683-.222.683-.493 0-.243-.009-.887-.014-1.741-2.782.619-3.369-1.375-3.369-1.375-.455-1.183-1.11-1.498-1.11-1.498-.908-.636.069-.623.069-.623 1.003.072 1.531 1.055 1.531 1.055.892 1.566 2.341 1.114 2.91.852.091-.662.349-1.114.635-1.37-2.221-.259-4.555-1.138-4.555-5.064 0-1.118.39-2.033 1.029-2.75-.103-.259-.446-1.301.098-2.712 0 0 .84-.276 2.75 1.051A9.364 9.364 0 0 1 12 6.844c.85.004 1.705.118 2.504.345 1.909-1.327 2.748-1.051 2.748-1.051.545 1.411.202 2.453.1 2.712.64.717 1.028 1.632 1.028 2.75 0 3.936-2.338 4.802-4.566 5.056.359.317.679.942.679 1.899 0 1.371-.012 2.477-.012 2.814 0 .274.18.593.688.492C19.138 20.614 22 16.774 22 12.248 22 6.589 17.523 2 12 2Z"
      />
    </svg>
  );
}
