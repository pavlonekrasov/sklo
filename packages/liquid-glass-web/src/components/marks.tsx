/** The few signs that controls bring along themselves. */

export const LINE = { fill: "none", stroke: "currentColor", strokeLinecap: "round" } as const;

/** Closes or cancels. */
export function CrossMark() {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" {...LINE} strokeWidth={2}>
      <path d="m4.8 4.8 10.4 10.4m0-10.4L4.8 15.2" />
    </svg>
  );
}

/** At what is chosen. */
export function CheckMark() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" {...LINE} strokeLinejoin="round" strokeWidth={2}>
      <path d="m2.8 8.6 3.5 3.6 6.9-8.4" />
    </svg>
  );
}

/** Opens a list of which one is chosen. */
export function UpDownMark() {
  return (
    <svg viewBox="0 0 12 16" width="12" height="16" aria-hidden="true" {...LINE} strokeLinejoin="round" strokeWidth={1.9}>
      <path d="m2.6 5.8 3.4-3.4 3.4 3.4M2.6 10.2 6 13.6l3.4-3.4" />
    </svg>
  );
}

export function MinusMark() {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" {...LINE} strokeWidth={2}>
      <path d="M4 10h12" />
    </svg>
  );
}

export function PlusMark() {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true" {...LINE} strokeWidth={2}>
      <path d="M4 10h12M10 4v12" />
    </svg>
  );
}
