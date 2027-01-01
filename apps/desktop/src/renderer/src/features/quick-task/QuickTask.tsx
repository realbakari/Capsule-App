import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { harnessDisplayName, joinDrafts, outgoing, quotePart, shortName, splitQuotes, type MessageAttachment, type QuickTaskApi, type QuickTaskGiven, type QuickTaskModel } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { Quotes, useQuoteRemoval } from "../conversation/Quotes";
import { DictationButton, DictationNote, DictationRow, useDictation } from "../conversation/Dictation";
import { AgentGlyph } from "../shell/AgentGlyph";
import { ArrowUpIcon, CheckIcon, ChevronDownIcon, FileIcon, FolderIcon, XIcon } from "../shell/icons";
import "./quick-task.css";

/** Long enough to read it and press Return to open the conversation. */
const STARTED_MS = 4000;

function Pick({ label, icon, value, options, onPick }: { label: string; icon: React.ReactNode; value: string | undefined; options: ReadonlyArray<{ id: string; name: string }>; onPick: (id: string) => void }) {
  return <label className="qt-pick" title={label}>
    {icon}
    <select aria-label={label} value={value} onChange={(event) => onPick(event.target.value)}>
      {options.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </select>
    <ChevronDownIcon size={11} />
  </label>;
}

/** Say what to do, choose where, carry on. The conversation it starts is an ordinary one, with the person's usual permissions. */
export function QuickTask({ api }: { api: QuickTaskApi }) {
  const [model, setModel] = useState<QuickTaskModel>();
  const [message, setMessage] = useState("");
  const [files, setFiles] = useState<MessageAttachment[]>([]);
  const [project, setProject] = useState<string>();
  const [agent, setAgent] = useState<string>();
  const [phase, setPhase] = useState<"writing" | "starting">("writing");
  const [started, setStarted] = useState<{ sessionId: string; words: string }>();
  const [problem, setProblem] = useState<string>();
  const panel = useRef<HTMLElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  /** What arrives while a task starts belongs to the next one. */
  const held = useRef<QuickTaskGiven[]>(undefined);
  const busy = phase === "starting";
  const { quotes, head, text } = splitQuotes(message);
  const quoteRemoval = useQuoteRemoval(message, setMessage);

  const place = model?.projects.find(({ id }) => id === project) ?? model?.projects[0];
  const agentId = model?.agents.some(({ id }) => id === agent) ? agent : place?.agentId;
  const nameOf = (id: string | undefined) => model?.agents.find((item) => item.id === id)?.name ?? harnessDisplayName(id);
  const dictation = useDictation({ api, context: () => ({ projectId: place?.id, words: [] }), draft: text, setDraft: (value) => setMessage((now) => splitQuotes(now).head + value), field, scope: "quick-task" });

  const take = useCallback((given: QuickTaskGiven) => {
    if (held.current) { held.current.push(given); return; }
    setStarted(undefined);
    if (given.text?.trim()) setMessage((now) => joinDrafts(now, quotePart(given.text!)));
    setFiles((now) => [...now, ...given.files.filter((file) => !now.some(({ path }) => path === file.path))]);
    setProblem(given.problem);
  }, []);

  useEffect(() => {
    void api.read().then(({ model, given }) => { setModel(model); given.forEach(take); }, (error: unknown) => setProblem(formatUserError(error)));
    const stop = [api.onModel(setModel), api.onGiven(take)];
    // Opened again, it is for another task.
    const onFocus = () => { setStarted(undefined); field.current?.focus(); };
    window.addEventListener("focus", onFocus);
    return () => { stop.forEach((off) => off()); window.removeEventListener("focus", onFocus); };
  }, [api, take]);

  // The window is as tall as what is in it, and waits for the first height before it shows.
  const ready = Boolean(model || problem);
  useLayoutEffect(() => {
    const node = panel.current;
    if (!node) return undefined;
    const observer = new ResizeObserver(() => api.height(node.getBoundingClientRect().height));
    observer.observe(node);
    field.current?.focus();
    return () => observer.disconnect();
  }, [api, ready]);

  useEffect(() => {
    if (!started) return undefined;
    // Return opens it from here, and nothing wears a focus ring nobody asked for.
    panel.current?.focus();
    const timer = window.setTimeout(() => { setStarted(undefined); api.close(); }, STARTED_MS);
    return () => window.clearTimeout(timer);
  }, [api, started]);

  if (!ready) return null;

  const start = async (follow: boolean) => {
    const content = outgoing(message);
    if (busy || !place || !agentId || !content && !files.length) return;
    setPhase("starting");
    held.current = [];
    setProblem(undefined);
    try {
      const { sessionId } = await api.start({ projectId: place.id, agentId, content, attachments: files });
      setMessage("");
      setFiles([]);
      setProject(undefined);
      setAgent(undefined);
      if (follow) api.open(sessionId);
      else setStarted({ sessionId, words: `${nameOf(agentId)} started in ${place.name}` });
    } catch (error) {
      setProblem(formatUserError(error));
    } finally {
      setPhase("writing");
      const next = held.current ?? [];
      held.current = undefined;
      next.forEach(take);
    }
  };
  const open = () => { if (started) { setStarted(undefined); api.open(started.sessionId); } };
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Escape") { event.preventDefault(); api.close(); }
    else if (event.key === "Enter" && !event.shiftKey && !event.altKey && (started || event.target === field.current)) {
      event.preventDefault();
      if (started) open(); else void start(event.metaKey);
    }
  };

  return <main ref={panel} className="quick-task" tabIndex={-1} onKeyDown={onKeyDown}>
    {started ? <div className="qt-started" role="status">
      <span className="qt-done"><CheckIcon size={13} /></span><strong>{started.words}</strong>
      <button type="button" onClick={open}>Open<kbd>↵</kbd></button>
    </div> : <>
      <Quotes quotes={quotes} onChange={(left) => { quoteRemoval.remove(left); field.current?.focus(); }} />
      <textarea ref={field} className="qt-field" rows={1} autoFocus dir="auto" aria-label="Task" placeholder="What should be done?" value={text} readOnly={busy || dictation.active}
        onChange={(event) => setMessage(head + event.target.value)}
        onKeyDown={quoteRemoval.onKey} />
      {files.length ? <ul className="qt-files" aria-label="Attached files">{files.map((file) => <li key={file.path}>
        {file.thumbnail ? <img src={file.thumbnail} alt="" /> : <FileIcon size={14} />}<span title={file.path}>{shortName(file.name)}</span>
        <button type="button" className="icon-btn" aria-label={`Remove ${file.name}`} onClick={() => setFiles(files.filter((item) => item !== file))}><XIcon size={11} /></button>
      </li>)}</ul> : null}
      {problem ? <p className="qt-problem" role="alert">{problem}</p> : null}
      {dictation.state.phase === "error" || dictation.state.phase === "discarded" ? <DictationNote state={dictation.state} api={api} onPutBack={dictation.putBack} onDismiss={dictation.dismiss} /> : null}
      <footer className="qt-foot">
        {dictation.state.phase === "starting" || dictation.state.phase === "listening" || dictation.state.phase === "finishing"
          ? <DictationRow state={dictation.state} level={dictation.level} onCancel={dictation.cancel} onFinish={dictation.finish} />
          : place ? <>
            <Pick label="Project" icon={<FolderIcon size={14} />} value={place.id} options={model!.projects} onPick={(id) => { setProject(id); setAgent(undefined); }} />
            <Pick label="Agent" icon={<AgentGlyph id={agentId} name={nameOf(agentId)} size={14} />} value={agentId} options={model!.agents} onPick={setAgent} />
            <span className="qt-gap" />
            <DictationButton onStart={dictation.toggle} />
            <button type="button" className="send-btn" aria-label="Start" title="Start · Return. With ⌘, it opens in Capsule too." aria-busy={busy} disabled={busy || !text.trim() && !quotes.length && !files.length} onClick={() => void start(false)}><ArrowUpIcon size={15} /></button>
          </> : <p>Open a folder in Capsule first. Tasks run in a project.</p>}
      </footer>
    </>}
  </main>;
}
