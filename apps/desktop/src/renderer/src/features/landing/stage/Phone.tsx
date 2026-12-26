/*
 * An iPhone drawn from the real geometry: a 402 × 874 pt screen with a status
 * bar, a Dynamic Island and a home indicator, laid out at true points and
 * scaled as a whole.
 *
 * Adapted from Stageshow (MIT, Copyright (c) 2026 Benji Taylor; see LICENSE in
 * this folder). Reduced to the one frame the site uses.
 */
import type { CSSProperties, ReactNode } from "react";

const SCREEN = { w: 402, h: 874 };
const EDGE = 13;

export function Phone({ width, children }: { width: number; children: ReactNode }) {
  const scale = width / (SCREEN.w + EDGE * 2);
  return <div className="stage-phone" style={{ width, height: (SCREEN.h + EDGE * 2) * scale, "--pt": `${scale}px` } as CSSProperties}>
    <div className="stage-phone-screen" style={{ transform: `scale(${scale})` }}>
      <div className="stage-phone-status"><span>9:41</span><span>
        <svg viewBox="0 0 20.33 13.67" width="20" height="13.5">{[6.33, 8.67, 11, 13.67].map((h, i) => <rect key={h} x={i * 5.667} y={13.67 - h} width={3.333} height={h} rx={1.667} />)}</svg>
        <svg viewBox="0 0 19.33 14.33" width="19" height="14"><path fillRule="evenodd" d="M.42 5.54c.48.5 1.24.42 1.86-.13 2.03-1.83 4.56-2.78 7.39-2.78s5.38.98 7.39 2.78c.6.56 1.36.62 1.86.13.5-.51.57-1.29.06-1.83C16.83 1.52 13.33 0 9.67 0S2.49 1.53.36 3.72c-.52.53-.46 1.31.06 1.82zm3.53 3.6c.56.54 1.27.48 1.9-.03 1.03-.82 2.4-1.38 3.82-1.36 1.4 0 2.77.54 3.82 1.37.63.52 1.37.55 1.91 0 .53-.54.62-1.33.06-1.84a8.6 8.6 0 0 0-11.55-.05c-.49.46-.59 1.25.04 1.91zm4.78 4.75c.61.59 1.26.59 1.87 0l1.16-1.11c.61-.6.74-1.36.04-1.88a3.6 3.6 0 0 0-4.26.01c-.7.5-.56 1.28.05 1.87z" /></svg>
        <svg viewBox="0 0 29.33 13.67" width="29" height="13.5"><rect width="26.33" height="13.67" rx="4.2" /><path d="M27.33 4.33v5c.6-.14 2-1.25 2-2.5s-1.4-2.36-2-2.5z" /></svg>
      </span></div>
      <div className="stage-phone-island" />
      {children}
      <div className="stage-phone-home" />
    </div>
  </div>;
}
