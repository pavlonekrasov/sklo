"use client";

import { useState } from "react";
import { MoonIcon } from "@phosphor-icons/react/dist/ssr/Moon";
import { SunIcon } from "@phosphor-icons/react/dist/ssr/Sun";
import { HouseIcon } from "@phosphor-icons/react/dist/ssr/House";
import { MusicNotesIcon } from "@phosphor-icons/react/dist/ssr/MusicNotes";
import { PlayIcon } from "@phosphor-icons/react/dist/ssr/Play";
import { RadioIcon } from "@phosphor-icons/react/dist/ssr/Radio";
import { TrashIcon } from "@phosphor-icons/react/dist/ssr/Trash";
import { UserIcon } from "@phosphor-icons/react/dist/ssr/User";
import {
  GlassAlert,
  GlassButton,
  GlassContextMenu,
  GlassPageControl,
  GlassSelect,
  GlassSheet,
  GlassSlider,
  GlassStepper,
  GlassTabBar,
  GlassToolbar,
} from "@pavlonekrasov/liquid-glass-web";
import { BenchPage, useBench } from "./BenchPage";
import "./ChoiceBench.css";

const CITIES =
  "Amsterdam,Athens,Berlin,Bern,Bratislava,Brussels,Bucharest,Budapest,Chișinău,Copenhagen,Dublin,Helsinki,Kyiv,Lisbon,Ljubljana,London,Luxembourg,Madrid,Oslo,Paris,Podgorica,Prague,Reykjavík,Riga,Rome,San Marino,Sarajevo,Skopje,Sofia,Stockholm,Tallinn,Tirana,Vaduz,Valletta,Vienna,Vilnius,Warsaw,Zagreb".split(",");

/** Selects, a context menu, steppers and page controls: what `scripts/verify-choices.mjs` tries out. */
export function ChoiceBench() {
  const { query, say, text, log } = useBench();
  const [order, setOrder] = useState("newest");
  const [amount, setAmount] = useState(3);
  const [page, setPage] = useState(1);
  const [isOpen, setOpen] = useState(false);
  const [asks, setAsks] = useState(false);
  const [tab, setTab] = useState("songs");
  const [level, setLevel] = useState(4);

  const card = (
    <GlassContextMenu onOpenChange={(open) => say(`card ${open}`)} onClosed={() => say("card closed")}>
      <GlassContextMenu.Trigger id="card" className="choices__card">
        <a href="#card" id="link">
          {text("Letter to the city", "Letter to the city about everything that has to be done before the summer")}
        </a>
        <input className="bench__field" aria-label="Name" defaultValue="Draft" id="field" />
      </GlassContextMenu.Trigger>
      <GlassContextMenu.Content id="card-menu" aria-label="Letter">
        <GlassContextMenu.Item onSelect={() => say("open")}>{text("Open", "Open it in a window of its own")}</GlassContextMenu.Item>
        <GlassContextMenu.Item onSelect={() => say("copy")}>Duplicate</GlassContextMenu.Item>
        <GlassContextMenu.Separator />
        <GlassContextMenu.Item destructive icon={<TrashIcon weight="bold" />} onSelect={() => setAsks(true)}>
          Delete
        </GlassContextMenu.Item>
      </GlassContextMenu.Content>
    </GlassContextMenu>
  );
  // Nothing else on the page has drawn a panel yet.
  if (query.has("alone")) {
    return (
      <BenchPage query={query} log={log}>
        {card}
      </BenchPage>
    );
  }

  return (
    <BenchPage query={query} log={log}>
      <div className="bench__top choices__top">
        <GlassToolbar aria-label="View">
          <GlassToolbar.Group>
            <GlassSelect
              id="look"
              aria-label="Look"
              size="sm"
              defaultValue="light"
              onChange={(value) => say(`look ${value}`)}
              items={[
                { id: "light", label: "Light", icon: <SunIcon weight="bold" /> },
                { id: "dark", label: "Dark", icon: <MoonIcon weight="bold" /> },
              ]}
            />
            <GlassButton onClick={() => setOpen(true)} id="sheet">
              Sheet
            </GlassButton>
          </GlassToolbar.Group>
          <GlassStepper id="zoom" aria-label="Zoom" defaultValue={1} min={0.5} max={2} step={0.1} />
        </GlassToolbar>
      </div>

      <form
        className="bench__middle"
        id="form"
        onSubmit={(event) => {
          event.preventDefault();
          say(`sent ${new URLSearchParams(new FormData(event.currentTarget) as never)}`);
        }}
      >
        <label htmlFor="order">{text("Sort by", "Sort all of the notes in this folder by")}</label>
        <GlassSelect
          id="order"
          name="order"
          value={order}
          onChange={(value) => {
            say(`order ${value}`);
            setOrder(value);
          }}
          onOpenChange={(open) => say(`order ${open}`)}
          onClosed={() => say("order closed")}
          items={[
            { id: "newest", label: text("Newest", "Newest first, with those that were changed today at the top") },
            { id: "oldest", label: "Oldest" },
            { id: "name", label: "Name" },
            { id: "size", label: "Size", disabled: true },
          ]}
        />
        <GlassSelect id="city" aria-label="City" name="city" placeholder="Choose a city" items={CITIES.map((label) => ({ id: label, label }))} onChange={(city) => say(`city ${city}`)} />
        <GlassStepper
          id="amount"
          aria-label="Copies"
          name="copies"
          value={amount}
          onValueChange={(next) => {
            say(`amount ${next}`);
            setAmount(next);
          }}
          min={0}
          max={99}
        />
        <output id="number">{amount}</output>
        <GlassSlider value={level} onValueChange={setLevel} min={0} max={8} step={1} ticks aria-label="Level" style={{ width: 220 }} />
        <GlassStepper id="own" aria-label="Rows" name="rows" defaultValue={2} />
        <button type="reset" id="reset" hidden>
          Reset
        </button>
        <button type="submit" id="send" hidden>
          Send
        </button>
      </form>

      {card}

      <div className="choices__bar" hidden={!query.has("bar")}>
        <GlassTabBar
          minimizeOnScroll
          value={tab}
          onChange={(next) => {
            say(`tab ${next}`);
            setTab(next);
          }}
          items={[
            { id: "home", label: "Home", icon: (on) => <HouseIcon weight={on ? "fill" : "bold"} /> },
            { id: "radio", label: "Radio", icon: (on) => <RadioIcon weight={on ? "fill" : "bold"} /> },
            { id: "songs", label: text("Songs", "All songs"), icon: (on) => <MusicNotesIcon weight={on ? "fill" : "bold"} /> },
            { id: "you", label: "You", icon: (on) => <UserIcon weight={on ? "fill" : "bold"} /> },
          ]}
          accessory={
            query.get("bar") === "alone" ? undefined : (
              <>
                <span className="choices__song">{text("Clair de lune", "Clair de lune, the third of four pieces for the piano")}</span>
                <GlassButton iconOnly aria-label="Play" leadingIcon={<PlayIcon weight="fill" />} onClick={() => say("play")} />
              </>
            )
          }
        />
      </div>

      <div className="choices__pages" hidden={query.has("bar")}>
        <GlassPageControl
          id="pages"
          count={5}
          page={page}
          onPageChange={(next, { scrubbing }) => {
            say(`page ${next}${scrubbing ? " scrub" : ""}`);
            setPage(next);
          }}
        />
        <GlassPageControl id="many" count={30} defaultPage={12} background="prominent" aria-label="Photos" onPageChange={(next) => say(`many ${next}`)} />
      </div>

      <GlassAlert open={asks} onOpenChange={setAsks} title="Delete this letter?">
        <GlassAlert.Cancel>Cancel</GlassAlert.Cancel>
        <GlassAlert.Action destructive>Delete</GlassAlert.Action>
      </GlassAlert>

      <GlassSheet open={isOpen} onOpenChange={setOpen} title="Print" detents={["content"]}>
        <div className="bench__row">
          <span>Copies</span>
          <GlassStepper id="on-sheet" aria-label="Copies on the sheet" defaultValue={1} min={1} />
        </div>
        <div className="bench__row">
          <span>Paper</span>
          <GlassSelect
            id="paper"
            aria-label="Paper"
            defaultValue="a4"
            items={[
              { id: "a4", label: "A4" },
              { id: "letter", label: "Letter" },
            ]}
          />
        </div>
        <GlassPageControl id="sheet-pages" count={4} aria-label="Preview" background="prominent" />
      </GlassSheet>
    </BenchPage>
  );
}
