import type { ReactNode } from "react";

/** One drawing for each skill in apps/desktop/skills, on a 24-unit grid. */
export const CAPSULE_MARKS: Record<string, ReactNode> = {
  // A ball and the lines it leaves behind.
  "add-motion": <><circle cx="16" cy="12" r="5" /><path d="M4 7.5h6M2.5 12H8M4 16.5h6" /></>,
  // An answer that says no.
  "challenge-work": <><path d="M6 4h12a2.5 2.5 0 0 1 2.5 2.5v7A2.5 2.5 0 0 1 18 16h-6l-4.5 4v-4H6a2.5 2.5 0 0 1-2.5-2.5v-7A2.5 2.5 0 0 1 6 4Z" /><path d="m9.8 7.8 4.4 4.4M14.2 7.8l-4.4 4.4" /></>,
  // What one drop reaches.
  "check-impact": <><circle cx="12" cy="12" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="9" /></>,
  "clear-words": <><path d="M4 5.5h16M4 11h9M4 16.5h5" /><path d="m12.5 19.5.7-3.1 5.6-5.6 2.4 2.4-5.6 5.6Z" /></>,
  "explain-code": <><path d="m7.5 6.5-5 5.5 5 5.5M16.5 6.5l5 5.5-5 5.5M12 11.5V17" /><circle cx="12" cy="7.8" r=".7" fill="currentColor" /></>,
  "find-the-cause": <><circle cx="10.5" cy="10.5" r="7" /><path d="m15.7 15.7 5.3 5.3" /><circle cx="10.5" cy="10.5" r="1.6" fill="currentColor" /></>,
  // Steps, in order.
  "plan-change": <><circle cx="5.5" cy="5" r="2" /><circle cx="5.5" cy="12" r="2" /><circle cx="5.5" cy="19" r="2" /><path d="M5.5 7v3M5.5 14v3M11 5h9.5M11 12h9.5M11 19h6" /></>,
  "product-scene": <><path d="M10 18.5H5.5A2.5 2.5 0 0 1 3 16V6.5A2.5 2.5 0 0 1 5.5 4h13A2.5 2.5 0 0 1 21 6.5v4M3 8.5h18" /><path d="m13 12.5 8 3-3.6 1.6-1.5 3.6Z" /></>,
  "prove-it-works": <><path d="M20.7 11.2a8.8 8.8 0 1 1-4.8-7" /><path d="m8.3 11.3 3.2 3.2L21 5" /></>,
  // A shape held by its corners.
  "refine-interface": <><path d="M7.5 5h9M19 7.5v9M16.5 19h-9M5 16.5v-9" /><path d="M2.8 2.8h4.4v4.4H2.8zM16.8 2.8h4.4v4.4h-4.4zM16.8 16.8h4.4v4.4h-4.4zM2.8 16.8h4.4v4.4H2.8z" /></>,
  // A tile with a crack through it.
  "stress-test": <><rect x="3.5" y="3.5" width="17" height="17" rx="3" /><path d="M13.5 3.5 10 9l4.5 3L11 16l1.5 4.5" /></>,
  "tidy-change": <><circle cx="6" cy="6.5" r="2.8" /><circle cx="6" cy="17.5" r="2.8" /><path d="M8.3 8.2 20.5 18M8.3 15.8 20.5 6" /></>,
};

/** A skill that came with Capsule, or without a name all of them together, on the app icon's tile. */
export function CapsuleSkillMark({ name }: { name?: string }) {
  const drawing = name ? CAPSULE_MARKS[name] : undefined;
  return <span className="skill-glyph capsule-mark" aria-hidden="true">
    {drawing
      ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{drawing}</svg>
      : <img src="./icon.png" alt="" />}
  </span>;
}
