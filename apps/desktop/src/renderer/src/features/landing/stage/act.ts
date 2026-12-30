/*
 * The player behind an animated scene: a script, a clock that can be held, and
 * a drawn cursor. Loaded only when a scene comes near the view.
 *
 * Adapted from Stageshow (MIT, Copyright (c) 2026 Benji Taylor; see LICENSE in
 * this folder). Reduced to what the site uses, and given a pause that freezes
 * the scene where it is.
 */
import type { Layout } from "./layout";

/** Where on a target the cursor lands, as fractions of its box. */
export type Aim = string | { at: string; x?: number; y?: number };

export interface Act<S> {
  layout: Layout;
  /** Name the beat that starts here, for tests and for filming. */
  beat(name: string): void;
  /** Change the scene, and resolve once it has painted. */
  set(patch: Partial<S>): Promise<void>;
  wait(ms: number): Promise<void>;
  /** Write into a text field one character at a time. */
  type(key: keyof S, text: string, interval: number): Promise<void>;
  /** Put the cursor somewhere without travelling. */
  place(to: Aim): void;
  move(to: Aim): Promise<void>;
  /** Travel to a target and press it. On a touch scene, a finger lands there instead. */
  click(to: Aim): Promise<void>;
  /** Take the cursor out of the picture. */
  rest(): void;
}

export type Script<S> = (act: Act<S>) => Promise<void>;
export type Phase = "idle" | "playing" | "held" | "done" | "still";

export interface Player {
  start(): void;
  /** Stop and go back to the opening frame. Only for a scene nobody can see. */
  stop(): void;
  toggle(): void;
  dispose(): void;
}

class Stopped extends Error {}

/** Time that stands still while held. Everything a script waits for is measured against it. */
function createClock() {
  let heldAt: number | undefined;
  let lost = 0;
  const waiting = new Set<() => void>();
  const now = () => (heldAt ?? performance.now()) - lost;
  return {
    now,
    hold() { heldAt ??= performance.now(); },
    resume() {
      if (heldAt === undefined) return;
      lost += performance.now() - heldAt;
      heldAt = undefined;
      for (const wake of [...waiting]) wake();
      waiting.clear();
    },
    async until(time: number, signal: AbortSignal) {
      while (now() < time) {
        await new Promise<void>((resolve) => {
          const done = () => { window.clearTimeout(timer); waiting.delete(done); signal.removeEventListener("abort", done); resolve(); };
          const timer = heldAt === undefined ? window.setTimeout(done, time - now()) : undefined;
          if (timer === undefined) waiting.add(done);
          signal.addEventListener("abort", done, { once: true });
        });
        if (signal.aborted) throw new Stopped();
      }
      if (signal.aborted) throw new Stopped();
    },
  };
}

const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const frame = () => new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); });

export function createPlayer<S extends object>({ root, layout, touch, loop = false, script, initial, ending, change, onPhase }: {
  root: HTMLElement;
  layout: Layout;
  touch: boolean;
  loop?: boolean;
  script: Script<S>;
  initial: S;
  ending: S;
  change: (next: (state: S) => S) => void;
  onPhase: (phase: Phase) => void;
}): Player {
  const clock = createClock();
  const cursor = root.querySelector<HTMLElement>(".stage-cursor");
  const at = { x: 0, y: 0 };
  let run: AbortController | undefined;
  let phase: Phase = "idle";
  /** Held by the person, until they press Play; a hidden tab holds it separately. */
  let paused = false;
  /** Between a start and the scene being back at its opening frame. */
  let rewinding = false;

  const enter = (next: Phase) => { phase = next; onPhase(next); };
  const put = (x: number, y: number) => {
    at.x = x; at.y = y;
    if (cursor) cursor.style.transform = `translate(${x}px, ${y}px)`;
  };
  const freeze = () => {
    clock.hold();
    for (const animation of root.getAnimations({ subtree: true })) if (animation.playState === "running") animation.pause();
  };
  const thaw = () => {
    if (paused || document.hidden) return;
    for (const animation of root.getAnimations({ subtree: true })) if (animation.playState === "paused") animation.play();
    clock.resume();
  };
  const clear = () => {
    cursor?.removeAttribute("data-on");
    cursor?.removeAttribute("data-pressed");
    root.querySelectorAll("[data-hover], [data-pressed]").forEach((node) => { node.removeAttribute("data-hover"); node.removeAttribute("data-pressed"); });
  };

  function open(signal: AbortSignal): Act<S> {
    const check = () => { if (signal.aborted) throw new Stopped(); };
    const find = (to: Aim) => root.querySelector<HTMLElement>(`[data-target="${typeof to === "string" ? to : to.at}"]`);
    const point = (to: Aim) => {
      const node = find(to);
      if (!node) return { ...at };
      const { x = 0.5, y = 0.6 } = typeof to === "string" ? {} : to;
      const stage = root.getBoundingClientRect();
      const box = node.getBoundingClientRect();
      const scale = stage.width / root.offsetWidth || 1;
      return { x: (box.left - stage.left + box.width * x) / scale, y: (box.top - stage.top + box.height * y) / scale };
    };
    const hover = (node?: HTMLElement | null) => {
      root.querySelectorAll("[data-hover]").forEach((item) => item !== node && item.removeAttribute("data-hover"));
      node?.setAttribute("data-hover", "");
    };
    const act: Act<S> = {
      layout,
      beat(name) { check(); root.dataset.beat = name; },
      async set(patch) {
        check();
        change((state) => ({ ...state, ...patch }));
        await frame();
        await frame();
        check();
      },
      async wait(ms) { await clock.until(clock.now() + ms, signal); },
      async type(key, text, interval) {
        const start = clock.now();
        for (let i = 1; i <= text.length; i += 1) {
          check();
          change((state) => ({ ...state, [key]: text.slice(0, i) }));
          // A little unevenness, and a longer gap after a word, the way hands type.
          await clock.until(start + i * interval + (text[i - 1] === " " ? interval * 0.6 : 0), signal);
        }
      },
      place(to) {
        const next = point(to);
        put(next.x, next.y);
        if (!touch) cursor?.setAttribute("data-on", "");
      },
      async move(to) {
        const from = { ...at };
        const end = point(to);
        const distance = Math.hypot(end.x - from.x, end.y - from.y);
        cursor?.setAttribute("data-on", "");
        hover();
        const length = Math.min(720, Math.max(320, 280 + distance * 0.75));
        const start = clock.now();
        // A hand travels in a shallow arc.
        const bow = Math.min(distance * 0.07, 22);
        for (;;) {
          check();
          const t = Math.min(1, (clock.now() - start) / length);
          const along = ease(t);
          const lift = Math.sin(Math.PI * along) * bow;
          put(from.x + (end.x - from.x) * along - ((end.y - from.y) / (distance || 1)) * lift, from.y + (end.y - from.y) * along + ((end.x - from.x) / (distance || 1)) * lift);
          if (t === 1) break;
          await frame();
        }
        hover(find(to));
      },
      async click(to) {
        const node = find(to);
        if (touch) {
          const end = point(to);
          put(end.x, end.y);
          cursor?.setAttribute("data-on", "");
          await act.wait(180);
        } else {
          await act.move(to);
          await act.wait(140);
        }
        cursor?.setAttribute("data-pressed", "");
        node?.setAttribute("data-pressed", "");
        await act.wait(110);
        cursor?.removeAttribute("data-pressed");
        node?.removeAttribute("data-pressed");
        if (touch) cursor?.removeAttribute("data-on");
      },
      rest() { cursor?.removeAttribute("data-on"); hover(); },
    };
    return act;
  }

  /** Back to the opening frame, without anything seen travelling there. */
  async function reset() {
    root.dataset.snap = "";
    delete root.dataset.beat;
    clear();
    change(() => initial);
    await frame();
    await frame();
    delete root.dataset.snap;
  }

  async function play() {
    const mine = new AbortController();
    run = mine;
    try {
      enter("playing");
      const act = open(mine.signal);
      do await script(act); while (loop);
      if (mine.signal.aborted) return;
      clear();
      change(() => ending);
      run = undefined;
      root.dataset.beat = "end";
      enter("done");
    } catch (error) {
      if (!(error instanceof Stopped)) throw error;
    }
  }

  /** From whatever is showing, the poster included, back to the opening frame and on from there. */
  function rewind() {
    enter("playing");
    root.dataset.leaving = "";
    rewinding = true;
    window.setTimeout(() => { void reset().then(() => { rewinding = false; delete root.dataset.leaving; if (phase === "playing" && !run) void play(); }); }, 220);
  }

  const onVisibility = () => { if (document.hidden) freeze(); else thaw(); };
  document.addEventListener("visibilitychange", onVisibility);
  if (document.hidden) freeze();

  return {
    start() { if (phase === "idle") rewind(); },
    stop() {
      // A person's pause outlasts scrolling away; the scene waits where they left it.
      if (paused || phase === "idle") return;
      run?.abort();
      run = undefined;
      enter("idle");
      void reset();
    },
    toggle() {
      if (phase === "playing") { paused = true; freeze(); enter("held"); }
      else if (phase === "held") {
        paused = false;
        thaw();
        // Paused while going back to the start, so there is no run to resume.
        if (run || rewinding) enter("playing"); else void play();
      }
      else rewind();
    },
    dispose() {
      run?.abort();
      run = undefined;
      document.removeEventListener("visibilitychange", onVisibility);
      clear();
    },
  };
}
