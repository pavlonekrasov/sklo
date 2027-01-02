import { isDarkAround } from "./layers/shared.ts";

/**
 * Gives `element` the ink of the page around it, and again whenever the page turns light or dark.
 * Returns a cleanup function. Glass that nothing draws has nobody else to tell it.
 */
export function followPage(element: HTMLElement): () => void {
  const read = () => {
    const ink = isDarkAround(element) ? "light" : "dark";
    if (element.dataset.fg !== ink) element.dataset.fg = ink;
  };
  read();
  const input = new AbortController();
  const { signal } = input;
  const theme = typeof MutationObserver !== "undefined" ? new MutationObserver(read) : null;
  if (theme) {
    for (const root of [document.documentElement, document.body]) {
      if (root) theme.observe(root, { attributes: true });
    }
  }
  window.matchMedia?.("(prefers-color-scheme: dark)")?.addEventListener("change", read, { signal });
  document.addEventListener?.("transitionend", (event) => event.propertyName === "color" && read(), { signal });
  return () => {
    input.abort();
    theme?.disconnect();
    delete element.dataset.fg;
  };
}
