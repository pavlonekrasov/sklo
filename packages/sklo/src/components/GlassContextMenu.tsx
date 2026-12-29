"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import { prepareMenu } from "../engine/layers/menuLayer.ts";
import { ContextPress, type PressedAt } from "./contextPress.ts";
import { markRow, PourRoot, usePour, type PourProps } from "./pour.tsx";
import { Row, rowSelector, RowsLine, RowsPanel, RowsTitle, type RowProps } from "./rows.tsx";
import { UNDER_FILLS } from "./underGlass.ts";
import { useGlass, useMaterialProps, usePrepared, useSharedRef } from "./useGlass.ts";

export interface GlassContextMenuProps
  extends Omit<PourProps, "open" | "defaultOpen" | "align" | "glassTrigger" | "onClosed"> {
  /** Called once it is out of sight. */
  readonly onClosed?: () => void;
  /** Leaves the browser's own menu alone. */
  readonly disabled?: boolean;
}

const OWNER = "GlassContextMenu";

/** Each time it is opened it is a menu of its own, so one can still fold away here while the next one opens there. */
interface Opening {
  readonly id: number;
  readonly at: PressedAt;
}

interface ContextMenuState {
  readonly look: Omit<GlassContextMenuProps, "children">;
  readonly openings: readonly Opening[];
  /** The one that is open. */
  readonly current: number | null;
  readonly show: (at: PressedAt) => void;
  readonly close: (id: number) => void;
  readonly drop: (id: number) => void;
}

const ContextMenuContext = createContext<ContextMenuState | null>(null);

function useContextMenu(): ContextMenuState {
  const state = useContext(ContextMenuContext);
  if (!state) throw new Error(`${OWNER} subcomponents must be rendered inside <${OWNER}>`);
  return state;
}

function GlassContextMenuRoot({ children, ...look }: GlassContextMenuProps) {
  const [openings, setOpenings] = useState<readonly Opening[]>([]);
  const [current, setCurrent] = useState<number | null>(null);
  const count = useRef(0);
  const latest = useRef(look);
  latest.current = look;
  // A menu is only there while it is open, which is too late.
  const [material] = useMaterialProps(look);
  usePrepared(prepareMenu, useGlass(material));

  const show = useCallback((at: PressedAt) => {
    const id = ++count.current;
    setOpenings((others) => [...others, { id, at }]);
    setCurrent(id);
    latest.current.onOpenChange?.(true);
  }, []);
  const close = useCallback((id: number) => {
    setCurrent((now) => (now === id ? null : now));
    latest.current.onOpenChange?.(false);
  }, []);
  const drop = useCallback((id: number) => {
    setOpenings((all) => all.filter((opening) => opening.id !== id));
    latest.current.onClosed?.();
  }, []);

  const state = useMemo(() => ({ look, openings, current, show, close, drop }), [look, openings, current, show, close, drop]);
  return <ContextMenuContext.Provider value={state}>{children}</ContextMenuContext.Provider>;
}

export interface GlassContextMenuTriggerProps extends HTMLAttributes<HTMLDivElement> {
  readonly ref?: Ref<HTMLDivElement>;
}

/** What the menu is about. A right click opens it there, and so does a long press. */
function GlassContextMenuTrigger({ className, ref, ...rest }: GlassContextMenuTriggerProps) {
  const { look, show } = useContextMenu();
  const [area, setArea] = useSharedRef(ref);
  const isOff = look.disabled === true;
  useEffect(() => {
    if (!area.current || isOff) return;
    const press = new ContextPress(area.current, show);
    return () => press.leave();
  }, [area, show, isOff]);
  return <div {...rest} ref={setArea} className={`sklo-context-menu__area${className ? ` ${className}` : ""}`} />;
}

export interface GlassContextMenuContentProps extends HTMLAttributes<HTMLDivElement> {
  readonly children?: ReactNode;
}

function GlassContextMenuContent({ children, className, ...rest }: GlassContextMenuContentProps) {
  const { look, openings, current, close, drop } = useContextMenu();
  const { disabled: _, onOpenChange: __, onClosed: ___, ...glass } = look;
  return openings.map(({ id, at }) =>
    // In the page itself it would take up a line.
    createPortal(
      <PourRoot
        {...glass}
        kind="menu"
        glassTrigger={false}
        align={at.align}
        open={id === current}
        onOpenChange={(open) => !open && close(id)}
        onClosed={() => drop(id)}
      >
        <PressedPoint at={at} />
        <RowsPanel
          aria-labelledby={undefined}
          {...rest}
          owner={OWNER}
          rowRole="menuitem"
          sideOffset={0}
          contrast={UNDER_FILLS}
          className={`sklo-menu__content--ample${className ? ` ${className}` : ""}`}
          onContextMenu={(event) => event.preventDefault()}
        >
          {children}
        </RowsPanel>
      </PourRoot>,
      document.body,
      id,
    ),
  );
}

/** How far a finger has to go before the row it lets go of counts, in CSS px. */
const SLIDE = 12;

/** The place that the menu pours out of, and the finger that is still down there. */
function PressedPoint({ at }: { readonly at: PressedAt }) {
  const ctx = usePour(OWNER);
  const { open, setOpen, triggerRef, contentRef, backTo, byPointer } = ctx;
  useLayoutEffect(() => {
    backTo.current = at.from;
    byPointer.current = at.press !== "key";
  }, [at, backTo, byPointer]);

  // Without lifting it, the finger can go on to a row and choose it by letting go there.
  useEffect(() => {
    if (!open || at.pointerId === null) return;
    const input = new AbortController();
    const { signal } = input;
    let isFar = false;
    const rowUnder = ({ clientX, clientY }: PointerEvent) => {
      const row = document.elementFromPoint(clientX, clientY)?.closest<HTMLElement>(rowSelector("menuitem"));
      return row && contentRef.current?.contains(row) ? row : null;
    };
    const mine = (event: PointerEvent) => event.pointerId === at.pointerId;
    window.addEventListener("pointermove", (event) => {
      if (!mine(event)) return;
      isFar ||= Math.hypot(event.clientX - at.x, event.clientY - at.y) > SLIDE;
      if (isFar) markRow(ctx, rowUnder(event));
    }, { signal });
    window.addEventListener("pointerup", (event) => {
      if (!mine(event)) return;
      input.abort();
      if (isFar) rowUnder(event)?.click();
    }, { signal });
    window.addEventListener("pointercancel", (event) => mine(event) && input.abort(), { signal });
    return () => input.abort();
    // The context changes with every render around it, and the press with none.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, at, contentRef]);

  // It belongs to a place on the page, which has gone when that scrolls.
  useEffect(() => {
    if (!open) return;
    const leave = ({ target }: Event) => {
      if (!(target instanceof Node && contentRef.current?.contains(target))) setOpen(false);
    };
    window.addEventListener("scroll", leave, { passive: true, capture: true });
    return () => window.removeEventListener("scroll", leave, true);
  }, [open, setOpen, contentRef]);

  const { x, y, reach } = at;
  return (
    <span
      ref={(span) => void (triggerRef.current = span)}
      className="sklo-context-menu__at"
      style={{ left: x - reach, top: y - reach, width: 2 * reach, height: 2 * reach }}
    />
  );
}

export type GlassContextMenuItemProps = RowProps;

function GlassContextMenuItem(props: GlassContextMenuItemProps) {
  return <Row {...props} owner={OWNER} rowRole="menuitem" />;
}

/**
 * The menu of something on the page, at the point where it is right-clicked or pressed for a while. It isn't
 * to be seen until then, so everything on it has to be somewhere else as well.
 */
export const GlassContextMenu = /* @__PURE__ */ Object.assign(GlassContextMenuRoot, {
  Trigger: GlassContextMenuTrigger,
  Content: GlassContextMenuContent,
  Item: GlassContextMenuItem,
  Separator: RowsLine,
  Label: RowsTitle,
});
