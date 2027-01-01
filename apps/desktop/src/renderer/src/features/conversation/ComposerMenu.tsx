import { useEffect, useRef, type ReactNode } from "react";
import { FileIcon, CpuIcon, TerminalIcon } from "../shell/icons";
import "./commands.css";

export interface SuggestItem {
  id: string;
  label: string;
  detail?: string;
  badge?: string;
  /** Items that share a group sit under its heading, in the order they come. */
  group?: string;
  kind?: "file" | "skill" | "command";
  /** For items that are neither a file nor a skill, such as an `@` context source. */
  icon?: ReactNode;
  insert?: string;
  run?: () => void | Promise<void>;
}

export function ComposerMenu({
  items,
  index,
  onPick,
  onHover,
  id,
  empty,
}: {
  items: SuggestItem[];
  index: number;
  onPick: (item: SuggestItem) => void;
  onHover: (index: number) => void;
  id: string;
  empty?: string;
}) {
  const menu = useRef<HTMLDivElement>(null);
  useEffect(() => {
    menu.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [index]);
  if (items.length === 0 && !empty) return null;
  return (
    <div ref={menu} id={id} className="suggest-menu" role="listbox" aria-label="Composer suggestions">
      {empty && items.length === 0 && <div className="suggest-empty" role="status">{empty}</div>}
      {items.map((item, itemIndex) => [
        item.group && item.group !== items[itemIndex - 1]?.group
          ? <div key={`group-${item.group}`} className="suggest-group" role="presentation">{item.group}</div>
          : null,
        <button
          type="button"
          key={item.id}
          id={`${id}-${itemIndex}`}
          role="option"
          aria-selected={itemIndex === index}
          tabIndex={-1}
          className={itemIndex === index ? "active" : ""}
          // A list that opens or scrolls under a resting pointer keeps the row the keys chose.
          onMouseMove={() => onHover(itemIndex)}
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => onPick(item)}
        >
          {item.icon ?? (item.kind === "file" ? <FileIcon size={14} /> : item.kind === "skill" ? <CpuIcon size={14} /> : item.kind === "command" ? <TerminalIcon size={14} /> : null)}
          <span className="suggest-copy"><span className="suggest-name">{item.label}</span>
            {item.detail ? <span className="meta" title={item.detail}>{item.detail}</span> : null}
          </span>
          {item.badge && <span className="suggest-badge">{item.badge}</span>}
        </button>,
      ])}
    </div>
  );
}

/** Longer than a file name anyone types; past it, what follows an `@` is a sentence. */
const SPACED_NAME = 80;

/** An `@` whose words go on past a space, which may still be a file's name. The files decide. */
export function spacedMention(value: string, caret: number): { kind: "file"; query: string; start: number } | undefined {
  const at = /(^|[\s\p{Ps}\u201c\u2018"'`])@([^\s@][^@\n]*)$/u.exec(value.slice(0, caret));
  if (!at || !/\s/.test(at[2]!) || at[2]!.length > SPACED_NAME) return undefined;
  return { kind: "file", query: at[2]!, start: at.index + at[1]!.length };
}

/** A path as the project lists it, without the `./`, `../` or `/` someone may start it with. */
export const listedPath = (query: string) => query.replace(/^(?:\.{0,2}\/)+/, "");

/** Whether a file carries the words as typed. The search itself is looser, and a sentence must not match by accident. */
export function matchesSpaced(path: string, query: string): boolean {
  const words = listedPath(query).toLowerCase();
  return Boolean(words.trim()) && path.toLowerCase().includes(words);
}

const AMOUNT = "\\.?\\d[\\d,._]*(?:[kmbt]|e\\d+)?\\+?";
/** $5, $10k, $1,200.50 and $.50, a range such as $10-$20, and a rate such as $5/mo, $3/1M or $3/$15: money, not a skill. */
const MONEY = new RegExp(`^${AMOUNT}(?:[-–—/]\\$?(?:${AMOUNT})?|/\\p{L}+)*[.,;:!?)]*$`, "iu");

export function detectTrigger(
  value: string,
  caret: number,
): { kind: "slash" | "file" | "skill" | "issue"; query: string; start: number } | undefined {
  const before = value.slice(0, caret);
  const slash = /(^|\n)\/([^\s]*)$/.exec(before);
  if (slash?.[1] !== undefined && slash[2] !== undefined) {
    const start = slash.index + slash[1].length;
    // A pasted path such as /Users/me/app.log is not a command, wherever the caret sits in it.
    const word = value.slice(start + 1).match(/^[^\s]*/)?.[0] ?? "";
    return /[/\\]/.test(word) ? undefined : { kind: "slash", query: slash[2], start };
  }
  // A mention also opens inside brackets and quotes: "(@src/app.ts)".
  const at = /(^|[\s\p{Ps}\u201c\u2018"'`])@([^\s]*)$/u.exec(before);
  if (at?.[1] !== undefined && at[2] !== undefined) {
    return { kind: "file", query: at[2], start: at.index + at[1].length };
  }
  // A letter or digit must follow, so "# Heading" and "##" are never a mention.
  const issue = /(^|[\s(])#([\p{L}\d][^\s#]{0,40})$/u.exec(before);
  if (issue?.[1] !== undefined && issue[2] !== undefined) return { kind: "issue", query: issue[2], start: issue.index + issue[1].length };
  const skill = /(^|[\s])\$([^\s]*)$/.exec(before);
  if (skill?.[1] !== undefined && skill[2] !== undefined && !MONEY.test(skill[2])) {
    return { kind: "skill", query: skill[2], start: skill.index + skill[1].length };
  }
}
