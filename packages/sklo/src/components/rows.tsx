"use client";

/** Rows on a panel that pours: those of a menu, of a context menu and of a select. */

import { useId, useRef, type ButtonHTMLAttributes, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { hasIcon, iconSlotContent, type GlassIconInput } from "./iconSlot.ts";
import { markRow, PourPanel, usePour, type PourPanelProps } from "./pour.tsx";

export type RowRole = "menuitem" | "option";

/** What a row that can be chosen matches. */
export const rowSelector = (role: RowRole) => `[role="${role}"]:not([aria-disabled="true"])`;

export const rowsOf = (panel: HTMLElement | null, role: RowRole) =>
  Array.from(panel?.querySelectorAll<HTMLElement>(rowSelector(role)) ?? []);

interface RowsPanelProps extends Omit<PourPanelProps, "firstStop" | "onPanelKeyDown"> {
  readonly rowRole: RowRole;
  readonly firstStop?: PourPanelProps["firstStop"];
}

/** The panel. The arrow keys go through its rows, and the plate goes along. */
export function RowsPanel({ rowRole, firstStop, onKeyDown, onPointerMove, onScroll, ...props }: RowsPanelProps) {
  const ctx = usePour(props.owner);
  /** Where the mouse was last, in the window. */
  const mouse = useRef<{ x: number; y: number } | null>(null);

  const goTo = (row: HTMLElement) => {
    mouse.current = null;
    row.focus();
    markRow(ctx, row);
  };

  const step = (event: KeyboardEvent<HTMLDivElement>) => {
    onKeyDown?.(event);
    if (event.defaultPrevented) return;
    if (event.key === "Tab") {
      // On from the button, or from what the menu was about, as if there had been no list.
      (ctx.backTo.current ?? ctx.triggerRef.current)?.focus();
      ctx.setOpen(false);
      return;
    }
    const rows = rowsOf(ctx.contentRef.current, rowRole);
    if (rows.length === 0) return;
    const at = rows.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (event.key === "ArrowDown") next = at < 0 ? 0 : (at + 1) % rows.length;
    else if (event.key === "ArrowUp") next = at <= 0 ? rows.length - 1 : at - 1;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = rows.length - 1;
    if (next < 0) return;
    event.preventDefault();
    goTo(rows[next]);
  };

  return (
    <PourPanel
      firstStop={firstStop ?? ((panel) => rowsOf(panel, rowRole)[0])}
      onPanelKeyDown={step}
      onPointerLeave={() => {
        mouse.current = null;
        markRow(ctx, null);
      }}
      onPointerMove={(event: PointerEvent<HTMLDivElement>) => {
        mouse.current = event.pointerType === "touch" ? null : { x: event.clientX, y: event.clientY };
        onPointerMove?.(event);
      }}
      // The rows go away under the plate.
      onScroll={(event) => {
        const { x, y } = mouse.current ?? {};
        const under = x === undefined || y === undefined ? document.activeElement : document.elementFromPoint(x, y);
        const row = under?.closest(rowSelector(rowRole));
        markRow(ctx, row && ctx.contentRef.current?.contains(row) ? row : null);
        onScroll?.(event);
      }}
      {...props}
    />
  );
}

export interface RowProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  readonly children: ReactNode;
  readonly icon?: GlassIconInput;
  readonly shortcut?: string;
  readonly destructive?: boolean;
  /** Leaves the panel open when it is chosen. */
  readonly keepOpen?: boolean;
  readonly onSelect?: () => void;
}

interface AnyRowProps extends RowProps {
  readonly owner: string;
  readonly rowRole: RowRole;
  /** What comes before the icon. */
  readonly sign?: ReactNode;
}

export function Row({
  owner,
  rowRole,
  sign,
  children,
  icon,
  shortcut,
  destructive = false,
  keepOpen = false,
  disabled = false,
  onSelect,
  onClick,
  onPointerEnter,
  onFocus,
  className,
  ...rest
}: AnyRowProps) {
  const ctx = usePour(owner);
  const itemId = useId();

  return (
    <button
      type="button"
      role={rowRole}
      tabIndex={-1}
      disabled={disabled}
      aria-disabled={disabled || undefined}
      className={`sklo-menu__item${destructive ? " sklo-menu__item--destructive" : ""}${className ? ` ${className}` : ""}`}
      onPointerEnter={(e) => {
        if (!disabled) markRow(ctx, e.currentTarget);
        onPointerEnter?.(e);
      }}
      onFocus={(e) => {
        if (!disabled && e.currentTarget.matches(":focus-visible")) markRow(ctx, e.currentTarget);
        onFocus?.(e);
      }}
      onClick={(e) => {
        if (disabled) return;
        onSelect?.();
        onClick?.(e);
        if (!keepOpen) ctx.setOpen(false);
      }}
      {...rest}
    >
      {sign}
      {hasIcon(icon) && (
        <span
          className="sklo-menu__item-icon"
          aria-hidden="true"
          {...iconSlotContent(icon, `${itemId}-icon`)}
        />
      )}
      <span className="sklo-menu__item-label">{children}</span>
      {shortcut && <span className="sklo-menu__item-shortcut">{shortcut}</span>}
    </button>
  );
}

/** A line between two groups of rows. */
export function RowsLine({ className }: { readonly className?: string }) {
  return <div role="separator" className={className ? `sklo-menu__separator ${className}` : "sklo-menu__separator"} />;
}

/** What the rows under it are about. */
export function RowsTitle({ children, className }: { readonly children: ReactNode; readonly className?: string }) {
  return <div className={className ? `sklo-menu__label ${className}` : "sklo-menu__label"}>{children}</div>;
}
