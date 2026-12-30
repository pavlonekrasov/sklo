import { useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent, type RefObject } from "react";

/** Moves an element by a grip: drag it, use the arrow keys, or double-click to put it back. */
export function useMove(
  /** How far it may go from where it started, each way. */
  reach?: () => { x: number; y: number },
): { style: CSSProperties; grip: ReturnType<typeof gripProps>; reset: () => void } {
  const [at, setAt] = useState({ x: 0, y: 0 });
  const held = useRef<{ id: number; dx: number; dy: number } | null>(null);
  const moveTo = (x: number, y: number) => {
    const { x: maxX, y: maxY } = reach?.() ?? { x: Infinity, y: Infinity };
    setAt({ x: Math.max(-maxX, Math.min(maxX, x)), y: Math.max(-maxY, Math.min(maxY, y)) });
  };
  const reset = () => setAt({ x: 0, y: 0 });
  return { style: { translate: `${at.x}px ${at.y}px` }, grip: gripProps(at, moveTo, reset, held), reset };
}

function gripProps(
  at: { x: number; y: number },
  moveTo: (x: number, y: number) => void,
  reset: () => void,
  held: RefObject<{ id: number; dx: number; dy: number } | null>,
) {
  const letGo = () => {
    held.current = null;
  };
  return {
    onPointerDown: (event: PointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      held.current = { id: event.pointerId, dx: at.x - event.clientX, dy: at.y - event.clientY };
    },
    onPointerMove: (event: PointerEvent<HTMLElement>) => {
      const { current } = held;
      if (current?.id === event.pointerId) moveTo(event.clientX + current.dx, event.clientY + current.dy);
    },
    onPointerUp: letGo,
    onPointerCancel: letGo,
    onDoubleClick: reset,
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      const step = event.shiftKey ? 32 : 10;
      const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
      if (!by) return;
      event.preventDefault();
      moveTo(at.x + by[0], at.y + by[1]);
    },
  };
}
