import type { GitCommitScope } from "@capsule/shared";
import { setCommitMessage, useCommitMessage } from "../../lib/commit-draft";
import { useGitWriter, type GitWriterControls } from "../../lib/git-writing";
import { SparkIcon, StopIcon } from "../shell/icons";
import "./git-writing.css";

/** The writer for a folder's commit message; Review and the header's commit menu share it as they share the message. */
export function useCommitWriter(folder: string, scope: GitCommitScope | undefined): GitWriterControls {
  return useGitWriter(`commit:${folder}`, {
    request: scope && { kind: "commit", scope }, text: useCommitMessage(folder), apply: (text) => setCommitMessage(folder, text),
    asText: ({ title, body }) => body ? `${title}\n\n${body}` : title,
  });
}

/** Asks an agent to write what goes in the box beside it. The same button stops it. */
export function WriteButton({ writer, what, disabledReason, disabled, labelled = false }: {
  writer: GitWriterControls;
  what: string;
  disabledReason?: string;
  disabled?: boolean;
  labelled?: boolean;
}) {
  if (!writer.name) return null;
  const label = writer.busy ? "Stop writing" : `Write ${what} with ${writer.name}`;
  return <button type="button" className={`git-write${labelled ? " labelled" : ""}`} aria-label={label}
    title={writer.busy ? label : disabledReason ?? `${label}. It reads these changes and uses what you've typed as notes.`}
    disabled={!writer.busy && (disabled || Boolean(disabledReason))} onClick={writer.busy ? writer.stop : writer.write}>
    {writer.busy ? <StopIcon size={13} /> : <SparkIcon size={14} />}
    {labelled ? <span>{writer.busy ? "Stop" : `Write with ${writer.name}`}</span> : null}
  </button>;
}

/** What the agent is doing or did. Nothing once the person has changed the words. */
export function WriteNote({ writer, text }: { writer: GitWriterControls; text: string }) {
  if (writer.error) return <p className="git-write-note" role="alert">{writer.error}</p>;
  if (writer.busy) return <p className="git-write-note" role="status">{writer.writer} is reading the changes…</p>;
  if (writer.written === undefined || writer.written !== text) return null;
  return <p className="git-write-note" role="status">
    <span>{writer.mock ? "Sample text. No agent wrote this." : `Written by ${writer.writer}. Check it says what you mean.`}</span>
    <button type="button" onClick={writer.undo}>Undo</button>
  </p>;
}
