"use client";

import { useState } from "react";
import {
  GlassAlert,
  GlassButton,
  GlassMenu,
  GlassPopover,
  GlassSearchField,
  GlassSlider,
  GlassSwitch,
  GlassTabBar,
  GlassToolbar,
} from "@pavlonekrasov/liquid-glass-web";
import { BENCH_TEXT, BenchPage, useBench } from "./BenchPage";
import { CopyIcon, HeartIcon, HomeIcon, LayersIcon } from "./Icons";

const TABS = [
  { id: "home", label: "Home", icon: <HomeIcon /> },
  { id: "saved", label: "Saved", icon: <HeartIcon /> },
  { id: "layers", label: "Layers", icon: <LayersIcon /> },
];

export function ComponentBench() {
  const { query, say, text, log } = useBench();
  const [tab, setTab] = useState("home");
  const [bold, setBold] = useState(true);
  const [wifi, setWifi] = useState(true);
  const [level, setLevel] = useState(40);
  const [alert, setAlert] = useState<string | null>(null);

  return (
    <BenchPage query={query} log={log}>
      <div className="bench__top">
        <GlassToolbar aria-label="Document" id="toolbar">
          <GlassToolbar.Group aria-label="Style" id="group">
            <GlassButton
              iconOnly
              aria-label="Bold"
              aria-pressed={bold}
              leadingIcon={<LayersIcon />}
              onClick={() => setBold(!bold)}
            />
            <GlassButton iconOnly aria-label="Copy" leadingIcon={<CopyIcon size={18} />} onClick={() => say("copy")} />
            <GlassButton iconOnly aria-label="Off" leadingIcon={<HeartIcon />} disabled />
            <GlassMenu>
              <GlassMenu.Trigger iconOnly aria-label="More" icon={<HomeIcon />} id="more" />
              <GlassMenu.Content>
                <GlassMenu.Item onSelect={() => say("rename")}>Rename</GlassMenu.Item>
                <GlassMenu.Item onSelect={() => say("duplicate")}>Duplicate</GlassMenu.Item>
                <GlassMenu.Item destructive onSelect={() => setAlert("delete")}>
                  Delete
                </GlassMenu.Item>
              </GlassMenu.Content>
            </GlassMenu>
          </GlassToolbar.Group>
          <GlassToolbar.Group aria-label="View">
            <GlassButton onClick={() => say("view")}>{text("View", "Show everything that has changed")}</GlassButton>
          </GlassToolbar.Group>
          <GlassToolbar.Spacer />
          <GlassButton prominent id="done" onClick={() => say("done")}>
            Done
          </GlassButton>
        </GlassToolbar>
      </div>

      <div className="bench__middle">
        <GlassPopover onOpenChange={(open) => say(`popover ${open}`)} onClosed={() => say("popover closed")}>
          <GlassPopover.Trigger id="popover">Options</GlassPopover.Trigger>
          <GlassPopover.Content id="popover-panel" aria-label="Options">
            <h2 className="bench__title">{text("Reading", "Reading and everything else that has to do with it")}</h2>
            <div className="bench__row">
              <span>Offline</span>
              <GlassSwitch checked={wifi} onCheckedChange={setWifi} aria-label="Offline" />
            </div>
            <GlassSlider value={level} onValueChange={setLevel} aria-label="Text size" style={{ width: "100%" }} />
            <input className="bench__field" aria-label="Name" defaultValue="Draft" />
            <div className="bench__row">
              <GlassMenu>
                <GlassMenu.Trigger id="nested">Font</GlassMenu.Trigger>
                <GlassMenu.Content>
                  <GlassMenu.Item onSelect={() => say("serif")}>Serif</GlassMenu.Item>
                  <GlassMenu.Item onSelect={() => say("sans")}>Sans</GlassMenu.Item>
                </GlassMenu.Content>
              </GlassMenu>
              <GlassPopover.Close prominent>Done</GlassPopover.Close>
            </div>
          </GlassPopover.Content>
        </GlassPopover>
        <GlassButton id="ask" onClick={() => setAlert("ask")}>
          Ask
        </GlassButton>
        <GlassButton id="delete" onClick={() => setAlert("delete")}>
          Delete
        </GlassButton>
        <GlassButton id="three" onClick={() => setAlert("three")}>
          Three
        </GlassButton>
        <GlassSearchField
          id="search"
          align="center"
          placeholder={text("Search", "Search everything that you have written here")}
          onSearch={(value) => say(`search ${value}`)}
          onCancel={() => say("cancel search")}
          onActiveChange={(active) => say(`search active ${active}`)}
        />
      </div>

      <div className="bench__bottom">
        <GlassTabBar items={TABS} value={tab} onChange={setTab} aria-label="Bench" />
        <GlassSearchField
          id="round"
          collapsible
          align="end"
          placeholder="Search the bench"
          style={{ "--lgw-search-height": "60px" } as React.CSSProperties}
        />
      </div>

      <GlassAlert
        id="alert-ask"
        open={alert === "ask"}
        onOpenChange={() => setAlert(null)}
        onClosed={() => say("alert closed")}
        title={text("Allow notifications?", "Do you want to allow notifications from everything that you have ever subscribed to?")}
        message={text("You can change this in settings.", BENCH_TEXT.repeat(8))}
      >
        <GlassAlert.Cancel onClick={() => say("cancel")}>{text("Not now", "Maybe some other day")}</GlassAlert.Cancel>
        <GlassAlert.Action prominent onClick={() => say("allow")}>
          {text("Allow", "Allow all of them at once")}
        </GlassAlert.Action>
      </GlassAlert>
      <GlassAlert
        id="alert-delete"
        open={alert === "delete"}
        onOpenChange={() => setAlert(null)}
        title="Delete this draft?"
        message="It can't be brought back."
      >
        <GlassAlert.Cancel onClick={() => say("cancel")}>Cancel</GlassAlert.Cancel>
        <GlassAlert.Action destructive onClick={() => say("deleted")}>
          Delete
        </GlassAlert.Action>
      </GlassAlert>
      <GlassAlert id="alert-three" open={alert === "three"} onOpenChange={() => setAlert(null)} title="Save your changes?">
        <GlassAlert.Cancel>Cancel</GlassAlert.Cancel>
        <GlassAlert.Action prominent>Save</GlassAlert.Action>
        <GlassAlert.Action destructive>Discard</GlassAlert.Action>
      </GlassAlert>
    </BenchPage>
  );
}
