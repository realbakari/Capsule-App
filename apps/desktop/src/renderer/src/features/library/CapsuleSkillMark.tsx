import type { ReactNode } from "react";

/** One drawing for each skill in apps/desktop/skills, on a 24-unit grid. */
export const CAPSULE_MARKS: Record<string, ReactNode> = {
  // A ball and the lines it leaves behind.
  "add-motion": <><circle cx="16" cy="12" r="5" /><path d="M4 7.5h6M2.5 12H8M4 16.5h6" /></>,
  // A spark held in a part that fits the rest.
  "build-with-ai": <><rect x="5" y="5" width="14" height="14" rx="3" /><path d="M9 2.5V5M15 2.5V5M9 19v2.5M15 19v2.5M2.5 9H5M2.5 15H5M19 9h2.5M19 15h2.5" /><path d="M9.5 14.5v-5M12 14.5v-3M14.5 14.5v-5" /></>,
  // An answer that says no.
  "challenge-work": <><path d="M6 4h12a2.5 2.5 0 0 1 2.5 2.5v7A2.5 2.5 0 0 1 18 16h-6l-4.5 4v-4H6a2.5 2.5 0 0 1-2.5-2.5v-7A2.5 2.5 0 0 1 6 4Z" /><path d="m9.8 7.8 4.4 4.4M14.2 7.8l-4.4 4.4" /></>,
  // What one drop reaches.
  "check-impact": <><circle cx="12" cy="12" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="9" /></>,
  "clear-words": <><path d="M4 5.5h16M4 11h9M4 16.5h5" /><path d="m12.5 19.5.7-3.1 5.6-5.6 2.4 2.4-5.6 5.6Z" /></>,
  // A page laid out: what leads, then the rest.
  "design-interface": <><rect x="3" y="3.5" width="18" height="17" rx="2.5" /><path d="M7 8h10v4.5H7zM7 16.5h4M14 16.5h3" /></>,
  // One line that becomes three.
  "divide-work": <><path d="M3 12h14M7.5 12 12 5.500h5M7.5 12l4.500 6.500h5" /><circle cx="19.2" cy="5.5" r="1.9" /><circle cx="19.2" cy="12" r="1.9" /><circle cx="19.2" cy="18.5" r="1.9" /></>,
  "explain-code": <><path d="m7.5 6.5-5 5.5 5 5.5M16.5 6.5l5 5.5-5 5.5M12 11.5V17" /><circle cx="12" cy="7.8" r=".7" fill="currentColor" /></>,
  "find-the-cause": <><circle cx="10.5" cy="10.5" r="7" /><path d="m15.7 15.7 5.3 5.3" /><circle cx="10.5" cy="10.5" r="1.6" fill="currentColor" /></>,
  // A page with a place marked in it.
  "find-out": <><path d="M12 6.5C10 5 7 4.5 3 4.5v13c4 0 7 .5 9 2 2-1.5 5-2 9-2v-13c-4 0-7 .5-9 2ZM12 6.5v13" /><path d="M15.5 9.5h2.5M15.5 13h2.5" /></>,
  // An answer that says yes.
  "finish-pull-request": <><path d="M6 4h12a2.5 2.5 0 0 1 2.5 2.5v7A2.5 2.5 0 0 1 18 16h-6l-4.5 4v-4H6a2.5 2.5 0 0 1-2.5-2.5v-7A2.5 2.5 0 0 1 6 4Z" /><path d="m8.8 10.200 2.200 2.200 4.200-4.700" /></>,
  // A pulse that dropped and came back.
  "handle-outage": <path d="M2.5 12H7l2.2-6.5 4.6 13L16.5 12h5" />,
  // A long way, and the flag at its end.
  "keep-going": <><path d="M3 20h7.900a3.600 3.600 0 0 0 0-7.200H7.400A3.400 3.400 0 0 1 7.400 6H12" /><path d="M16.500 12V3.200l4.800 2.500-4.800 2.500" /></>,
  "keep-it-safe": <><path d="M12 3 4.5 5.8v5.4c0 4.6 3 7.9 7.5 9.8 4.5-1.9 7.5-5.2 7.5-9.8V5.8Z" /><path d="M12 10v4.5" /><circle cx="12" cy="9.3" r="1.3" /></>,
  "make-a-video": <><rect x="2.5" y="5" width="19" height="14" rx="3" /><path d="m10.200 9 5 3-5 3Z" /></>,
  "make-documents": <><path d="M6 3h8l4.5 4.5V19a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" /><path d="M13.5 3v5h5M7.5 12h7.5M7.5 16h7.5M11.3 12v4" /></>,
  // A needle far round its dial.
  "make-it-fast": <><path d="M5.2 18.5a9 9 0 1 1 13.6 0" /><path d="m12 13 4.2-4.6" /><circle cx="12" cy="13" r="1.4" fill="currentColor" /></>,
  // Steps, in order.
  "plan-change": <><circle cx="5.5" cy="5" r="2" /><circle cx="5.5" cy="12" r="2" /><circle cx="5.5" cy="19" r="2" /><path d="M5.5 7v3M5.5 14v3M11 5h9.5M11 12h9.5M11 19h6" /></>,
  "product-scene": <><path d="M10 18.5H5.5A2.5 2.5 0 0 1 3 16V6.5A2.5 2.5 0 0 1 5.5 4h13A2.5 2.5 0 0 1 21 6.5v4M3 8.5h18" /><path d="m13 12.5 8 3-3.6 1.6-1.5 3.6Z" /></>,
  "prove-it-works": <><path d="M20.7 11.2a8.8 8.8 0 1 1-4.8-7" /><path d="m8.3 11.3 3.2 3.2L21 5" /></>,
  // A shape held by its corners.
  "refine-interface": <><path d="M7.5 5h9M19 7.5v9M16.5 19h-9M5 16.5v-9" /><path d="M2.8 2.8h4.4v4.4H2.8zM16.8 2.8h4.4v4.4h-4.4zM16.8 16.8h4.4v4.4h-4.4zM2.8 16.8h4.4v4.4H2.8z" /></>,
  // Out of the box, upward.
  "release-safely": <><path d="M4 13.5V18a2.5 2.5 0 0 0 2.5 2.5h11A2.5 2.5 0 0 0 20 18v-4.5" /><path d="M12 15.5v-12M7.5 8 12 3.5 16.5 8" /></>,
  // One part divided from two others.
  "shape-code": <><rect x="3" y="3.5" width="7.5" height="17" rx="2" /><rect x="14" y="3.5" width="7" height="6.5" rx="2" /><rect x="14" y="14" width="7" height="6.5" rx="2" /><path d="M10.5 6.8H14M10.5 17.2H14" /></>,
  // Many in, few out.
  "sort-reports": <path d="M3.5 4.500h17L14 12.500V20l-4-2v-5.500Z" />,
  // The first shoot.
  "start-project": <><path d="M12 20.5V11M5 20.5h14" /><path d="M12 13c0-3.5-2.5-5.5-7-5.5 0 4 2.5 5.5 7 5.500ZM12 10.500c0-4 2.5-6.5 7-6.5 0 4.5-2.5 6.5-7 6.500Z" /></>,
  // A tile with a crack through it.
  "stress-test": <><rect x="3.5" y="3.5" width="17" height="17" rx="3" /><path d="M13.5 3.5 10 9l4.5 3L11 16l1.5 4.5" /></>,
  // A note handed on.
  "teach-agents": <><path d="M20.5 11V6.500A2.5 2.5 0 0 0 18 4H6a2.5 2.5 0 0 0-2.5 2.500v11A2.5 2.5 0 0 0 6 20h5" /><path d="M7.5 8.500h9M7.5 12.500h4" /><path d="M14 16.500h7M18 13.500l3 3-3 3" /></>,
  "tidy-change": <><circle cx="6" cy="6.5" r="2.8" /><circle cx="6" cy="17.5" r="2.8" /><path d="M8.3 8.2 20.5 18M8.3 15.8 20.5 6" /></>,
  // One level, then the next.
  "upgrade-safely": <path d="M3 20h5v-5h5v-5h5V4.500M14.5 8 18 4.5 21.5 8" />,
  // A press.
  "use-the-app": <><path d="m9.500 9.500 11.500 4.300-5 2.200-2.200 5Z" /><path d="M9.500 3v2.500M3 9.500h2.500M4.900 4.900l1.800 1.800" /></>,
  "work-in-git": <><circle cx="6.5" cy="5" r="2.2" /><circle cx="6.5" cy="19" r="2.2" /><circle cx="17.5" cy="8" r="2.2" /><path d="M6.5 7.200v9.600M17.5 10.200c0 4-6 3.3-10 6.9" /></>,
  "work-with-data": <><ellipse cx="12" cy="5.8" rx="8" ry="2.8" /><path d="M4 5.800v12.400C4 19.7 7.6 21 12 21s8-1.3 8-2.800V5.800M4 12c0 1.5 3.6 2.8 8 2.800s8-1.3 8-2.8" /></>,
  // A page with its places marked.
  "write-docs": <><path d="M5.5 3H18a1.5 1.5 0 0 1 1.5 1.500v15A1.5 1.5 0 0 1 18 21H5.500Z" /><path d="M5.5 3v18M9.5 8h6M9.5 12h6M9.5 16h3" /></>,
  // Each one answered.
  "write-tests": <><path d="m3 6.5 1.8 1.800L8 5M3 16.500l1.8 1.800L8 15" /><path d="M12 6.500h9M12 16.500h9" /></>,
};

/** A skill that came with Capsule, or without a name all of them together, on the app icon's tile. */
export function CapsuleSkillMark({ name }: { name?: string }) {
  const drawing = name ? CAPSULE_MARKS[name] : undefined;
  return <span className="skill-glyph capsule-mark" aria-hidden="true">
    {drawing
      ? <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">{drawing}</svg>
      : <img src="./favicon.png" alt="" />}
  </span>;
}
