import { useEffect, type RefObject } from "react";
import { followPage } from "../engine/pageInk.ts";

export { followPage };

/** Has a pane follow the page for as long as it is frost, unless its ink is `given`. `useLayer` sees to it for all it is called for. */
export function usePageInk(ref: RefObject<HTMLElement | null>, drawn: boolean, given: "light" | "dark" | undefined): void {
  useEffect(() => {
    const element = ref.current;
    // On other glass it is only a fill, and has the ink of that.
    if (given || !element?.matches('.sklo-glass-surface[data-glass-mode="frost"]')) return;
    return followPage(element);
  }, [ref, drawn, given]);
}
