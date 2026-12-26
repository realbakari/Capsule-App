/*
 * A drawn scene of the app: its poster in the page from the start, and a script
 * that plays when it comes into view.
 *
 * Adapted from Stageshow (MIT, Copyright (c) 2026 Benji Taylor; see LICENSE in
 * this folder).
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from "react";
import { PauseIcon, PlayIcon, RotateClockwiseIcon } from "../../shell/icons";
import type { Phase, Player, Script } from "./act";
import type { Layout } from "./layout";
import "./stage.css";

const SERVER = typeof window === "undefined";
const COMPACT = "(max-width: 719px)";
const STILL = "(prefers-reduced-motion: reduce)";
/** The phone design's width, the column a 390 px screen leaves. */
const PHONE = 358;

function useMedia(query: string): boolean {
  const subscribe = useCallback((notify: () => void) => {
    const media = window.matchMedia(query);
    media.addEventListener("change", notify);
    return () => media.removeEventListener("change", notify);
  }, [query]);
  return useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => false);
}

const CONTROL: Record<Phase, { label: string; icon: typeof PauseIcon }> = {
  idle: { label: "Play", icon: PlayIcon },
  playing: { label: "Pause", icon: PauseIcon },
  held: { label: "Play", icon: PlayIcon },
  done: { label: "Replay", icon: RotateClockwiseIcon },
  still: { label: "Play", icon: PlayIcon },
};

export interface StageProps<S extends object> {
  /** Names the scene in its control and in tests. */
  name: string;
  /** What the scene shows, start to finish, for someone who cannot see it. */
  label: string;
  width: number;
  height: number;
  compactHeight: number;
  initial: S;
  /** The settled last frame. It is what the prerendered page and reduced motion show. */
  poster: S;
  /** Whether the pointer is a finger, in either design. */
  touch?: boolean;
  /** Must be stable: a function declared outside the component. */
  load: () => Promise<Script<S>>;
  children: (state: S, layout: Layout) => ReactNode;
}

export function Stage<S extends object>({ name, label, width, height, compactHeight, initial, poster, touch = false, load, children }: StageProps<S>) {
  const compact = useMedia(COMPACT);
  const still = useMedia(STILL);
  const [state, setState] = useState<S>(() => (SERVER || still ? poster : initial));
  const [phase, setPhase] = useState<Phase>("idle");
  const view = useRef<HTMLDivElement>(null);
  const player = useRef<Player>(undefined);
  const layout: Layout = compact ? "compact" : "wide";

  useEffect(() => {
    const box = view.current;
    const root = box?.querySelector<HTMLElement>(".stage-canvas");
    if (!box || !root) return;
    if (still) { setState(poster); setPhase("still"); return; }
    setState(initial);
    setPhase("idle");
    let gone = false;
    let seen = false;
    const scroller = box.closest(".site");
    const near = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      near.disconnect();
      Promise.all([import("./act"), load()]).then(([{ createPlayer }, script]) => {
        if (gone) return;
        player.current = createPlayer({ root, layout, touch, script, initial, ending: poster, change: setState, onPhase: setPhase });
        if (seen) player.current.start();
      }, () => {
        // The script did not arrive: show how it ends rather than how it begins.
        if (!gone) { setState(poster); setPhase("still"); }
      });
    }, { root: scroller, rootMargin: "600px 0px" });
    const inView = new IntersectionObserver(([entry]) => {
      if (!entry) return;
      seen = entry.intersectionRatio >= 0.4;
      if (seen) player.current?.start();
      else if (!entry.isIntersecting) player.current?.stop();
    }, { root: scroller, threshold: [0, 0.4] });
    near.observe(box);
    inView.observe(box);
    return () => {
      gone = true;
      near.disconnect();
      inView.disconnect();
      player.current?.dispose();
      player.current = undefined;
    };
  }, [still, layout, touch, initial, poster, load]);

  const control = CONTROL[phase];
  const Icon = control.icon;
  const layouts: Layout[] = SERVER ? ["wide", "compact"] : [layout];
  return <div className="stage" data-scene={name} data-phase={phase}>
    <div ref={view} role="img" aria-label={label}>
      {layouts.map((item) => <div key={item} className="stage-view" data-layout={item} aria-hidden="true"
        style={{ "--stage-w": `${item === "wide" ? width : PHONE}px`, "--stage-h": `${item === "wide" ? height : compactHeight}px`, "--stage-ratio": item === "wide" ? `${width} / ${height}` : `${PHONE} / ${compactHeight}` } as CSSProperties}>
        <div className="stage-fit">
          <div className="stage-canvas" data-layout={item} inert>
            {children(state, item)}
            <span className="stage-cursor" data-touch={touch || undefined}>{touch ? <i /> : <svg width="19" height="25" viewBox="0 0 19 25"><path d="M2 2v17.2l4.2-4 2.7 6.4 3-1.3-2.6-6.2h5.9z" /></svg>}</span>
          </div>
        </div>
      </div>)}
    </div>
    <div className="stage-bar">
      <button type="button" className="stage-control" aria-label={`${control.label} animation: ${name}`} onClick={() => player.current?.toggle()}><Icon size={13} />{control.label}</button>
    </div>
  </div>;
}
