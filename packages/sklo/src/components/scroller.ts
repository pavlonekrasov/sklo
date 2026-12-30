/** What scrolls under `piece`: something around it or beside it, right there, or else the window. */
export function scrollerUnder(piece: HTMLElement): Element {
  const { left, top, width, height } = piece.getBoundingClientRect();
  const [x, y] = [left + width / 2, top + height / 2];
  const scrolls = (element: Element) => {
    if (element.scrollHeight <= element.clientHeight + 2) return false;
    if (!/auto|scroll/.test(getComputedStyle(element).overflowY)) return false;
    const box = element.getBoundingClientRect();
    return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
  };
  for (let around = piece.parentElement; around && around !== document.body; around = around.parentElement) {
    if (scrolls(around)) return around;
    const beside = Array.from(around.children).find(scrolls);
    if (beside) return beside;
  }
  return document.scrollingElement ?? document.documentElement;
}
