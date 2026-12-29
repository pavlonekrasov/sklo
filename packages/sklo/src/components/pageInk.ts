import { useEffect, type RefObject } from "react";
import { isDarkAround } from "../engine/layers/shared.ts";

/**
 * Gives `element` the ink of the page around it, and again whenever the page turns light or dark. Returns how
 * to stop. Glass that nothing draws has nobody else to tell it.
 */
export function followPage(element: HTMLElement): () => void {
  const read = () => {
    const ink = isDarkAround(element) ? "light" : "dark";
    if (element.dataset.fg !== ink) element.dataset.fg = ink;
  };
  read();
  const input = new AbortController();
  const { signal } = input;
  const theme = new MutationObserver(read);
  for (const root of [document.documentElement, document.body]) theme.observe(root, { attributes: true });
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", read, { signal });
  // A page that fades from one to the other is only there at the end of it.
  document.addEventListener("transitionend", (event) => event.propertyName === "color" && read(), { signal });
  return () => {
    input.abort();
    theme.disconnect();
    delete element.dataset.fg;
  };
}

/** Has a pane follow the page for as long as it is frost, unless its ink is `given`. `useLayer` sees to it for all it is called for. */
export function usePageInk(ref: RefObject<HTMLElement | null>, drawn: boolean, given: "light" | "dark" | undefined): void {
  useEffect(() => {
    const element = ref.current;
    // On other glass it is only a fill, and has the ink of that.
    if (given || !element?.matches('.sklo-glass-surface[data-glass-mode="frost"]')) return;
    return followPage(element);
  }, [ref, drawn, given]);
}
