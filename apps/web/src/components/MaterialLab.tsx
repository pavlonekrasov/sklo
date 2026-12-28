"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { DialRoot, useDialKitController } from "dialkit";
import "dialkit/styles.css";
import {
  GlassButton,
  GlassMenu,
  GlassSegmentedControl,
  GlassSlider,
  GlassSwitch,
  GlassTabBar,
  formatCssColor,
  parseCssColor,
  type GlassEnginePreference,
  type GlassMaterialProps,
  type GlassMotionPreset,
  type GlassTabItem,
  type GlassVariant,
} from "@pavlonekrasov/liquid-glass-web";
import { CopyCodeDrawer } from "./CopyCodeDrawer";
import {
  ArrowLeftIcon,
  CopyIcon,
  GripIcon,
  HeartIcon,
  HomeIcon,
  LayersIcon,
  SearchIcon,
} from "./Icons";
import {
  FIXTURE_CHECK,
  FIXTURE_CROSS,
  FIXTURE_LOUD,
  FIXTURE_QUIET,
  FIXTURE_SEARCH,
  FIXTURE_TABS,
} from "@/lib/iconSlotFixture";
import {
  DaylightFeedBackdrop,
  LiquidPlasmaBackdrop,
  OpticsGridBackdrop,
  SplitPolarityBackdrop,
  TwistedRibbonBackdrop,
  type LabBackdropId,
} from "./LabBackdrops";
import { GLASS_DIALS, usePresetDials } from "@/lib/glassDials";
import type { TunedGlass } from "@/lib/labExport";
import { useMove } from "@/lib/useMove";

const BACKDROP_OPTIONS: readonly { value: LabBackdropId; label: string }[] = [
  { value: "plasma", label: "Plasma" },
  { value: "ribbon", label: "Ribbon" },
  { value: "feed", label: "Feed" },
  { value: "grid", label: "Grid" },
  { value: "split", label: "Split" },
];

const LAB_SEGMENTS = [
  { id: "glass", label: "Glass" },
  { id: "optics", label: "Optics" },
  { id: "motion", label: "Motion" },
];

const WIDE_QUERY = "(min-width: 821px)";


function subscribeWide(onChange: () => void) {
  const mq = window.matchMedia(WIDE_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

// `?bench=feed`: ten more glass buttons over a feed ten times as long (scripts/verify-cross-browser.mjs).
const BENCH_BUTTONS = ["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const subscribeNever = () => () => {};
const readBench = () => new URLSearchParams(window.location.search).get("bench") === "feed";

export function MaterialLab() {
  const router = useRouter();
  // DialKit opens by default only where there is room for both panels.
  const isWide = useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia(WIDE_QUERY).matches,
    () => true,
  );
  const benchFeed = useSyncExternalStore(subscribeNever, readBench, () => false);
  // Every other material prop, as `?props={"optics":{…}}` or a `lab:props` event (verify-cross-browser.mjs).
  const [extraProps, setExtraProps] = useState<GlassMaterialProps>({});
  const [engine, setEngine] = useState<GlassEnginePreference>("auto");
  useEffect(() => {
    const onProps = (e: Event) => setExtraProps((e as CustomEvent<GlassMaterialProps>).detail);
    window.addEventListener("lab:props", onProps);
    return () => window.removeEventListener("lab:props", onProps);
  }, []);
  const [activeTab, setActiveTab] = useState("home");
  const [segmentValue, setSegmentValue] = useState("glass");
  const [switchChecked, setSwitchChecked] = useState(true);
  const [sliderValue, setSliderValue] = useState(0.62);
  const [cleanView, setCleanView] = useState(false);
  // ?icons=gradient: every icon slot drawn from descriptors (scripts/verify-icon-slots.mjs)
  const [iconFixture, setIconFixture] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const { style: moved, grip, reset } = useMove();

  // DialKit turns each key into its label, so keys are written in sentence case.
  const ctrl = useDialKitController(
    "Liquid Glass Lab",
    {
      "export code": { type: "action" as const, label: "Export code" },
      Scene: {
        backdrop: {
          type: "select" as const,
          options: [...BACKDROP_OPTIONS],
          default: "plasma",
        },
        "park loupe": false,
        "pause plasma": false,
      },
      ...GLASS_DIALS,
    },
    {
      id: "liquid-glass-material-lab",
      shortcuts: { "Scene.park loupe": { key: "p" } },
      onAction: (action) => {
        if (action === "export code") setExportOpen(true);
      },
    },
  );

  const d = ctrl.values;
  const variant = d.Glass.variant as GlassVariant;
  const motionFeel = d.Motion.feel as GlassMotionPreset;
  const backdrop = d.Scene.backdrop as LabBackdropId;
  const parkedLoupe = d.Scene["park loupe"];
  const plasmaPaused = d.Scene["pause plasma"];

  // A new backdrop recenters the kit.
  const [prevBackdrop, setPrevBackdrop] = useState(backdrop);
  if (prevBackdrop !== backdrop) {
    setPrevBackdrop(backdrop);
    reset();
  }

  // URL overrides, read once on mount (shareable links and the verify scripts)
  const initializedQueryRef = useRef(false);
  const pendingUrlTintRef = useRef<string | null>(null);
  useEffect(() => {
    if (initializedQueryRef.current) return;
    initializedQueryRef.current = true;
    const params = new URLSearchParams(window.location.search);
    const qEngine = params.get("engine");
    const qBackdrop = params.get("backdrop");
    const qVariant = params.get("variant");
    const qPaused = params.get("paused");
    const qParked = params.get("parked");
    const qTint = params.get("tint");
    const qMotion = params.get("motion");
    const qProps = params.get("props");

    if (qEngine === "auto" || qEngine === "webgl2" || qEngine === "frost") {
      setEngine(qEngine);
    }
    if (
      qBackdrop === "plasma" ||
      qBackdrop === "ribbon" ||
      qBackdrop === "feed" ||
      qBackdrop === "grid" ||
      qBackdrop === "split"
    ) {
      ctrl.setValue("Scene.backdrop", qBackdrop);
    }
    const validVariant =
      qVariant === "regular" || qVariant === "clear" || qVariant === "tinted" ? qVariant : null;
    if (validVariant) {
      ctrl.setValue("Glass.variant", validVariant);
    }
    if (qPaused === "1" || qPaused === "true") ctrl.setValue("Scene.pause plasma", true);
    if (qParked === "1" || qParked === "true") ctrl.setValue("Scene.park loupe", true);
    if (params.get("icons") === "gradient") setIconFixture(true);
    if (qProps) {
      try {
        setExtraProps(JSON.parse(qProps) as GlassMaterialProps);
      } catch {
        console.warn("?props= is not valid JSON");
      }
    }
    const tint = qTint ? parseCssColor(qTint) : null;
    if (tint) {
      const hex = formatCssColor(tint, "hex");
      ctrl.setValue("Glass.tint", hex);
      // The variant-reset effect below applies the URL variant's own tint; the URL's wins.
      if (validVariant && validVariant !== "regular") pendingUrlTintRef.current = hex;
    }
    if (qMotion === "snappy" || qMotion === "smooth" || qMotion === "bouncy") {
      ctrl.setValue("Motion.feel", qMotion);
    }
  }, [ctrl]);

  usePresetDials(ctrl.setValue, variant, motionFeel, pendingUrlTintRef);

  // H hides every control (ignored while Export modal is open). P is a DialKit shortcut.
  const exportOpenRef = useRef(exportOpen);
  useEffect(() => {
    exportOpenRef.current = exportOpen;
  });
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (exportOpenRef.current || e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (
        t instanceof HTMLInputElement ||
        t instanceof HTMLTextAreaElement ||
        t instanceof HTMLSelectElement ||
        (t instanceof HTMLElement && t.isContentEditable)
      ) {
        return;
      }
      const k = e.key.toLowerCase();
      if (k === "h") setCleanView((v) => !v);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const tabs = useMemo<readonly GlassTabItem[]>(
    () =>
      iconFixture
        ? FIXTURE_TABS
        : [
            { id: "home", label: "Home", icon: (a) => <HomeIcon filled={a} /> },
            { id: "search", label: "Search", icon: () => <SearchIcon /> },
            { id: "saved", label: "Saved", icon: (a) => <HeartIcon filled={a} /> },
            { id: "library", label: "Library", icon: (a) => <LayersIcon filled={a} /> },
          ],
    [iconFixture],
  );

  const { frost, refraction, dispersion, bezel, tint } = d.Glass;
  const bodyOpacity = d.Glass["tint amount"];
  const elasticity = d.Motion.elasticity;

  const material = useMemo<GlassMaterialProps>(
    () => ({
      engine,
      variant,
      refraction,
      dispersion,
      frost,
      ...extraProps,
      motion: { preset: motionFeel, elasticity, ...extraProps.motion },
      optics: { bezel, tintColor: tint, bodyOpacity, ...extraProps.optics },
    }),
    [engine, variant, refraction, dispersion, frost, extraProps, motionFeel, elasticity, bezel, tint, bodyOpacity],
  );

  const exportConfig: TunedGlass = {
    variant,
    tintColor: tint,
    bodyOpacity,
    frost,
    refraction,
    dispersion,
    bezel,
    motionPreset: motionFeel,
    elasticity,
  };

  const centeredKit = backdrop === "plasma" || backdrop === "ribbon";

  const activeTabLabel = tabs.find((t) => t.id === activeTab)?.label ?? "Home";

  return (
    <>
      <div className={`lab-scene lab-scene--${backdrop}`}>
        {backdrop === "plasma" && <LiquidPlasmaBackdrop paused={plasmaPaused} />}
        {backdrop === "ribbon" && <TwistedRibbonBackdrop />}
        {backdrop === "feed" && (
          <DaylightFeedBackdrop activeLabel={activeTabLabel} repeat={benchFeed ? 10 : 1} />
        )}
        {backdrop === "grid" && <OpticsGridBackdrop />}
        {backdrop === "split" && <SplitPolarityBackdrop />}
      </div>

      <div
        className={`lab-dock${centeredKit ? " lab-dock--centered" : ""}`}
        style={centeredKit ? moved : undefined}
      >
        {centeredKit && !cleanView && (
          <button
            type="button"
            className="lab-dock__grip"
            aria-label="Move the glass. Drag, or use the arrow keys."
            title="Drag to move, double-click to center"
            {...grip}
          >
            <GripIcon size={14} />
          </button>
        )}

        {benchFeed && (
          <div className="lab-dock__row lab-dock__row--bench">
            {BENCH_BUTTONS.map((label) => (
              <GlassButton key={label} {...material} size="sm">
                {label}
              </GlassButton>
            ))}
          </div>
        )}

        <div className="lab-dock__row lab-dock__row--bar">
          <GlassTabBar
            {...material}
            size={iconFixture ? "compact" : "icons"}
            items={tabs}
            value={activeTab}
            onChange={(next) => {
              if (parkedLoupe) ctrl.setValue("Scene.park loupe", false);
              setActiveTab(next);
            }}
            parkedLoupe={parkedLoupe}
          />
          <GlassButton
            {...material}
            iconOnly
            leadingIcon={iconFixture ? FIXTURE_SEARCH : <CopyIcon />}
            onClick={() => setExportOpen(true)}
            aria-label="Export code"
          />
        </div>

        <div className="lab-dock__row">
          <GlassSwitch
            {...material}
            checked={switchChecked}
            onCheckedChange={setSwitchChecked}
            aria-label="Demo switch"
            onIcon={iconFixture ? FIXTURE_CHECK : undefined}
            offIcon={iconFixture ? FIXTURE_CROSS : undefined}
          />
          <GlassSlider
            {...material}
            value={sliderValue}
            onValueChange={setSliderValue}
            aria-label="Demo slider"
            minIcon={iconFixture ? FIXTURE_QUIET : undefined}
            maxIcon={iconFixture ? FIXTURE_LOUD : undefined}
            onMaxIconClick={iconFixture ? () => {} : undefined}
          />
          <GlassSegmentedControl
            {...material}
            items={LAB_SEGMENTS}
            value={segmentValue}
            onChange={setSegmentValue}
            aria-label="Lab mode"
          />
          <GlassMenu {...material}>
            <GlassMenu.Trigger>Menu</GlassMenu.Trigger>
            <GlassMenu.Content>
              <GlassMenu.Label>Material presets</GlassMenu.Label>
              <GlassMenu.Item onSelect={() => ctrl.setValue("Glass.variant", "regular")}>
                Regular Glass
              </GlassMenu.Item>
              <GlassMenu.Item onSelect={() => ctrl.setValue("Glass.variant", "clear")}>
                Clear Glass
              </GlassMenu.Item>
              <GlassMenu.Item onSelect={() => ctrl.setValue("Glass.variant", "tinted")}>
                Tinted Glass
              </GlassMenu.Item>
              <GlassMenu.Separator />
              <GlassMenu.Item onSelect={() => setExportOpen(true)}>Export Code</GlassMenu.Item>
            </GlassMenu.Content>
          </GlassMenu>
        </div>
      </div>

      <nav className="lab-bar" aria-label="Lab">
        {!cleanView && (
          <GlassButton
            size="sm"
            href="/"
            leadingIcon={<ArrowLeftIcon />}
            onPointerEnter={() => router.prefetch("/")}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey) return;
              event.preventDefault();
              router.push("/");
            }}
          >
            Liquid Glass
          </GlassButton>
        )}
        <GlassButton size="sm" onClick={() => setCleanView(!cleanView)} aria-keyshortcuts="H">
          {cleanView ? "Show" : "Hide"} controls <span className="lab-bar__key">H</span>
        </GlassButton>
      </nav>

      {!cleanView && (
        <p className="lab-credit">
          Controls by{" "}
          <a href="https://dialkit.dev" target="_blank" rel="noreferrer">
            DialKit
          </a>{" "}
          from{" "}
          <a href="https://github.com/joshpuckett/dialkit" target="_blank" rel="noreferrer">
            Josh Puckett
          </a>
        </p>
      )}

      {!cleanView && (
        <DialRoot
          key={isWide ? "wide" : "narrow"}
          position="top-right"
          defaultOpen={isWide}
          versions="menu"
          theme="dark"
          productionEnabled
        />
      )}

      <CopyCodeDrawer
        open={exportOpen}
        config={exportConfig}
        onClose={() => setExportOpen(false)}
      />
    </>
  );
}
