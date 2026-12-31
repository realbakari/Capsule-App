import { useLayoutEffect, useMemo, useRef } from "react";
import { quotePart, readQuotes, splitQuotes, type ChatMessage, type Run } from "@capsule/shared";
import { shouldFollowLatest } from "../../lib/composer-rest";
import { formatStamp, formatFullStamp } from "../../lib/display-prefs";
import { harnessDisplayName } from "../../lib/harness";
import { dictationUnavailableReason, isDictating } from "../../lib/dictation";
import { sideChatsFor, workingRun } from "../../lib/side-chats";
import { requestsFor } from "../../lib/thread-waiting";
import { turnTranscript, type TranscriptRow } from "../../lib/turn-timeline";
import { useWorkspace } from "../../lib/workspace";
import { ApprovalCards } from "../conversation/ApprovalCards";
import { CopyButton } from "../conversation/CopyButton";
import { DictationButton, DictationNote, DictationRow, useDictation } from "../conversation/Dictation";
import { MessageBody } from "../conversation/MessageBody";
import { addToMessage } from "../conversation/QuoteSelection";
import { Quotes, useQuoteRemoval } from "../conversation/Quotes";
import { TurnTranscript } from "../conversation/TurnTranscript";
import { ArrowUpIcon, QuoteIcon, StopIcon } from "../shell/icons";
import { useThreadActions } from "../threads/ThreadActions";
import { focusSideChat, useSideChat } from "./use-side-chat";
import "./side-chat.css";

interface Turn { id: string; run?: Run; rows: TranscriptRow[]; partial?: boolean }

/** Turns oldest first; a message whose turn is not read yet stands on its own. */
export function sideTurns(messages: readonly ChatMessage[], runs: readonly Run[], events: Parameters<typeof turnTranscript>[1]): Turn[] {
  const turns = new Map<string, ChatMessage[]>();
  for (const message of messages) turns.set(message.runId ?? message.id, [...turns.get(message.runId ?? message.id) ?? [], message]);
  return [...turns].map(([id, own]) => {
    const run = runs.find((item) => item.id === id);
    if (!run) return { id, rows: own.map((message) => ({ kind: "message" as const, id: message.id, message })) };
    const { rows, partial } = turnTranscript(own, events, run);
    return { id, run, rows, partial };
  });
}

/**
 * A question asked beside the conversation. Its agent reads what the main one
 * is doing and answers here, so nothing is added to the work or interrupts it.
 */
export function SideChatPane() {
  const { api, session, approvals, harnesses, settings, setDraft, setProjectId, openFile, stoppingRunIds } = useWorkspace();
  const threads = useThreadActions();
  const store = sideChatsFor(api);
  const parentId = session?.id;
  const state = useSideChat(parentId);
  const readOnly = api.isDesktop === false && api.remoteMode !== "control";
  const active = workingRun(state);
  const requests = requestsFor(approvals, state.runs, state.side?.id);
  const turns = useMemo(() => sideTurns(state.messages, state.runs, Object.values(state.events).flat()), [state.messages, state.runs, state.events]);
  const asked = turns.length > 0 || state.asking !== undefined;
  const agent = harnessDisplayName(harnesses, state.side?.harnessId ?? session?.harnessId, "The agent");
  const scroller = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const lastTop = useRef(0);
  const field = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    if (following.current && scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [turns, state.asking, requests.length, state.error]);
  useLayoutEffect(() => {
    const element = field.current;
    if (!element) return;
    element.style.height = "auto";
    // A line is a fraction of a pixel taller than scrollHeight says, which is enough to draw a scrollbar when zoomed.
    element.style.height = `${element.scrollHeight + 1}px`;
  }, [state.draft]);
  const quoteRemoval = useQuoteRemoval(state.draft, (draft) => { if (parentId) store.write(parentId, draft); }, parentId);
  const { quotes, head, text } = splitQuotes(state.draft);
  const dictation = useDictation({ api, context: () => ({ projectId: session?.projectId, words: [] }), draft: text, field, scope: parentId ?? "",
    setDraft: (value) => { if (parentId) store.write(parentId, splitQuotes(store.get(parentId).draft).head + value); } });
  if (!parentId) return null;

  const busy = Boolean(active) || state.asking !== undefined;
  const ask = () => {
    if (busy || !state.draft.trim()) return;
    following.current = true;
    void store.ask(parentId, state.draft);
  };
  const keep = async () => {
    const side = state.side;
    if (!side) return;
    await threads.keep(side.id);
    // A failed keep says so itself and leaves the side chat where it is.
    if (await api.getSideChat(parentId).catch(() => side)) return;
    store.release(parentId);
    setProjectId(side.projectId, side.id);
  };
  const live = active && turns.at(-1)?.rows.every((row) => row.kind === "message" && row.message.role === "user");

  return <div className="side-chat">
    <div className="side-chat-scroll" ref={scroller} onScroll={(event) => {
      const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
      following.current = shouldFollowLatest({ following: following.current, distanceFromBottom: scrollHeight - scrollTop - clientHeight, scrollDelta: scrollTop - lastTop.current });
      lastTop.current = scrollTop;
    }}>
      {!asked && !state.error && <div className="side-chat-empty">
        <strong>Ask without interrupting</strong>
        <p>{readOnly ? "Nothing has been asked beside this conversation."
          : `${agent} can see this conversation and its project, and answers here while the work goes on. It asks before changing anything.`}</p>
      </div>}
      {asked && <div className="side-chat-turns" role="log" aria-label="Side chat">
        {turns.map((turn) => <TurnTranscript key={turn.id} rows={turn.rows} run={turn.run} partial={turn.partial}
          stopping={stoppingRunIds?.includes(turn.id)} onOpenFile={openFile}>
          {(message) => <SideMessage message={message} onQuote={readOnly || message.role !== "assistant" ? undefined
            : () => addToMessage(setDraft, quotePart(message.content))} />}
        </TurnTranscript>)}
        {turns.filter((turn) => turn.run?.status === "failed" || turn.run?.status === "blocked").slice(-1).map(({ run }) =>
          run && run.id === state.runs[0]?.id && <p key={run.id} className="side-chat-note" role="status">{agent} could not answer{run.error ? `: ${run.error.split("\n")[0]!.slice(0, 200)}` : "."}</p>)}
        {state.asking !== undefined && <div className="msg user"><h2 className="sr-only">You</h2><SideWords content={state.asking} /></div>}
        {(state.asking !== undefined || live) && !requests.length && <p className="side-chat-note shimmer-text" role="status">{state.asking !== undefined ? `Starting ${agent}…` : "Reading the conversation…"}</p>}
        {requests.length > 0 && <ApprovalCards key={state.side?.id} requests={requests} session={state.side} readOnly={readOnly} onReply={focusSideChat} />}
      </div>}
      {state.error && <p className="side-chat-note error" role="alert">{state.error}</p>}
    </div>
    {!readOnly && <form className="side-chat-ask" onSubmit={(event) => { event.preventDefault(); ask(); }}>
      <Quotes quotes={quotes} onChange={(left) => { quoteRemoval.remove(left); field.current?.focus(); }} />
      {(dictation.state.phase === "error" || dictation.state.phase === "discarded") && <DictationNote state={dictation.state} api={api} onPutBack={dictation.putBack} onDismiss={dictation.dismiss} />}
      <textarea ref={field} className="side-chat-field" rows={1} value={text} data-dictates="" readOnly={dictation.active} aria-label="Ask beside this conversation" placeholder={asked ? "Ask a follow-up" : "Ask a quick question"}
        onChange={(event) => store.write(parentId, head + event.target.value)}
        onKeyDown={(event) => {
          if (quoteRemoval.onKey(event)) return;
          if (event.key !== "Enter" || event.nativeEvent.isComposing || event.shiftKey || event.altKey) return;
          if (settings?.composerSendKey === "cmd-enter" && !event.metaKey && !event.ctrlKey) return;
          event.preventDefault();
          ask();
        }} />
      {isDictating(dictation.state) ? <DictationRow state={dictation.state} level={dictation.level} onCancel={dictation.cancel} onFinish={dictation.finish} />
        : <DictationButton unavailable={dictationUnavailableReason(api)} onStart={dictation.toggle} />}
      {active
        ? <button type="button" className="send-btn stop" title="Stop answering" aria-label="Stop answering" onClick={() => void store.stop(parentId)}><StopIcon size={12} /></button>
        : !dictation.active && <button type="submit" className="send-btn" title="Ask" aria-label="Ask" disabled={busy || !state.draft.trim()}><ArrowUpIcon size={14} /></button>}
    </form>}
    {!readOnly && state.side && turns.length > 0 && <div className="side-chat-foot">
      <span>Not saved unless you keep it.</span>
      {threads.writable && <button type="button" disabled={busy} title={busy ? "Wait for the answer first." : "Save it as a conversation of its own in the sidebar"} onClick={() => void keep()}>Keep</button>}
      <button type="button" disabled={state.asking !== undefined} title="Close this side chat and begin a new one" onClick={() => { void store.clear(parentId); field.current?.focus(); }}>Start over</button>
    </div>}
  </div>;
}

function SideWords({ id, content }: { id?: string; content: string }) {
  const { quotes, text } = readQuotes(content);
  return <><Quotes quotes={quotes} messageId={id} />{text ? <MessageBody content={text} asTyped /> : null}</>;
}

function SideMessage({ message, onQuote }: { message: ChatMessage; onQuote?: () => void }) {
  return <div className={`msg ${message.role}`} data-message-id={message.id}>
    <h2 className="sr-only">{message.role === "user" ? "You" : "Agent"}</h2>
    {message.role === "user" ? <SideWords id={message.id} content={message.content} /> : <MessageBody content={message.content} />}
    <div className="who">
      <time className="when" dateTime={message.createdAt} title={formatFullStamp(message.createdAt)}>{formatStamp(message.createdAt)}</time>
      <span className="msg-actions">
        <CopyButton text={message.content} />
        {onQuote && <button type="button" className="icon-btn" title="Quote in the main conversation" aria-label="Quote in the main conversation" onClick={onQuote}><QuoteIcon size={13} /></button>}
      </span>
    </div>
  </div>;
}
