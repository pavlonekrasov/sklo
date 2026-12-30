/**
 * Has the browser's back button, or the gesture for it, close a panel and not leave the page. While it is
 * open the panel has an entry of its own in the history, at the address of the page.
 */

const MARK = "skloPanel";
const hasEntry = () => Boolean((window.history.state as Record<string, unknown> | null)?.[MARK]);

export class BackEntry {
  private readonly turn: (open: boolean) => void;
  private isOpen = false;
  /** The history is on its way back to the page without the panel. */
  private isGoingBack = false;
  /** The page that the entry belongs to, for as long as that is there. */
  private pageAt: string | null = null;

  /** `turn` opens and closes the panel, as the history says. */
  constructor(turn: (open: boolean) => void) {
    this.turn = turn;
  }

  listen(): () => void {
    window.addEventListener("popstate", this.onPop, true);
    return () => window.removeEventListener("popstate", this.onPop, true);
  }

  open(): void {
    this.isOpen = true;
    // A router keeps what it knows of the page in there.
    if (!hasEntry()) window.history.pushState({ ...window.history.state, [MARK]: true }, "");
    this.pageAt = window.location.href;
  }

  close(): void {
    if (this.isOpen && hasEntry() && !this.isGoingBack) {
      this.isGoingBack = true;
      window.history.back();
    }
    this.isOpen = false;
  }

  /** It closes for another page. That is to take the place of the entry, or it would be lost on the way back. */
  leave(): void {
    this.isOpen = false;
  }

  /** Whether there is an entry for the page that comes now to take the place of. */
  yields(): boolean {
    this.pageAt = null;
    return hasEntry();
  }

  private readonly onPop = (event: PopStateEvent): void => {
    // From the panel back to its page, which is still there: no router has to show it again.
    if (this.pageAt === window.location.href) event.stopImmediatePropagation();
    this.pageAt = null;
    if (this.isGoingBack) {
      this.isGoingBack = false;
      // Opened again before the history had arrived.
      if (this.isOpen) this.open();
    } else if (hasEntry() !== this.isOpen) {
      this.turn(!this.isOpen);
    }
  };
}
