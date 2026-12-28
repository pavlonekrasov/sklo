"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArchiveIcon } from "@phosphor-icons/react/dist/ssr/Archive";
import { FolderIcon } from "@phosphor-icons/react/dist/ssr/Folder";
import { NoteIcon } from "@phosphor-icons/react/dist/ssr/Note";
import { SidebarSimpleIcon } from "@phosphor-icons/react/dist/ssr/SidebarSimple";
import {
  GlassActionSheet,
  GlassAlert,
  GlassButton,
  GlassMenu,
  GlassSearchField,
  GlassSegmentedControl,
  GlassSheet,
  GlassSidebar,
  GlassSlider,
  GlassSwitch,
  type GlassSheetDetent,
} from "@pavlonekrasov/liquid-glass-web";
import { BENCH_TEXT, BenchPage, useBench } from "./BenchPage";

const FOLDERS = ["Work", "Home", "Garden", "Recipes", "Travel", "Letters", "Receipts", "Ideas"];

export function PanelBench() {
  const router = useRouter();
  const { query, say, text, log } = useBench();
  const [sheet, setSheet] = useState<string | null>(null);
  const [asks, setAsks] = useState(false);
  const [detent, setDetent] = useState<GlassSheetDetent>("medium");
  const [level, setLevel] = useState(40);
  const [on, setOn] = useState(true);
  const [size, setSize] = useState("m");

  return (
    <BenchPage query={query} log={log}>
      <div className="bench__top">
        <GlassSidebar
          closeOnBack={query.has("back")}
          onOpenChange={(open) => say(`nav ${open}`)}
          onClosed={() => say("nav closed")}
          onNavigate={
            query.has("plain")
              ? undefined
              : (href, { replace }) => {
                  say(`go ${href} ${replace ? "replace" : "push"}`);
                  router[replace ? "replace" : "push"](href);
                }
          }
        >
          <GlassSidebar.Trigger id="nav" iconOnly icon={<SidebarSimpleIcon weight="bold" />} aria-label={text("All notes", "All notes and folders")} />
          <GlassSidebar.Content id="nav-panel">
            <GlassSearchField id="nav-find" />
            <GlassSidebar.Section title={text("Library", "Library and everything in it")}>
              <GlassSidebar.Item href={`/lab/panels?${query}`} current icon={<NoteIcon weight="fill" />}>
                {text("Notes", "Notes that have not been put into any of the folders")}
              </GlassSidebar.Item>
              <GlassSidebar.Item href="/lab/panels?page=archive" icon={<ArchiveIcon weight="bold" />}>
                Archive
              </GlassSidebar.Item>
              <GlassSidebar.Item onClick={() => say("empty")}>{text("Empty bin", "Donaudampfschifffahrtsgesellschaft")}</GlassSidebar.Item>
            </GlassSidebar.Section>
            <GlassSidebar.Section title="Folders">
              {FOLDERS.map((name) => (
                <GlassSidebar.Item key={name} href={`/lab/panels?page=${name}`} icon={<FolderIcon weight="bold" />} disabled={name === "Letters"}>
                  {name}
                </GlassSidebar.Item>
              ))}
            </GlassSidebar.Section>
            <GlassSidebar.Section aria-label="More">
              <GlassSidebar.Item href="/lab/panels?page=help">Help</GlassSidebar.Item>
            </GlassSidebar.Section>
          </GlassSidebar.Content>
        </GlassSidebar>
      </div>
      <div className="bench__middle">
        <GlassButton id="sheet" onClick={() => setSheet("sheet")}>
          Sheet
        </GlassButton>
        <GlassButton id="short" onClick={() => setSheet("short")}>
          Short
        </GlassButton>
        <GlassButton id="kept" onClick={() => setSheet("kept")}>
          Kept
        </GlassButton>
        <GlassActionSheet onOpenChange={(open) => say(`ask ${open}`)} onClosed={() => say("ask closed")}>
          <GlassActionSheet.Trigger id="ask">Discard</GlassActionSheet.Trigger>
          <GlassActionSheet.Content
            id="ask-panel"
            title={text("Keep this draft?", "Keep this draft and everything else that has been written down since?")}
            message={text("It has not been sent yet.", BENCH_TEXT)}
          >
            <GlassActionSheet.Cancel>{text("Cancel", "Cancel and go on writing where you were")}</GlassActionSheet.Cancel>
            <GlassActionSheet.Action onClick={() => say("save")}>{text("Save draft", "Save the draft for another day")}</GlassActionSheet.Action>
            <GlassActionSheet.Action destructive onClick={() => say("delete")}>
              {text("Delete draft", "Delete the draft and all of its pictures")}
            </GlassActionSheet.Action>
          </GlassActionSheet.Content>
        </GlassActionSheet>
      </div>

      <GlassSheet
        id="sheet-panel"
        open={sheet === "sheet"}
        onOpenChange={(open) => {
          say(`sheet ${open}`);
          setSheet(null);
        }}
        onClosed={() => say("sheet closed")}
        title={text("Notes", "Notes and everything else that has been written down since the spring")}
        action={
          <GlassButton prominent onClick={() => setSheet(null)}>
            Done
          </GlassButton>
        }
        onDetentChange={(to) => say(`detent ${to}`)}
      >
        <div className="bench__row">
          <span>Offline</span>
          <GlassSwitch checked={on} onCheckedChange={setOn} aria-label="Offline" />
        </div>
        <GlassSlider value={level} onValueChange={setLevel} max={100} aria-label="Text size" style={{ width: "100%" }} />
        <GlassSegmentedControl
          aria-label="Size"
          value={size}
          onChange={setSize}
          items={[
            { id: "s", label: "Small" },
            { id: "m", label: "Medium" },
            { id: "l", label: "Large" },
          ]}
        />
        <div className="bench__row">
          <GlassSearchField id="find" />
          <GlassMenu>
            <GlassMenu.Trigger id="font">Font</GlassMenu.Trigger>
            <GlassMenu.Content>
              <GlassMenu.Item onSelect={() => say("serif")}>Serif</GlassMenu.Item>
              <GlassMenu.Item onSelect={() => say("sans")}>Sans</GlassMenu.Item>
            </GlassMenu.Content>
          </GlassMenu>
        </div>
        <input className="bench__field" aria-label="Name" defaultValue="Draft" />
        <p>{BENCH_TEXT.repeat(14)}</p>
        <GlassActionSheet>
          <GlassActionSheet.Trigger id="last">Clear all</GlassActionSheet.Trigger>
          <GlassActionSheet.Content title="Clear all notes?">
            <GlassActionSheet.Action destructive>Clear</GlassActionSheet.Action>
            <GlassActionSheet.Cancel>Cancel</GlassActionSheet.Cancel>
          </GlassActionSheet.Content>
        </GlassActionSheet>
      </GlassSheet>

      <GlassSheet
        id="short-panel"
        open={sheet === "short"}
        onOpenChange={() => setSheet(null)}
        title="Share"
        detents={["content"]}
      >
        <p>{BENCH_TEXT}</p>
      </GlassSheet>

      <GlassSheet
        id="kept-panel"
        open={sheet === "kept"}
        onOpenChange={() => setAsks(true)}
        title="Draft"
        detents={["content", 0.6, "large"]}
        detent={detent}
        onDetentChange={setDetent}
      >
        <p>{BENCH_TEXT}</p>
      </GlassSheet>
      <GlassAlert open={asks} onOpenChange={() => setAsks(false)} title="Throw this draft away?">
        <GlassAlert.Cancel>Keep it</GlassAlert.Cancel>
        <GlassAlert.Action destructive onClick={() => setSheet(null)}>
          Throw away
        </GlassAlert.Action>
      </GlassAlert>
    </BenchPage>
  );
}
