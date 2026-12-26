import type { CSSProperties } from "react";
import { AgentGlyph } from "../../shell/AgentGlyph";
import { CheckIcon, LinkIcon, PlayIcon, PlusIcon, UndoIcon } from "../../shell/icons";
import { Stage } from "../stage/Stage";
import type { Layout } from "../stage/layout";
import "./scenes.css";

export interface BoardState {
  /** The first card is marked done, and moves. */
  accepted: boolean;
  /** How many of the two waiting cards have started. */
  started: number;
  /** The new runs have reported their first step. */
  working: number;
}

const initial: BoardState = { accepted: false, started: 0, working: 0 };
const poster: BoardState = { accepted: true, started: 2, working: 2 };

type Column = "Draft" | "Queued" | "Running" | "Needs you" | "Review" | "Done";
const COLUMNS: readonly Column[] = ["Draft", "Queued", "Running", "Needs you", "Review", "Done"];
/** The phone design keeps the four columns the story passes through. */
const PHONE: readonly Column[] = ["Review", "Done", "Queued", "Running"];

const FIRST = "Orders table";
interface Card { id: string; title: string; agent: "claude" | "codex"; note: string; column: Column; row: number; phone?: boolean }

function cards(state: BoardState): Card[] {
  const after = `After ${FIRST}`;
  const pages = state.started > 0;
  const exports = state.started > 1;
  return [
    { id: "receipts", title: "Email a receipt", agent: "claude", note: "", column: "Draft", row: 0 },
    { id: "pages", title: "Past orders", agent: "codex", note: pages ? state.working > 0 ? "Read the orders table" : "Starting" : after, column: pages ? "Running" : "Queued", row: pages ? 1 : 0, phone: true },
    { id: "export", title: "CSV export", agent: "claude", note: exports ? state.working > 1 ? "Find the export route" : "Starting" : after, column: exports ? "Running" : "Queued", row: exports ? 2 : pages ? 0 : 1, phone: true },
    { id: "dark", title: "Dark mode", agent: "codex", note: "Check the contrast", column: "Running", row: 0 },
    { id: "react", title: "React 19 upgrade", agent: "claude", note: "Waiting for your approval", column: "Needs you", row: 0 },
    { id: "table", title: FIRST, agent: "claude", note: "Migration and tests", column: state.accepted ? "Done" : "Review", row: 0, phone: true },
    { id: "webhooks", title: "Webhook retries", agent: "claude", note: "", column: "Done", row: state.accepted ? 1 : 0 },
  ];
}

const HEAD = 40;
const TALL = 94;

function place(card: Card, compact: boolean): CSSProperties {
  if (!compact) return { width: 172, transform: `translate(${COLUMNS.indexOf(card.column) * 188 + 14 + 6}px, ${HEAD + 58 + card.row * (TALL + 8)}px)` };
  const index = PHONE.indexOf(card.column);
  // Dark mode is not on the phone, so what starts there starts at the top.
  const row = card.column === "Running" ? card.row - 1 : card.row;
  return { width: 159, transform: `translate(${(index % 2) * 171 + 14}px, ${(index > 1 ? 154 : 0) + HEAD + 46 + row * (TALL + 8)}px)` };
}

function draw(state: BoardState, layout: Layout) {
  const compact = layout === "compact";
  const all = cards(state).filter((card) => !compact || card.phone);
  const columns = compact ? PHONE : COLUMNS;
  return <div className="sc sc-window board-scene" data-layout={layout}>
    <div className="bs-bar"><span>Board</span><span className="sc-chip"><PlusIcon size={13} />New card</span></div>
    {columns.map((column, index) => <div key={column} className="bs-column" style={compact
      ? { left: (index % 2) * 171 + 8, top: 46 + (index > 1 ? 154 : 0), width: 171, height: index > 1 ? 244 : 146 }
      : { left: index * 188 + 14, top: 58, width: 184, bottom: 14 }}>
      <span data-warn={column === "Needs you" || undefined}>{column}</span><small key={all.filter((card) => card.column === column).length}>{all.filter((card) => card.column === column).length}</small>
    </div>)}
    {all.map((card) => <div key={card.id} className="bs-card" data-card={card.id} data-warn={card.column === "Needs you" || undefined} style={{ height: TALL, ...place(card, compact) }}>
      <div className="bs-title"><AgentGlyph id={card.agent} name="" size={13} /><span>{card.title}</span></div>
      <div className="bs-note" key={card.note}>{card.column === "Queued" ? <LinkIcon size={12} /> : card.column === "Running" ? <i /> : null}<span>{card.note}</span></div>
      <div className="bs-actions">
        {card.id === "table" ? <span className="sc-chip" data-target="done">{state.accepted ? <><UndoIcon size={12} />Reopen</> : <><CheckIcon size={12} />Mark done</>}</span>
          : card.id === "pages" || card.id === "export" ? <span className="sc-chip" data-gone={card.column === "Running" || undefined}><PlayIcon size={11} />Start</span>
            : card.column === "Draft" ? <span className="sc-chip"><PlayIcon size={11} />Start</span>
              : card.column === "Done" ? <span className="sc-chip"><UndoIcon size={12} />Reopen</span> : null}
      </div>
    </div>)}
  </div>;
}

const load = () => import("./scripts").then((module) => module.board);

export function BoardScene() {
  return <Stage name="the board" width={1152} height={416} compactHeight={454} initial={initial} poster={poster} load={load}
    label="Capsule’s board, with columns from Draft to Done. Two cards wait in Queued for “Orders table”, which is in Review. It is marked done and moves to Done, and the two waiting cards start and move to Running.">{draw}</Stage>;
}
