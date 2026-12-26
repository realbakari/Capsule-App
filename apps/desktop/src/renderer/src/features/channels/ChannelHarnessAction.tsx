import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ChannelHarnessJob, ChannelMessage, HarnessId } from "@capsule/shared";
import { useWorkspace } from "../../lib/workspace";
import { formatUserError } from "../../lib/errors";
import { TerminalIcon, XIcon } from "../shell/icons";
import { harnessDisplayName } from "../../lib/harness";
import { channelJobStatus, useChannelJob } from "./ChannelJobs";

export function ChannelHarnessAction({ channelId, message, statusOnly = false }: { channelId: string; message: ChannelMessage; statusOnly?: boolean }) {
  const [open, setOpen] = useState(false);
  const { api } = useWorkspace();
  const job = useChannelJob(message.id);
  if (!api.isDesktop) return null;
  if (statusOnly && !job) return null;
  return <><button type="button" className={statusOnly ? "channel-job-status" : "icon-btn"} aria-label={statusOnly && job ? `Open agent reply: ${channelJobStatus(job)}` : "Run with Capsule"} title="Run with Capsule" onClick={() => setOpen(true)}><TerminalIcon size={15} />{statusOnly && job && <span>{job.status === "completed" && job.publication === "unshared" ? "Reply ready to review" : job.publication === "shared" ? "Reply shared" : channelJobStatus(job)}</span>}</button>
    {open && <ChannelHarnessDialog channelId={channelId} message={message} close={() => setOpen(false)} />}</>;
}

function ChannelHarnessDialog({ channelId, message, close }: { channelId: string; message: ChannelMessage; close: () => void }) {
  const { api, projects, harnesses, projectId: selectedProject, setProjectId, setView, refresh } = useWorkspace();
  const [projectId, setProject] = useState(selectedProject ?? projects[0]?.id ?? "");
  const [harnessId, setHarness] = useState<HarnessId | "">("");
  const [job, setJob] = useState<ChannelHarnessJob>();
  const [reply, setReply] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  /* Kept apart from an action's error, which the next successful poll must not clear. */
  const [pollError, setPollError] = useState<string>();
  const dialog = useRef<HTMLDialogElement>(null);
  const alive = useRef(true);
  const submitting = useRef(false);
  const actionRevision = useRef(0);
  const edited = useRef(false);
  useEffect(() => {
    alive.current = true;
    const prior = document.activeElement as HTMLElement | null;
    dialog.current?.showModal();
    return () => { alive.current = false; if (prior?.isConnected) prior.focus(); };
  }, []);
  useEffect(() => {
    let active = true; let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      const revision = actionRevision.current;
      try {
        const jobs = await api.listChannelHarnessJobs(channelId, message.id);
        if (active && !submitting.current && revision === actionRevision.current) {
          const current = jobs[0]; setJob(current); setLoaded(true); setPollError(undefined);
          if (current?.result && !edited.current) setReply(current.result);
        }
      } catch (reason) { if (active && !submitting.current && revision === actionRevision.current) { setLoaded(true); setPollError(formatUserError(reason)); } }
      finally { if (active) timer = setTimeout(poll, 1500); }
    }
    void poll(); return () => { active = false; clearTimeout(timer); };
  }, [api, channelId, message.id]);
  async function perform(action: () => Promise<void>) {
    if (submitting.current) return;
    actionRevision.current++;
    submitting.current = true; setBusy(true); setError(undefined);
    try { await action(); } catch (reason) { if (alive.current) setError(formatUserError(reason)); }
    finally { submitting.current = false; if (alive.current) setBusy(false); }
  }
  const running = job && ["starting", "queued", "running", "waiting", "approval_required"].includes(job.status);
  return createPortal(<dialog className="channel-harness-dialog" ref={dialog} aria-label="Run with Capsule" onCancel={close}>
    <header><h2>Run with Capsule</h2><button type="button" className="icon-btn" aria-label="Close channel run" onClick={close}><XIcon size={18} /></button></header>
    <p className="channels-hint">Ask an agent about this message. Review the reply before sharing it.</p>
    <blockquote>{message.content.slice(0, 800)}{message.content.length > 800 ? "…" : ""}</blockquote>
    {!loaded ? <p role="status">Checking for an earlier reply…</p> : !job ? <form className="channel-form" onSubmit={(event) => {
      event.preventDefault(); if (!harnessId || !projectId) return;
      void perform(async () => {
        const next = await api.runChannelHarness({ channelId, messageId: message.id, rootId: message.rootId, projectId, harnessId });
        if (alive.current) { setJob(next); if (next.result) setReply(next.result); }
      });
    }}>
      <label>Project<select required value={projectId} disabled={busy} onChange={(event) => setProject(event.target.value)}><option value="">Choose a project</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select></label>
      <label>Agent<select required value={harnessId} disabled={busy} onChange={(event) => setHarness(event.target.value as HarnessId)}><option value="">Choose an agent</option>{harnesses.map((harness) => <option key={harness.id} value={harness.id}>{harness.name}</option>)}</select></label>
      <details className="channel-run-permissions"><summary>Ask · Project folder</summary><p className="channels-hint">Runs on this computer in a new conversation, in the project folder, asking before risky steps. Agents Capsule starts itself bring their requests to the conversation; agents on the Gateway refuse any step that would need your approval. Other channel members cannot start it.</p></details>
      <button className="primary" disabled={busy || !projectId || !harnessId}>{busy ? "Starting…" : "Run selected message"}</button>
    </form> : <section className="channel-run-result">
      <p role="status"><strong>{harnessDisplayName(harnesses, job.harnessId)}</strong> · {channelJobStatus(job)}{job.publication === "shared" ? " · Reply shared" : ""}</p>
      {job.sessionId && <button className="ghost" disabled={busy} onClick={() => void perform(async () => { await refresh(); if (alive.current) { setProjectId(job.projectId, job.sessionId); setView("chat"); close(); } })}>Open conversation{job.status === "approval_required" ? " to approve" : ""}</button>}
      {running && job.runId && <button className="ghost" disabled={busy} onClick={() => void perform(async () => { await api.stopRun(job.runId!); })}>Stop</button>}
      {job.error && <p role="alert" className="channels-error">{job.error}</p>}
      {["failed", "cancelled"].includes(job.status) && job.publication === "unshared" && <button className="ghost" disabled={busy} onClick={() => void perform(async () => {
        const next = await api.runChannelHarness({ channelId, messageId: message.id, rootId: message.rootId, projectId: job.projectId, harnessId: job.harnessId, retryOf: job.id });
        if (alive.current) { edited.current = false; setReply(""); setJob(next); }
      })}>Retry with {harnessDisplayName(harnesses, job.harnessId)}</button>}
      {job.status === "completed" && <>
        <label>Reply preview<textarea aria-label="Agent reply" rows={8} value={reply} disabled={job.publication !== "unshared" || busy} onChange={(event) => { edited.current = true; setReply(event.target.value); }} /></label>
        <p className="channels-hint">Sharing publishes this text to the channel thread as your connected identity, labelled with the agent's name. Review it for private project information.</p>
        <button className="primary" disabled={busy || job.publication !== "unshared" || !reply.trim() || reply.length > 15800} onClick={() => void perform(async () => {
          const next = await api.shareChannelHarnessReply(job.id, reply); if (alive.current) setJob(next);
        })}>{job.publication === "shared" ? "Reply shared" : "Share reply to thread"}</button>
        {reply.length > 15800 && <p role="alert" className="channels-error">Shorten this reply to 15,800 characters before sharing.</p>}
        {job.publication === "uncertain" && <p role="alert" className="channels-error">Delivery is uncertain. Check the thread before manually posting again.</p>}
      </>}
    </section>}
    {(error ?? pollError) && <p role="alert" className="channels-error">{error ?? pollError}</p>}
  </dialog>, document.body);
}
