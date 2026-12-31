import type { DiffFile, DiffPlace } from "./index.js";

/*
 * Signs that nobody made a design decision, found by reading the lines a
 * change added. Each names what to do instead, because a bare "never" plants
 * the thing it bans. Only what a pattern can tell for certain is here; the
 * rest is for the agent that reviews the change.
 */

const INTERFACE = /\.(css|scss|sass|less|tsx|jsx|html?|vue|svelte|astro|swift|kt)$/i;
const NOT_SHIPPED = /(^|\/)(node_modules|dist|build|vendor|tests?|__tests__|fixtures)\/|\.(test|spec|stories|min)\.|\.generated\.|tests?\.(swift|kt)$/i;

/** Purple is a hue, however it is written: a gradient between two hex colors of it. */
function purpleGradient(line: string): boolean {
  if (/\bfrom-(purple|violet|indigo|fuchsia)-\d+\b|Gradient\(.*\.(purple|indigo)\b/.test(line)) return true;
  if (!/gradient\(/.test(line)) return false;
  return (line.match(/#[\da-f]{6}\b/gi) ?? []).some((hex) => {
    const [r, g, b] = [1, 3, 5].map((at) => Number.parseInt(hex.slice(at, at + 2), 16)) as [number, number, number];
    return b > 150 && b - g > 70 && r - g > -10;
  });
}

const SIGNS: ReadonlyArray<{ sign: { test(line: string): boolean }; says: string }> = [
  { sign: /border-(left|inline-start)(-width)?:\s*([3-9]|\d\d)px|\bborder-[ls]-[48]\b/, says: "A colored stripe down one side is the default look for a card. Say what it means with a word or an icon, or remove it." },
  { sign: /background-clip:\s*text|\bbg-clip-text\b/, says: "Gradient text is harder to read and says nothing. Use the text color, and size or weight for emphasis." },
  { sign: { test: purpleGradient }, says: "A purple gradient is what a page gets when nobody picked a color. Use the project's own, or one plain accent." },
  { sign: /(>|\bText\(")\s*\p{Emoji_Presentation}/u, says: "An emoji looks different on every system and cannot take the text color. Use an icon from the project's set." },
  { sign: /transition(-property)?:\s*all\b|\btransition-all\b/, says: "This animates every property, layout included. Name the ones that should move." },
  { sign: /font-size:\s*([1-9]|1[01])px|\btext-\[([1-9]|1[01])px\]|\.system\(size:\s*([1-9]|10)\b|fontSize = ([1-9]|1[01])\.sp/, says: "Text this small is hard to read. Use a size from the scale that follows the reader's own text size." },
  { sign: /(?<!step-)\bease-in\b(?!-)|\.easeIn\b(?!Out)|\bEaseIn\b/, says: "This starts slowly, so the screen feels late. Start fast and land softly: ease-out." },
  { sign: /\bscale\(0\)|\.scale\(scale: 0\)|\bscale-0\b/, says: "Nothing real appears from nothing. Start at about 0.96 and clear." },
  { sign: /\bUIScreen\.main\b|\bUIDevice\.current\.orientation\b|\.interfaceOrientation\b/, says: "The app's window can be smaller than the screen and change size while it runs. Use the size the view is given." },
  { sign: /\bPurple(40|80)\b|0xFF(6650A4|6200EE)\b/i, says: "This is the purple a new project comes with. Set the product's own color." },
  { sign: /(?<!max-)height:\s*100vh|\bh-screen\b/, says: "On a phone the browser's bars cover part of this. Use 100dvh." },
  { sign: /lorem ipsum|\b(John|Jane) Doe\b|\bAcme\b/i, says: "Placeholder words hide whether the layout works. Use real ones." },
  { sign: /\b(Supercharge|Unlock|Unleash|Elevate|Revolutioni[sz]e) (your|the)\b/, says: "This could be about any product. Say what this one does." },
];

/** Not for what only code can focus, and not where the change also says what focus looks like. */
const LOSES_FOCUS = /^(?!.*tabindex="-1").*(outline:\s*(none|0)\b|\boutline-none\b)/;
const SHOWS_FOCUS = /focus-(visible|within)|\bfocus:(ring|border|bg)|:focus(?!.*outline:\s*(none|0)\b)/;
const LOSES_FOCUS_SAYS = "This hides where the keyboard is. Give the element a :focus-visible style.";

export interface DesignNote extends DiffPlace { says: string }

/** What a designer would send back about a change, once per kind and file. */
export function designNotes(files: readonly DiffFile[]): DesignNote[] {
  return files.filter((file) => INTERFACE.test(file.path) && !NOT_SHIPPED.test(file.path)).flatMap((file) => {
    const added = file.hunks.flatMap((hunk) => hunk.lines.filter((line) => line.kind === "add" && line.text.length < 2_000));
    const at = (says: string, matches: (text: string) => boolean): DesignNote[] => {
      const line = added.find(({ text }) => matches(text));
      return line ? [{ path: file.path, line: line.newLine!, side: "right", lineText: line.text, says }] : [];
    };
    return [
      ...SIGNS.flatMap(({ sign, says }) => at(says, (text) => sign.test(text))),
      ...(added.some(({ text }) => SHOWS_FOCUS.test(text)) ? [] : at(LOSES_FOCUS_SAYS, (text) => LOSES_FOCUS.test(text))),
    ].sort((a, b) => a.line - b.line);
  });
}

/** Told to each agent once, so an interface starts from a decision. */
export const DESIGN_GUIDE = [
  "For work on something people see:",
  "- Start from this project's own colors, type, spacing and components. If it has none, choose a few of each first and say what they are.",
  "- For a new screen or a redesign, first show two or three directions that really differ, and let the person choose. If you were asked not to stop, pick one and say why.",
  "- One thing leads each screen. A color means something: selected, waiting on the person, or failed. Everything else is quiet.",
  "- Use real words and numbers. Cover empty, loading, failed and very long content, keyboard focus, dark mode, narrow windows and reduced motion.",
  "- Leave out what a screen gets when nobody decides: gradient text, purple glows, a colored stripe on a card, emoji for icons, cards inside cards, rows of identical boxes.",
  "- Look at it running before you call it done, and say what you could not check.",
].join("\n");
