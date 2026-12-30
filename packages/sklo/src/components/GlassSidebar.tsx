"use client";

import {
  createContext,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
  type FocusEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { PointerSpeed, projectFlick } from "../core/gesture.ts";
import { BackEntry } from "./backEntry.ts";
import { hasIcon, iconSlotContent, type GlassIconInput } from "./iconSlot.ts";
import { holdPage, OWN_GESTURE, PANEL_FROST, SLOP, TYPED_IN } from "./modal.tsx";
import { giveBackFocus, loopTab, tabStops } from "./overlays.ts";
import {
  markRow,
  PourPanel,
  PourRoot,
  PourTrigger,
  usePour,
  useTriggerId,
  type PourContentProps,
  type PourProps,
  type PourTriggerProps,
} from "./pour.tsx";

export interface GlassSidebarProps extends PourProps {
  /**
   * Goes to the page of a link, once the sidebar is out of sight: a new page takes longer than a frame. Hand
   * the address to your router here, and let it `replace` the entry in the history if it says so. Without
   * this the browser loads the page by itself.
   */
  readonly onNavigate?: (href: string, options: { readonly replace: boolean }) => void;
  /** Has the back button, and the gesture for it, close the sidebar and not leave the page (default false). */
  readonly closeOnBack?: boolean;
}

/** What a link in the sidebar does when it is followed. */
const FollowContext = createContext<(event: MouseEvent<HTMLElement>) => void>(() => {});

/** Up to the top of the page, or to the part of it that `hash` names. */
function scrollToPart(hash: string): void {
  if (hash) document.getElementById(decodeURIComponent(hash.slice(1)))?.scrollIntoView();
  else window.scrollTo(0, 0);
}

function GlassSidebarRoot({
  open: controlledOpen,
  defaultOpen = false,
  onOpenChange,
  onClosed,
  onNavigate,
  closeOnBack = false,
  frost = PANEL_FROST,
  children,
  ...rest
}: GlassSidebarProps) {
  const [ownOpen, setOwnOpen] = useState(defaultOpen);
  const open = controlledOpen ?? ownOpen;
  /** Where to go once it is out of sight. */
  const next = useRef<(() => void) | null>(null);
  const back = useRef<BackEntry | null>(null);

  const turn = (wanted: boolean) => {
    // A page has been chosen, and it comes as soon as the sidebar is away.
    if (wanted && next.current) return;
    if (controlledOpen === undefined) setOwnOpen(wanted);
    onOpenChange?.(wanted);
  };
  const go = () => {
    const to = next.current;
    next.current = null;
    to?.();
  };
  const latest = useRef({ turn, go, onNavigate });
  useLayoutEffect(() => {
    latest.current = { turn, go, onNavigate };
  });

  useEffect(() => {
    if (!closeOnBack) return;
    const entry = new BackEntry((wanted) => latest.current.turn(wanted));
    back.current = entry;
    const deafen = entry.listen();
    return () => {
      deafen();
      back.current = null;
    };
  }, [closeOnBack]);

  useEffect(() => {
    const entry = back.current;
    if (!open || !entry) return;
    entry.open();
    return () => entry.close();
  }, [open, closeOnBack]);

  // Taken out of the page before it was out of sight, it still goes where it was asked to.
  useEffect(() => () => latest.current.go(), []);

  const follow = useMemo(
    () => (event: MouseEvent<HTMLElement>) => {
      const link = event.currentTarget;
      if (!(link instanceof HTMLAnchorElement) || event.defaultPrevented) return;
      const { href, hash, origin } = link;
      if (href === window.location.href) {
        // Routers do nothing about an address that they are at already.
        event.preventDefault();
        next.current = () => scrollToPart(hash);
        return;
      }
      back.current?.leave();
      if (!latest.current.onNavigate || origin !== window.location.origin) return;
      event.preventDefault();
      const to = link.getAttribute("href") as string;
      next.current = () => latest.current.onNavigate?.(to, { replace: back.current?.yields() ?? false });
    },
    [],
  );

  return (
    <FollowContext.Provider value={follow}>
      <PourRoot
        {...rest}
        kind="sidebar"
        frost={frost}
        open={open}
        onOpenChange={turn}
        onClosed={() => {
          onClosed?.();
          go();
        }}
      >
        {children}
      </PourRoot>
    </FollowContext.Provider>
  );
}

export type GlassSidebarTriggerProps = PourTriggerProps;

/** The `GlassButton` that the sidebar pours out of. */
function GlassSidebarTrigger(props: GlassSidebarTriggerProps) {
  return <PourTrigger {...props} owner="GlassSidebar" />;
}

/** px that a finger has to carry it towards the edge that it lies at, or that a flick would. */
const AWAY = 72;

/** Calls `onAway` when a finger pushes the panel to the side it lies on. What it was put down on is not clicked. */
function followSwipe(panel: HTMLElement, onAway: () => void, signal: AbortSignal): void {
  let press: { readonly id: number; readonly x: number; readonly y: number } | null = null;
  let swiped = false;
  const speed = new PointerSpeed();
  panel.addEventListener(
    "pointerdown",
    (event) => {
      swiped = false;
      press = null;
      if (event.button !== 0 || !event.isPrimary || (event.target as Element).closest(`${OWN_GESTURE}, ${TYPED_IN}`)) return;
      press = { id: event.pointerId, x: event.clientX, y: event.clientY };
      speed.start(event.clientX, event.timeStamp);
    },
    { signal },
  );
  window.addEventListener(
    "pointermove",
    (event) => {
      if (event.pointerId !== press?.id) return;
      speed.follow(event);
      const [dx, dy] = [Math.abs(event.clientX - press.x), Math.abs(event.clientY - press.y)];
      if (dx > SLOP && dx > dy) swiped = true;
    },
    { signal },
  );
  // The glass gives under the finger by itself. Let go far enough to the side, it pours back.
  window.addEventListener(
    "pointerup",
    (event) => {
      if (event.pointerId !== press?.id) return;
      const { left, right } = panel.getBoundingClientRect();
      const side = left + right > window.innerWidth ? 1 : -1;
      const way = (event.clientX - press.x) * side;
      press = null;
      if (swiped && way > 0 && way + projectFlick(speed.read(event.timeStamp)) * side > AWAY) onAway();
    },
    { signal },
  );
  window.addEventListener("pointercancel", () => void (press = null), { signal });
  // A mouse would take the link along.
  panel.addEventListener("dragstart", (event) => event.preventDefault(), { signal });
  panel.addEventListener(
    "click",
    (event) => {
      // The keyboard clicks without a press, so without a count of them.
      if (!swiped || event.detail === 0) return;
      event.preventDefault();
      event.stopPropagation();
    },
    { capture: true, signal },
  );
}

export type GlassSidebarContentProps = PourContentProps;

const ROWS = ".sklo-sidebar__item:not(:disabled)";

function GlassSidebarContent({ children, className, ...rest }: GlassSidebarContentProps) {
  const ctx = usePour("GlassSidebar");
  const { contentRef, triggerRef, setOpen, open, mounted } = ctx;
  const label = rest["aria-label"];
  const triggerId = useTriggerId(ctx);

  const close = useRef(setOpen);
  useLayoutEffect(() => {
    close.current = setOpen;
  });
  useLayoutEffect(() => {
    const panel = contentRef.current;
    const overlay = panel?.parentElement;
    if (!open || !panel || !overlay) return;
    const button = triggerRef.current;
    const hold = new AbortController();
    holdPage(overlay, hold.signal);
    return () => {
      hold.abort();
      giveBackFocus(panel, button);
    };
  }, [open, mounted, contentRef, triggerRef]);
  // The click that a swipe ends with comes when it is closing already.
  useEffect(() => {
    if (!mounted || !contentRef.current) return;
    const listening = new AbortController();
    followSwipe(contentRef.current, () => close.current(false), listening.signal);
    return () => listening.abort();
  }, [mounted, contentRef]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    loopTab(event, contentRef.current);
    const rows = Array.from(contentRef.current?.querySelectorAll<HTMLElement>(ROWS) ?? []);
    const at = rows.indexOf(document.activeElement as HTMLElement);
    // Something else on it, such as a field, may need these keys.
    if (rows.length === 0 || (at < 0 && document.activeElement !== contentRef.current)) return;
    const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? -1 : at - 1, Home: 0, End: -1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    rows[(to + rows.length) % rows.length].focus();
  };

  return (
    <PourPanel
      owner="GlassSidebar"
      firstStop={(panel) => panel.querySelector<HTMLElement>(`${ROWS}[aria-current]`) ?? tabStops(panel)[0]}
      onPanelKeyDown={onKeyDown}
      onPointerLeave={() => markRow(ctx, null)}
      onScroll={() => {
        const at = document.activeElement;
        if (at?.matches(`${ROWS}:focus-visible`)) markRow(ctx, at);
      }}
      className={className}
      {...rest}
    >
      <nav className="sklo-sidebar__nav" aria-label={label} aria-labelledby={label ? undefined : triggerId}>
        {children}
      </nav>
    </PourPanel>
  );
}

export interface GlassSidebarSectionProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  /** A word or two for what the pages have in common. Without one there is a line above, and it needs an `aria-label`. */
  readonly title?: ReactNode;
  /** `GlassSidebar.Item`s. */
  readonly children: ReactNode;
}

function GlassSidebarSection({ title, children, className, ...rest }: GlassSidebarSectionProps) {
  const id = useId();
  return (
    <section
      aria-labelledby={title ? id : undefined}
      {...rest}
      className={`sklo-sidebar__section${className ? ` ${className}` : ""}`}
    >
      {title ? (
        <h2 id={id} className="sklo-sidebar__title">
          {title}
        </h2>
      ) : (
        <div className="sklo-sidebar__line" />
      )}
      <ul className="sklo-sidebar__list">{children}</ul>
    </section>
  );
}

export interface GlassSidebarItemProps extends Omit<HTMLAttributes<HTMLElement>, "children"> {
  /** The page it leads to. Without one it is a button. */
  readonly href?: string;
  readonly target?: string;
  readonly rel?: string;
  readonly icon?: GlassIconInput;
  /** It is the page that people are on. */
  readonly current?: boolean;
  readonly disabled?: boolean;
  readonly children: ReactNode;
}

/** Whether the browser is to open the link somewhere else, and this page stays as it is. */
const opensElsewhere = (event: MouseEvent<HTMLElement>) => {
  const { target } = event.currentTarget as HTMLAnchorElement;
  return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || (Boolean(target) && target !== "_self");
};

function GlassSidebarItem({
  href,
  icon,
  current = false,
  disabled = false,
  children,
  className,
  onClick,
  onPointerEnter,
  onFocus,
  ...rest
}: GlassSidebarItemProps) {
  const ctx = usePour("GlassSidebar");
  const follow = useContext(FollowContext);
  const id = useId();
  const props = {
    ...rest,
    "aria-current": current ? ("page" as const) : undefined,
    className: `sklo-sidebar__item${className ? ` ${className}` : ""}`,
    onPointerEnter: (event: ReactPointerEvent<HTMLElement>) => {
      if (!disabled) markRow(ctx, event.currentTarget);
      onPointerEnter?.(event);
    },
    onFocus: (event: FocusEvent<HTMLElement>) => {
      if (event.currentTarget.matches(":focus-visible")) markRow(ctx, event.currentTarget);
      onFocus?.(event);
    },
    onClick: (event: MouseEvent<HTMLElement>) => {
      onClick?.(event);
      if (href !== undefined && opensElsewhere(event)) return;
      follow(event);
      ctx.setOpen(false);
    },
  };
  const content = (
    <>
      {hasIcon(icon) && <span className="sklo-sidebar__icon" aria-hidden="true" {...iconSlotContent(icon, `${id}-icon`)} />}
      <span className="sklo-sidebar__label">{children}</span>
    </>
  );
  return (
    <li>
      {href !== undefined && !disabled ? (
        <a href={href} {...props}>
          {content}
        </a>
      ) : (
        <button type="button" disabled={disabled} {...props}>
          {content}
        </button>
      )}
    </li>
  );
}

/**
 * The places of an app on a panel of glass as tall as the window, which pours out of its button. The page
 * under it stays where it is and dims. It closes by a press beside it, a swipe to its side, or Escape, and a
 * page that was chosen there comes once it is out of sight.
 */
export const GlassSidebar = /* @__PURE__ */ Object.assign(GlassSidebarRoot, {
  Trigger: GlassSidebarTrigger,
  Content: GlassSidebarContent,
  Section: GlassSidebarSection,
  Item: GlassSidebarItem,
});
