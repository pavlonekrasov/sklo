"use client";

import { useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent, type Ref } from "react";
import { TypeAhead } from "../core/typeAhead.ts";
import type { GlassButtonSize } from "./GlassButton.tsx";
import type { GlassIconInput } from "./iconSlot.ts";
import { CheckMark, UpDownMark } from "./marks.tsx";
import { PourRoot, PourTrigger, usePour, type PourProps } from "./pour.tsx";
import { Row, rowsOf, RowsPanel } from "./rows.tsx";
import { AskedContrast, UNDER_FILLS } from "./underGlass.ts";
import { useFormReset, useOwned } from "./useOwned.ts";

export interface GlassSelectItem {
  readonly id: string;
  readonly label: string;
  readonly icon?: GlassIconInput;
  readonly disabled?: boolean;
}

export interface GlassSelectProps extends Omit<PourProps, "children"> {
  readonly items: readonly GlassSelectItem[];
  /** The `id` of what is chosen. Omit and use `defaultValue` for a control that keeps it itself. */
  readonly value?: string;
  readonly defaultValue?: string;
  readonly onChange?: (value: string) => void;
  /** On the button while nothing is chosen. */
  readonly placeholder?: string;
  /** Form field name: the chosen `id` is sent under it. */
  readonly name?: string;
  readonly size?: GlassButtonSize;
  readonly disabled?: boolean;
  /** Of the button, for a `<label>`. */
  readonly id?: string;
  readonly "aria-label"?: string;
  readonly "aria-labelledby"?: string;
  readonly "aria-describedby"?: string;
  /** Of the button. */
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly ref?: Ref<HTMLElement>;
}

const OWNER = "GlassSelect";

/**
 * One of several options, on a button that says which. The list pours out of it with a check mark at the
 * current one. For two to five short options that fit next to each other, use a `GlassSegmentedControl`.
 */
export function GlassSelect(props: GlassSelectProps) {
  const {
    items,
    value,
    defaultValue = "",
    onChange,
    placeholder = "",
    name,
    size,
    disabled = false,
    id,
    "aria-label": label,
    "aria-labelledby": labelledBy,
    "aria-describedby": describedBy,
    className,
    style,
    ref,
    ...pour
  } = props;
  const [chosen, choose] = useOwned(value, defaultValue, onChange);
  const names = { "aria-label": label, "aria-labelledby": labelledBy, "aria-describedby": describedBy };
  // The button has an id of its own, which `undefined` would replace.
  const button = { ref, size, disabled, className, style, ...names, ...(id !== undefined && { id }) };
  return (
    <PourRoot {...pour} kind="menu">
      <SelectButton {...button} items={items} chosen={chosen} placeholder={placeholder} reset={value === undefined ? () => choose(defaultValue) : undefined} />
      <SelectList items={items} chosen={chosen} choose={choose} />
      {name !== undefined && !disabled && <input type="hidden" name={name} value={chosen} />}
    </PourRoot>
  );
}

interface SelectButtonProps
  extends Pick<GlassSelectProps, "id" | "ref" | "size" | "disabled" | "className" | "style" | "aria-label" | "aria-labelledby" | "aria-describedby"> {
  readonly items: readonly GlassSelectItem[];
  readonly chosen: string;
  readonly placeholder: string;
  readonly reset?: () => void;
}

/** It is as wide as its longest option needs, so it keeps its size whatever is chosen. */
function SelectButton({ items, chosen, placeholder, reset, className, ...button }: SelectButtonProps) {
  const { open, setOpen, triggerRef, byPointer } = usePour(OWNER);
  useFormReset(triggerRef, reset);
  const isChosen = items.some((item) => item.id === chosen);
  return (
    <AskedContrast.Provider value={UNDER_FILLS}>
      <PourTrigger
        {...button}
        owner={OWNER}
        role="combobox"
        aria-haspopup="listbox"
        className={`lgw-select${className ? ` ${className}` : ""}`}
        trailingIcon={<UpDownMark />}
        onKeyDown={(event) => {
          // A letter opens the list, which goes on from there. Space is a press.
          if (open || event.key === " " || !TypeAhead.writes(event)) return;
          event.preventDefault();
          byPointer.current = false;
          setOpen(true);
        }}
      >
        <span className="lgw-select__value">
          {items.map((item) => (
            <span key={item.id} data-current={item.id === chosen || undefined}>
              {item.label}
            </span>
          ))}
          {placeholder && (
            <span className="lgw-select__placeholder" data-current={!isChosen || undefined}>
              {placeholder}
            </span>
          )}
        </span>
      </PourTrigger>
    </AskedContrast.Provider>
  );
}

interface SelectListProps {
  readonly items: readonly GlassSelectItem[];
  readonly chosen: string;
  readonly choose: (id: string) => void;
}

function SelectList({ items, chosen, choose }: SelectListProps) {
  const { open, mounted, contentRef, triggerRef, setOpen } = usePour(OWNER);
  const typed = useRef(new TypeAhead());
  const chosenRow = (panel: HTMLElement | null) => panel?.querySelector<HTMLElement>('[aria-selected="true"]:not(:disabled)');

  // A long list opens with the chosen one in the middle.
  useLayoutEffect(() => {
    const panel = contentRef.current;
    const row = open && panel && chosenRow(panel);
    if (row) panel.scrollTop = row.offsetTop - (panel.clientHeight - row.offsetHeight) / 2;
  }, [open, mounted, contentRef]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Tab") {
      // On from the button, as if there had been no list.
      triggerRef.current?.focus();
      setOpen(false);
      return;
    }
    if (!TypeAhead.writes(event) || (event.key === " " && !typed.current.isTyping(event.timeStamp))) return;
    event.preventDefault();
    const rows = rowsOf(contentRef.current, "option");
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const labels = rows.map((row) => row.textContent ?? "");
    rows[typed.current.find(event.key, labels, at, event.timeStamp)]?.focus();
  };

  return (
    <RowsPanel
      owner={OWNER}
      role="listbox"
      rowRole="option"
      isWide
      contrast={UNDER_FILLS}
      className="lgw-select__list lgw-menu__content--ample"
      firstStop={(panel) => chosenRow(panel) ?? rowsOf(panel, "option")[0]}
      onKeyDown={onKeyDown}
    >
      {items.map((item) => (
        <Row
          key={item.id}
          owner={OWNER}
          rowRole="option"
          aria-selected={item.id === chosen}
          disabled={item.disabled}
          icon={item.icon}
          sign={
            <span className="lgw-select__check" aria-hidden="true">
              {item.id === chosen && <CheckMark />}
            </span>
          }
          onSelect={() => {
            if (item.id !== chosen) choose(item.id);
          }}
        >
          {item.label}
        </Row>
      ))}
    </RowsPanel>
  );
}
