"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

/** A value that the page keeps, or the control itself where the page doesn't. `set` can be called at any time. */
export function useOwned<T>(given: T | undefined, first: T, onChange?: (next: T) => void): [value: T, set: (next: T) => void] {
  const [own, setOwn] = useState(first);
  const latest = useRef(onChange);
  latest.current = onChange;
  const isGiven = given !== undefined;
  const set = useCallback(
    (next: T) => {
      if (!isGiven) setOwn(next);
      latest.current?.(next);
    },
    [isGiven],
  );
  return [isGiven ? given : own, set];
}

/** Calls `reset` when the form around `element` is reset. */
export function useFormReset(element: RefObject<HTMLElement | null>, reset: (() => void) | undefined): void {
  const latest = useRef(reset);
  latest.current = reset;
  const isNeeded = reset !== undefined;
  useEffect(() => {
    const form = isNeeded ? element.current?.closest("form") : null;
    if (!form) return;
    const onReset = () => latest.current?.();
    form.addEventListener("reset", onReset);
    return () => form.removeEventListener("reset", onReset);
  }, [element, isNeeded]);
}
