"use client";

import { useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { DaylightFeedBackdrop, OpticsGridBackdrop, SplitPolarityBackdrop, TwistedRibbonBackdrop } from "./LabBackdrops";
import "./ComponentBench.css";

export const BENCH_TEXT =
  "Glass lies above what a page has to say, and never in it. What is under a control still counts, so it bends at the rim and can be made out through the middle. ";

const BACKDROPS: Record<string, ReactNode> = {
  grid: <OpticsGridBackdrop />,
  feed: <DaylightFeedBackdrop activeLabel="Bench" />,
  ribbon: <TwistedRibbonBackdrop />,
  split: <SplitPolarityBackdrop />,
};

const nothing = () => () => {};

/** `?backdrop=grid&dir=rtl&long=1`: what the check that opened the page wants to see. */
export function useBench() {
  const query = new URLSearchParams(useSyncExternalStore(nothing, () => window.location.search, () => ""));
  const [log, setLog] = useState<string[]>([]);
  const dir = query.get("dir");
  useEffect(() => {
    if (dir) document.documentElement.dir = dir;
  }, [dir]);
  const long = query.has("long");
  return {
    query,
    say: (what: string) => setLog((all) => [...all, what]),
    text: (short: string, longer: string) => (long ? longer : short),
    log,
  };
}

/** The page under the controls, and what they said. */
export function BenchPage({ query, log, children }: { query: URLSearchParams; log: readonly string[]; children: ReactNode }) {
  const backdrop = query.get("backdrop") ?? "plain";
  return (
    <main className="bench" data-bench={backdrop}>
      <div className={`bench__page bench__page--${backdrop}`}>
        {BACKDROPS[backdrop] ?? <p className="bench__text">{BENCH_TEXT.repeat(12)}</p>}
      </div>
      {children}
      <output id="log" hidden>
        {log.join("|")}
      </output>
    </main>
  );
}
