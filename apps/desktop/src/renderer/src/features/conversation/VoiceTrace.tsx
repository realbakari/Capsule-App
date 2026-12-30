import { useEffect, useRef, type RefObject } from "react";
import { followVoice } from "../../lib/dictation";

/** How often the trace takes a reading, how far apart they sit, and how wide each is drawn. */
const READING_MS = 90;
const STEP = 5;
const MARK = 2.5;
/** How long a mark takes to grow to its height, and to settle once the words are being finished. */
const GROW_MS = 200;

/**
 * What the microphone hears, newest at the right: a dot for silence and a taller mark
 * for a louder moment. It reads `level` as it draws, so a reading never renders the composer.
 */
export function VoiceTrace({ level, phase }: { level: RefObject<number>; phase: "starting" | "listening" | "finishing" }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  /** Oldest first, with when each arrived. Kept across phases, so finishing settles what was said. */
  const marks = useRef<Array<{ height: number; at: number }>>([]);

  useEffect(() => {
    const element = canvas.current;
    const pen = element?.getContext("2d");
    if (!element || !pen) return;
    const style = getComputedStyle(element);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const began = performance.now();
    let read = began;
    let peak = 0;
    let frame = 0;

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const { clientWidth: width, clientHeight: height } = element;
      const scale = window.devicePixelRatio;
      if (element.width !== Math.round(width * scale) || element.height !== Math.round(height * scale)) {
        element.width = Math.round(width * scale);
        element.height = Math.round(height * scale);
      }
      pen.setTransform(scale, 0, 0, scale, 0, 0);
      pen.clearRect(0, 0, width, height);
      pen.fillStyle = style.color;
      const count = Math.ceil(width / STEP) + 1;

      const listening = phase === "listening";
      if (listening) {
        // After a pause in drawing, such as a hidden window, it goes on from now.
        if (now - read > READING_MS * count) read = now;
        for (; now - read >= READING_MS; read += READING_MS) {
          const heard = followVoice(peak, level.current);
          peak = heard.peak;
          marks.current.push({ height: heard.height, at: read });
        }
        marks.current.splice(0, marks.current.length - count);
      }
      const slide = listening && !still.matches ? ((now - read) / READING_MS) * STEP : 0;
      const settled = phase === "finishing" ? Math.min(1, (now - began) / GROW_MS) : 0;
      const loud = marks.current.at(-1)?.height ?? 0;

      for (let index = 0; index < count; index++) {
        const mark = marks.current[marks.current.length - 1 - index];
        // Without motion nothing travels: the row fills from the left as the voice gets louder.
        const grown = still.matches ? 0 : mark ? mark.height * Math.min(1, (now - mark.at) / GROW_MS) * (1 - settled) : 0;
        const lit = still.matches && listening ? (count - index <= loud * count ? 1 : 0) : grown;
        // Finishing passes a light along the dots, so the wait looks alive.
        const passing = settled && !still.matches ? Math.max(0, Math.cos((now - began) / 260 - index / 7)) ** 6 : 0;
        const tall = MARK + grown * (height - MARK);
        pen.globalAlpha = 0.28 + 0.72 * Math.min(1, lit * 2.5 + passing);
        pen.beginPath();
        pen.roundRect(width - MARK - index * STEP - slide, (height - tall) / 2, MARK, tall, MARK / 2);
        pen.fill();
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [level, phase]);

  return <canvas ref={canvas} className="voice-trace" aria-hidden />;
}
