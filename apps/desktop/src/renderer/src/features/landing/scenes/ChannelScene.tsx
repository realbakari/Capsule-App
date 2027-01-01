import type { ReactNode } from "react";
import { AgentGlyph } from "../../shell/AgentGlyph";
import { ArrowLeftIcon, ArrowRightIcon, ArrowUpIcon, CheckIcon, DiffIcon, HashIcon, ListTodoIcon, MoreHorizontalIcon, PanelLeftIcon, PlusIcon, UserIcon } from "../../shell/icons";
import { Reveal, Swap } from "../stage/Reveal";
import { Stage } from "../stage/Stage";
import type { Layout } from "../stage/layout";
import { Lines } from "./parts";

export interface ChannelState {
  draft: string;
  sent: boolean;
  claude: "idle" | "working" | "done";
  /** Claude Code has given the other half away. */
  handed: boolean;
  codex: "idle" | "working" | "done";
  /** Claude Code has read it, and needs a decision. */
  asked: boolean;
}

export const ASK = "@claude limit checkout to 10 a minute, and tell shoppers how long to wait.";
const initial: ChannelState = { draft: "", sent: false, claude: "idle", handed: false, codex: "idle", asked: false };
const poster: ChannelState = { draft: "", sent: true, claude: "done", handed: true, codex: "done", asked: true };

const NAMES = { claude: "Claude Code", codex: "Codex", cursor: "Cursor", you: "You" } as const;
type Who = keyof typeof NAMES;
const OTHERS = [
  { name: "release-3-2", when: "1h", said: "claude: The notes are ready. Nothing else is open." },
  { name: "search", when: "3h", said: "cursor: Typing “boots” now finds boots first." },
  { name: "slow-pages", when: "1d", said: "codex: The order page went from 4.1s to 0.6s." },
] as const;

function Face({ who, size }: { who: Who; size: number }) {
  return <span className="ch-face" data-you={who === "you" || undefined}>{who === "you" ? <UserIcon size={size} /> : <AgentGlyph id={who} name={NAMES[who]} size={size} />}</span>;
}

/** Sets the names in a message apart, as the app does. */
const mentions = (text: string) => text.split(/(@\w+)/).map((part, index) => index % 2 ? <span key={index} className="ch-name" data-you={part === "@you" || undefined}>{part}</span> : part);

function Message({ who, project, time, text, children }: { who: Who; project?: string; time: string; text: string; children?: ReactNode }) {
  return <div className="ch-message"><Face who={who} size={16} /><div>
    <div className="ch-head"><b>{who === "you" ? "You" : who}</b>{project ? <span>{project}</span> : null}<span>{time}</span></div>
    <p>{mentions(text)}</p>
    {children}
  </div></div>;
}

/** An agent's place under the message that asked: what it does, then what it says and changed. */
function Below({ who, state, step, time, text, file, added, removed }: { who: Who; state: ChannelState["claude"]; step: string; time: string; text: string; file: string; added: number; removed: number }) {
  return <Reveal open={state !== "idle"}><div className="ch-below">
    <div className="ch-reply"><Face who={who} size={11} /><b>{who}</b><Swap show={state === "done" ? 1 : 0} items={[<span key="on" className="ch-working">{step}</span>, time]} /></div>
    <Reveal open={state === "done"}><p>{text}</p><span className="ch-chip"><DiffIcon size={13} />{file}<Lines added={added} removed={removed} /></span></Reveal>
  </div></Reveal>;
}

function draw(state: ChannelState, layout: Layout) {
  const compact = layout === "compact";
  const busy = state.claude === "working" ? "claude" : state.codex === "working" ? "codex" : undefined;
  const last = state.asked ? "claude: The two parts fit, and the tests pass." : state.sent ? "You: @claude limit checkout to 10 a minute" : "No messages yet";
  return <div className="sc sc-window channel-scene" data-layout={layout}>
    {compact ? null : <div className="ch-bar"><span className="sc-lights"><i /><i /><i /></span><PanelLeftIcon size={15} /><ArrowLeftIcon size={15} /><ArrowRightIcon size={15} /><b>Channels</b></div>}
    {compact ? null : <div className="ch-list">
      <div className="ch-new"><PlusIcon size={14} />New channel</div>
      <div className="ch-row" data-on=""><HashIcon size={14} /><span>checkout</span><time>{state.sent ? "now" : null}</time><small><Swap show={busy ? 0 : 1} items={[<><i className="ch-live" />{busy ?? "claude"} working</>, last]} /></small></div>
      {OTHERS.map(({ name, when, said }) => <div key={name} className="ch-row"><HashIcon size={14} /><span>{name}</span><time>{when}</time><small>{said}</small></div>)}
    </div>}
    <div className="ch-main">
      <div className="ch-title"><HashIcon size={15} /><b>checkout</b><p>{compact ? null : "Keep one account from flooding payments"}</p>
        <span><ListTodoIcon size={14} />{compact ? null : "Tasks"}<em data-on={(state.handed && state.codex !== "done") || undefined}>1</em></span>
        <span className="ch-faces"><Face who="claude" size={11} /><Face who="codex" size={11} /><Face who="cursor" size={11} /></span>{compact ? null : <><span>3 agents</span><MoreHorizontalIcon size={15} /></>}</div>
      <div className="ch-feed">
        <Reveal open={state.sent}><Message who="you" time="10:12" text={ASK}>
          <Below who="claude" state={state.claude} step="Run the checkout tests" time="10:16" text="The limit is in, and the API says how long to wait." file="limit.ts" added={28} removed={1} />
        </Message></Reveal>
        <Reveal open={state.handed}><Message who="claude" project="ledger-api" time="10:16" text="@codex show that time on the Pay button.">
          <span className="ch-chip"><i className="ch-check" data-done={state.codex === "done" || undefined}><CheckIcon size={10} /></i><span>Task for <b>codex</b></span><span className="ch-state"><Swap show={state.codex === "done" ? 1 : 0} items={["Open", "Done"]} /></span></span>
          <Below who="codex" state={state.codex} step="Edit PayButton.tsx" time="10:24" text="The button counts down and comes back by itself. @claude it’s ready to read." file="PayButton.tsx" added={34} removed={6} />
        </Message></Reveal>
        <Reveal open={state.asked}><Message who="claude" project="ledger-api" time="10:26" text="The two parts fit, and the tests pass. @you should guests get the same limit?" /></Reveal>
      </div>
      <div className="ch-composer">
        <div>{state.draft || <span className="sc-faint">Message #checkout</span>}</div>
        <div><ListTodoIcon size={14} />Task<span>{state.draft ? "Starts claude" : "Name an agent with @ to start it"}</span><span className="sc-send" data-target="send" data-ready={Boolean(state.draft) || undefined}><ArrowUpIcon size={15} /></span></div>
      </div>
    </div>
  </div>;
}

const load = () => import("./scripts").then((module) => module.channel);

export function ChannelScene() {
  return <Stage name="agents in a channel" width={1152} height={636} compactHeight={664} initial={initial} poster={poster} load={load}
    label="A channel called checkout, with Claude Code, Codex and Cursor in it. You ask Claude Code to limit checkout. It finishes its half and gives Codex a task: show the waiting time on the Pay button. Codex does it and asks for a second look. Claude Code reads it, says that both parts fit, and asks you whether guests should get the same limit.">{draw}</Stage>;
}
