import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { PULL_REQUEST_TITLE_LIMIT, type PullRequestStart } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { useGitWriter } from "../../lib/git-writing";
import { onDefaultBranch, plural, suggestBranch } from "../../lib/git-plan";
import { useModalFocus } from "../../lib/modal-focus";
import { KeptMap } from "../../lib/kept-map";
import { useWorkspace } from "../../lib/workspace";
import { SecretNotice } from "../conversation/ComposerNotices";
import { GitCancel } from "../shell/GitCancel";
import { MenuSelect } from "../shell/MenuSelect";
import { WriteButton, WriteNote } from "./GitWriting";

interface Words { title: string; body: string }
/** Words the person has changed, one per folder and branch, so closing the form does not lose them. */
const kept = new KeptMap<Words>("capsule.pullRequestDrafts", 40, (value): value is Words =>
  typeof (value as Words | null)?.title === "string" && typeof (value as Words).body === "string");
const join = ({ title, body }: Words) => body ? `${title}\n\n${body}` : title;
const split = (text: string): Words => { const at = text.indexOf("\n"); return at < 0 ? { title: text, body: "" } : { title: text.slice(0, at), body: text.slice(at).trim() }; };

/** Rendered once for the window; open while something asked for a pull request. */
export function NewPullRequest() {
  const { pullRequestForm, setPullRequestForm, git, project, session } = useWorkspace();
  /* Opening from the default branch makes a new branch first. The form that asked for it stays, with its words and its answer. */
  const held = useRef<{ folder: string; key: string }>(undefined);
  if (!pullRequestForm || !git?.isRepo) { held.current = undefined; return null; }
  const folder = session?.workingDirectory ?? project?.workingDirectory ?? "";
  const place = `${folder}:${git.branch ?? ""}`;
  return <PullRequestForm key={held.current?.folder === folder ? held.current.key : place} place={place} hold={(on) => { held.current = on ? { folder, key: place } : undefined; }} suggested={pullRequestForm.title} onClose={() => setPullRequestForm(undefined)} />;
}

function PullRequestForm({ place, hold, suggested, onClose }: { place: string; hold: (on: boolean) => void; suggested?: string; onClose: () => void }) {
  const { api, git, projectId, session, settings, gitCreateBranch, gitCreatePullRequest, gitFailure } = useWorkspace();
  const dialog = useRef<HTMLDivElement>(null);
  const [start, setStart] = useState<PullRequestStart>();
  const [base, setBase] = useState<string>();
  /* The words last filled in from the commits: a new base may replace them while they are still as they were. */
  const filled = useRef<Words>(undefined);
  const [words, setWords] = useState<Words>(() => kept.get(place) ?? { title: "", body: "" });
  const [draft, setDraft] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const sessionId = session?.id;
  /* Where the words are kept. It follows `place` when opening moves to a new branch. */
  const keptAt = useRef(place);
  const change = (next: Words) => { setWords(next); kept.set(place, next.title.trim() || next.body.trim() ? next : undefined); };
  const text = join(words);
  const writer = useGitWriter(`pull-request:${place}`, { request: { kind: "pull-request", ...(start?.base ? { base: start.base } : {}) }, text, apply: (value) => change(split(value)), asText: join });
  const close = () => { if (busy) return; writer.stop(); onClose(); };
  useModalFocus(dialog, true, close, "[data-title]");

  useEffect(() => {
    let current = true;
    // After a move, an error here is the answer to the request still under way.
    if (keptAt.current === place) setError(undefined);
    api.pullRequestStart(projectId!, sessionId, base).then((value: PullRequestStart) => {
      if (!current) return;
      setStart(value);
      setDraft((chosen) => chosen ?? value.draft);
      const next = { title: suggested?.trim().split(/\r?\n/)[0] || value.title, body: value.body };
      setWords((now) => {
        const untouched = !now.title && !now.body || now.title === filled.current?.title && now.body === filled.current.body;
        if (untouched) filled.current = next;
        return untouched ? next : now;
      });
    }, (failure: unknown) => { if (current) setError(formatUserError(failure)); });
    return () => { current = false; };
  }, [api, projectId, sessionId, suggested, base, place]);
  useEffect(() => {
    if (keptAt.current === place) return;
    const mine = kept.get(keptAt.current);
    kept.set(keptAt.current, undefined);
    if (mine) kept.set(place, mine);
    keptAt.current = place;
  }, [place]);

  const title = words.title.trim();
  const uncommitted = git?.changed ?? 0;
  const moving = git && onDefaultBranch(git)
    ? suggestBranch(settings?.branchPrefix, title || session?.title, [...git.branches, ...(git.remoteBranches ?? []).map((ref) => ref.slice(ref.indexOf("/") + 1))]) : undefined;
  const empty = start?.commits === 0;
  const reason = empty ? `Nothing here is new to ${start.base ?? "the base branch"}. Commit first.` : !start ? "Reading this branch…" : !title ? "Give it a title first." : undefined;

  async function open() {
    if (reason || busy || writer.busy) return;
    setBusy(true);
    setError(undefined);
    if (moving) hold(true);
    const moved = !moving || await gitCreateBranch(moving);
    if (!moved) hold(false);
    const ok = moved && await gitCreatePullRequest({ title, body: words.body.trim(), draft: Boolean(draft), exact: true, ...(start?.base ? { base: start.base } : {}) });
    setBusy(false);
    if (!ok) { setError(gitFailure() ?? "The pull request was not opened. What you wrote is kept."); return; }
    kept.set(keptAt.current, undefined);
    onClose();
  }

  return createPortal(
    <div className="palette-backdrop center" onClick={close}>
      <div className="dialog new-pull-request" ref={dialog} role="dialog" aria-modal="true" aria-labelledby="new-pull-request-title" tabIndex={-1} onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void open(); } }}>
        <header>
          <div>
            <h3 id="new-pull-request-title">New pull request</h3>
            <div className="new-pull-request-way">{moving ?? git?.branch ?? start?.head}{start?.base ? " into " : ""}{start?.base ? (start.bases?.length ?? 0) > 1
              ? <MenuSelect value={start.base} options={start.bases!.map((name) => ({ id: name, label: name }))} onChange={setBase} ariaLabel="Branch to merge into"
                unavailableReason={busy || writer.busy ? "Wait until this finishes." : undefined}
                search={start.bases!.length > 8 ? { label: "Filter branches", placeholder: "Search branches", empty: "No branch matches." } : undefined} />
              : start.base : ""}{start?.commits ? `, ${plural(start.commits, "commit").replace(" ", "\u00a0")}` : ""}</div>
          </div>
          <WriteButton labelled writer={writer} what="the title and description" disabled={busy || !start || empty} />
        </header>
        <label className="field-label">Title
          <input className="field" type="text" data-title maxLength={PULL_REQUEST_TITLE_LIMIT} value={words.title} disabled={busy} readOnly={writer.busy} onChange={(event) => change({ ...words, title: event.target.value })} />
        </label>
        <label className="field-label">Description
          <textarea className="field" value={words.body} disabled={busy} readOnly={writer.busy} onChange={(event) => change({ ...words, body: event.target.value })} />
        </label>
        <WriteNote writer={writer} text={text} />
        <SecretNotice draft={text} place="the pull request" onReplace={(value) => change(split(value))} />
        {moving && !empty ? <p className="new-pull-request-note">{git!.branch} is the default branch, so this gets a new branch of its own.</p> : null}
        {uncommitted && !empty ? <p className="new-pull-request-note">{plural(uncommitted, "changed file")} {uncommitted === 1 ? "isn’t" : "aren’t"} committed, so {uncommitted === 1 ? "it stays" : "they stay"} out.</p> : null}
        {empty ? <p className="new-pull-request-note">{reason}</p> : null}
        {error ? <p role="alert">{error}</p> : null}
        <div className="actions">
          <label className="new-pull-request-draft"><input type="checkbox" checked={Boolean(draft)} disabled={busy} onChange={(event) => setDraft(event.target.checked)} />Draft</label>
          {busy ? <GitCancel className="ghost" /> : <button className="ghost" type="button" onClick={close}>Cancel</button>}
          <button className="send" type="button" disabled={Boolean(reason) || busy || writer.busy} title={reason ?? "Pushes this branch and opens it on GitHub"} onClick={() => void open()}>
            {busy ? "Opening…" : "Open pull request"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
