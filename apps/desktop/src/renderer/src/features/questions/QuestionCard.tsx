import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type KeyboardEvent, type ReactNode } from "react";
import { MAX_ANSWER_FILES, type AgentQuestion, type AgentQuestionAnswers, type AgentQuestionFiles, type ApprovalRequest, type MessageAttachment } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { pictureFileAsPng } from "../../lib/picture-export";
import { harnessDisplayName } from "../../lib/harness";
import { nobodyIsListening } from "../../lib/type-to-composer";
import { useWorkspace } from "../../lib/workspace";
import { QUIET_MS } from "../harness/use-arrival-guard";
import { FileIcon, PaperclipIcon, XIcon } from "../shell/icons";
import { dropQuestionProgress, keepQuestionProgress, pruneQuestionProgress, questionProgress, type QuestionDraft as Draft } from "./drafts";
import "./questions.css";

/** Agents write file and command names between backticks; show them as code, and everything else as written. */
function InlineCode({ text }: { text: string }) {
  return <>{text.split(/(`[^`\n]+`)/).map((part, index) => part.length > 2 && part.startsWith("`") && part.endsWith("`")
    ? <code key={index} dir="ltr">{part.slice(1, -1)}</code> : part)}</>;
}

export function answersFromDrafts(questions: readonly AgentQuestion[], drafts: Record<string, Draft>): AgentQuestionAnswers {
  return Object.fromEntries(questions.map((question) => {
    const draft = drafts[question.id] ?? { picked: [], other: "" };
    const other = draft.other.trim();
    /* On a single choice, typing unpicks and picking keeps the text, so a pick means it came last. */
    const values = question.multiSelect || !draft.picked.length ? [...draft.picked, ...(other ? [other] : [])] : draft.picked.slice(0, 1);
    return [question.id, values];
  }));
}

/** The files to send with the answers, without the previews that only this window needs. */
export function filesFromDrafts(questions: readonly AgentQuestion[], drafts: Record<string, Draft>): AgentQuestionFiles {
  return Object.fromEntries(questions.flatMap((question) => {
    const files = drafts[question.id]?.files ?? [];
    return files.length ? [[question.id, files.map(({ thumbnail: _thumbnail, ...file }) => file)]] : [];
  }));
}

/** An agent that takes only its own choices has nowhere to read a file from, and a secret is never written down. */
const takesFiles = (question: AgentQuestion) => question.allowOther && !question.secret;

function isAnswered(draft: Draft | undefined): boolean {
  return Boolean(draft && (draft.picked.length > 0 || draft.other.trim() || draft.files?.length));
}

/**
 * An agent's question, answered with its own choices. One question at a time
 * with progress when there are several; number keys pick, Enter moves on.
 * Unsent answers outlive the card, so give each request its own key.
 * A single choice and typed text replace each other, but the text stays in
 * its field; clicking it, or Enter in it, answers with it again. Files go with either,
 * or answer on their own. "Don't answer" lets the
 * agent carry on with its own judgement.
 */
export function QuestionCard({ approval, sessionId, asker, about }: { approval: ApprovalRequest; sessionId?: string; asker?: string; about?: ReactNode }) {
  const { api, approvals, harnesses, openPath, session } = useWorkspace();
  const questions = useMemo(() => approval.details?.questions ?? [], [approval.details?.questions]);
  const [index, setIndex] = useState(() => questionProgress(approval.id).index);
  const [drafts, setDrafts] = useState(() => questionProgress(approval.id).drafts);
  const sent = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [preparing, setPreparing] = useState(0);
  const latest = useRef(drafts);
  latest.current = drafts;
  const card = useRef<HTMLFormElement>(null);
  const readOnly = api.isDesktop === false && api.remoteMode !== "control";
  const question = questions[index];

  useEffect(() => { pruneQuestionProgress([approval.id, ...approvals.map((item) => item.id)]); }, [approval.id, approvals]);
  useEffect(() => { if (!sent.current) keepQuestionProgress(approval.id, { index, drafts }); }, [approval.id, index, drafts]);
  /* The draft keeps its focus when a question arrives, but moving between questions keeps the keyboard here. */
  const placed = useRef(false);
  useEffect(() => {
    if (placed.current) card.current?.querySelector<HTMLElement>("[data-option], input, textarea")?.focus({ preventScroll: true });
    placed.current = true;
  }, [index]);
  /*
   * The numbers on the choices also work from an empty message box, or with no
   * control focused. A number inside a message stays text, and so does one typed
   * as the question appears. With several questions waiting, the first has the keys.
   */
  const pickNumber = useRef<(key: string) => boolean>(() => false);
  const shownAt = useRef(0);
  useLayoutEffect(() => { shownAt.current = performance.now(); }, [index]);
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.metaKey || event.ctrlKey || event.altKey || !/^[1-9]$/.test(event.key)) return;
      const { target } = event, own = card.current;
      if (!own?.getClientRects().length || own.closest(".side-chat") || (target instanceof Node && own.contains(target))) return;
      if (performance.now() - shownAt.current < QUIET_MS || document.querySelector(".question-card") !== own) return;
      const emptyMessage = target instanceof HTMLTextAreaElement && target.classList.contains("composer-field") && !target.value
        && !target.closest(".composer-dock")?.querySelector(".quote-block");
      if ((emptyMessage || nobodyIsListening(target)) && pickNumber.current(event.key)) event.preventDefault();
    };
    // Ahead of the message box, which would otherwise take the character.
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  if (!question) return null;

  const draft = drafts[question.id] ?? { picked: [], other: "" };
  const last = index === questions.length - 1;
  /* Functional, so two quick key presses each see the other's choice. */
  const update = (change: (draft: Draft) => Partial<Draft>) => {
    setError(undefined);
    setDrafts((current) => {
      const before = current[question.id] ?? { picked: [], other: "" };
      return { ...current, [question.id]: { ...before, ...change(before) } };
    });
  };
  /* Typed, then a choice was picked instead. */
  const setAside = !question.multiSelect && draft.picked.length > 0 && Boolean(draft.other.trim());
  const answerWithTyped = () => { if (setAside) update(() => ({ picked: [] })); };
  const toggle = (label: string) => {
    if (question.multiSelect) update((before) => ({ picked: before.picked.includes(label) ? before.picked.filter((item) => item !== label) : [...before.picked, label] }));
    else update(() => ({ picked: [label] }));
  };

  pickNumber.current = (key) => {
    const option = question.options[Number(key) - 1];
    if (!option || busy || readOnly) return false;
    toggle(option.label);
    card.current?.querySelectorAll<HTMLElement>("[data-option]")[Number(key) - 1]?.focus({ preventScroll: true });
    return true;
  };

  /* Attaching. The question is named, since moving on while a file is read must not hand it to the next one. */
  const attachable = takesFiles(question) && api.isDesktop !== false && !readOnly && !busy;
  async function attach(id: string, paths: () => Promise<string[] | undefined>) {
    setError(undefined);
    setPreparing((count) => count + 1);
    try {
      const chosen = [...new Set(await paths() ?? [])];
      if (!chosen.length) return;
      const files = await api.validateAttachments(chosen.map((path) => ({ name: path.split(/[\\/]/).pop() || path, path }))) as MessageAttachment[];
      const added = (current: Record<string, Draft>) => files.filter((file) => !current[id]?.files?.some((item) => item.path === file.path));
      const room = (current: Record<string, Draft>) => MAX_ANSWER_FILES - Object.values(current).reduce((total, item) => total + (item.files?.length ?? 0), 0);
      if (added(latest.current).length > room(latest.current)) { setError(`An answer can carry up to ${MAX_ANSWER_FILES} files.`); return; }
      setDrafts((current) => {
        const before = current[id] ?? { picked: [], other: "" };
        return { ...current, [id]: { ...before, files: [...before.files ?? [], ...added(current)].slice(0, MAX_ANSWER_FILES) } };
      });
    } catch (failure) { setError(formatUserError(failure)); }
    finally { setPreparing((count) => count - 1); }
  }
  /** Files and pictures from a paste or a drop. False when there is only text, which is left to the field. */
  const take = (data: DataTransfer, pasted: boolean): boolean => {
    if (!attachable) return false;
    const files = Array.from(data.files);
    const paths = files.map((file) => api.getPathForFile(file)).filter(Boolean);
    if (paths.length) { void attach(question.id, async () => paths); return true; }
    const picture = files.find((file) => file.type.startsWith("image/"));
    if (!picture || data.getData("text/plain").trim()) return false;
    // A picture with no file behind it: its own bytes, or for a paste the clipboard, which converts other formats.
    void attach(question.id, async () => {
      const saved = pasted && picture.type !== "image/png" ? await api.saveClipboardImage() as string | undefined : undefined;
      return [saved ?? await api.saveImageAttachment(await pictureFileAsPng(picture))];
    });
    return true;
  };

  /* The card leaves when the workspace hears the answer, so success keeps it locked. */
  async function send(answer: () => Promise<unknown>) {
    if (sent.current || readOnly) return;
    sent.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await answer();
      dropQuestionProgress(approval.id);
    } catch (failure) {
      sent.current = false;
      setBusy(false);
      setError(formatUserError(failure));
    }
  }
  const submit = () => {
    const missing = questions.findIndex((item) => !isAnswered(drafts[item.id]));
    if (missing >= 0) { setIndex(missing); setError("Answer this question to continue."); return; }
    const files = filesFromDrafts(questions, drafts);
    void send(() => api.answerAgentQuestion(approval.id, answersFromDrafts(questions, drafts),
      Object.keys(files).length ? { sessionId: sessionId ?? approval.sessionId ?? session?.id ?? "", files } : undefined));
  };
  const advance = () => {
    if (preparing) return;
    if (!isAnswered(draft)) { setError(question.options.length ? "Choose an answer, or type one." : "Type an answer."); return; }
    if (last) submit();
    else { setError(undefined); setIndex(index + 1); }
  };
  const decline = () => void send(() => api.resolveApproval(approval.id, "denied"));

  const own = {
    className: `question-other${setAside ? " is-set-aside" : ""}`,
    autoComplete: "off",
    dir: "auto" as const,
    placeholder: question.options.length > 0 ? "Or type your own answer" : question.secret ? "Type the answer; it is not saved in the conversation" : "Type your answer",
    "aria-label": question.options.length > 0 ? "Your own answer" : "Answer",
    value: draft.other,
    disabled: readOnly || busy,
    onClick: answerWithTyped,
    /* Enter answers, as in the message box; Shift+Enter starts a line. */
    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
      if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return;
      event.preventDefault();
      if (setAside) answerWithTyped();
      else if (!event.repeat) advance();
    },
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const other = event.target.value;
      update((before) => question.multiSelect ? { other } : { other, picked: other.trim() ? [] : before.picked });
    },
  };

  return (
    <form
      ref={card}
      data-request
      tabIndex={-1}
      className="question-card"
      aria-labelledby={`question-${approval.id}`}
      onSubmit={(event) => { event.preventDefault(); advance(); }}
      onPaste={(event) => { if (take(event.clipboardData, true)) event.preventDefault(); }}
      onDragOver={(event) => { if (attachable && event.dataTransfer.types.includes("Files")) { event.preventDefault(); event.stopPropagation(); } }}
      onDrop={(event) => { if (take(event.dataTransfer, false)) { event.preventDefault(); event.stopPropagation(); } }}
      onKeyDown={(event) => {
        if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement || event.metaKey || event.ctrlKey || event.altKey || busy || readOnly) return;
        const options = Array.from(card.current?.querySelectorAll<HTMLElement>("[data-option]") ?? []);
        if (event.key === "Enter") {
          /* Enter continues with what is picked; on a different single choice it picks that one. Space always picks. */
          const at = options.indexOf(event.target as HTMLElement);
          if (at < 0 || !isAnswered(draft)) return;
          if (!question.multiSelect && !draft.picked.includes(question.options[at]!.label)) return;
          event.preventDefault();
          if (!event.repeat) advance();
          return;
        }
        const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
        if (step) {
          /* Moves without picking, so looking at a choice never answers with it. */
          const at = options.indexOf(event.target as HTMLElement);
          const next = options[at < 0 ? (step === 1 ? 0 : options.length - 1) : at + step];
          if (next) { event.preventDefault(); next.focus({ preventScroll: true }); next.scrollIntoView({ block: "nearest" }); }
          return;
        }
        if (pickNumber.current(event.key)) event.preventDefault();
      }}
    >
      <header className="question-head">
        <span className="question-kicker">{asker ?? harnessDisplayName(harnesses, approval.agentName, "The agent")} asks{about}</span>
        {questions.length > 1 && <span className="question-progress">Question {index + 1} of {questions.length}</span>}
      </header>
      {question.header && <span className="question-tag">{question.header}</span>}
      <h3 id={`question-${approval.id}`} className="question-text" dir="auto"><InlineCode text={question.question} /></h3>
      {question.options.length > 0 && (
        <div className="question-options" role={question.multiSelect ? "group" : "radiogroup"} aria-labelledby={`question-${approval.id}`}>
          {question.options.map((option, optionIndex) => {
            const selected = draft.picked.includes(option.label);
            return (
              <button
                key={option.label}
                type="button"
                data-option
                role={question.multiSelect ? "checkbox" : "radio"}
                aria-checked={selected}
                className={`question-option${selected ? " selected" : ""}`}
                disabled={readOnly || busy}
                onClick={() => toggle(option.label)}
              >
                <kbd aria-hidden>{optionIndex + 1}</kbd>
                <span className="question-option-text">
                  <span className="question-option-label" dir="auto">{option.label}</span>
                  {option.description && <span className="question-option-description" dir="auto"><InlineCode text={option.description} /></span>}
                </span>
                <span className={`question-mark ${question.multiSelect ? "check" : "radio"}`} aria-hidden />
              </button>
            );
          })}
        </div>
      )}
      {question.allowOther && <div className="question-own">
        {/* A secret stays one hidden line. Anything else can be pasted code or several lines. */}
        {question.secret ? <input {...own} type="password" spellCheck={false} />
          : <textarea {...own} className={`field ${own.className}`} rows={1} />}
        {takesFiles(question) && api.isDesktop !== false && !readOnly && <button type="button" className="icon-btn" title="Attach files to this answer, or paste a screenshot" aria-label="Attach files to this answer" disabled={busy}
          onClick={() => void attach(question.id, () => api.pickFiles() as Promise<string[] | undefined>)}><PaperclipIcon size={14} /></button>}
      </div>}
      {Boolean(draft.files?.length) && <div className="composer-attachments question-files" aria-label="Files with this answer">
        {draft.files!.map((file) => <span key={file.path} title={file.path} className={`composer-attachment${file.thumbnail ? " composer-attachment--image" : ""}`}>
          {file.thumbnail
            ? <button type="button" className="composer-attachment-open" aria-label={`Open ${file.name}`} title={`Open ${file.name}`} onClick={() => void openPath(file.path)}><img className="composer-attachment-thumb" src={file.thumbnail} alt="" /></button>
            : <><FileIcon size={12} /><span>{file.name}</span></>}
          <button type="button" aria-label={`Remove ${file.name}`} disabled={busy} onClick={() => update((before) => ({ files: before.files?.filter((item) => item.path !== file.path) }))}><XIcon size={10} /></button>
        </span>)}
      </div>}
      {error && <p className="question-error" role="alert">{error}</p>}
      <div className="question-actions">
        <button type="button" className="ghost question-decline" disabled={readOnly || busy} onClick={decline} title="The agent continues with its own judgement">Don’t answer</button>
        {index > 0 && <button type="button" className="ghost" disabled={busy} onClick={() => { setError(undefined); setIndex(index - 1); }}>Back</button>}
        <button type="submit" className="send" disabled={readOnly || busy || preparing > 0}>{busy ? "Sending…" : preparing ? "Attaching…" : last ? "Send answer" : "Next"}</button>
      </div>
      {readOnly && <p className="question-note">Answering needs conversation control. This device can only read.</p>}
    </form>
  );
}
