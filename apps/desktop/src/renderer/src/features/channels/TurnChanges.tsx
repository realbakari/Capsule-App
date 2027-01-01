import { useEffect, useState } from "react";
import type { Channel, TeamMember, TurnDiffResult } from "@capsule/shared";
import { useWorkspace } from "../../lib/workspace";
import { DiffIcon } from "../shell/icons";
import { LineCounts } from "../shell/LineCounts";
import { useOpenMember } from "./Channels";

/** What the turn behind a message changed, once it has ended. It leads to that turn in Review. */
export function TurnChanges({ runId, member, busy }: { runId: string; member: TeamMember; busy: boolean }) {
  const { api } = useWorkspace();
  const open = useOpenMember();
  const [files, setFiles] = useState<TurnDiffResult["files"]>([]);
  useEffect(() => {
    let current = true;
    // A turn that saved nothing has no changes to show, which is not an error to report here.
    void api.turnDiff(runId, { summaryOnly: true }).then((diff) => { if (current) setFiles(diff.available === false ? [] : diff.files); }, () => undefined);
    return () => { current = false; };
  }, [api, runId, busy]);
  if (!files.length) return null;
  const sum = (count: "added" | "removed") => files.reduce((total, file) => total + (file[count] ?? 0), 0);
  const names = files.slice(0, 6).map((file) => file.path);
  return <button type="button" className="channel-changes" title={[...names, ...(files.length > names.length ? [`and ${files.length - names.length} more`] : [])].join("\n")} onClick={() => open(member, { kind: "turn", runId })}>
    <DiffIcon size={13} /><span>{files.length === 1 ? files[0]!.path.split("/").at(-1) : `${files.length} files`}</span><LineCounts added={sum("added")} removed={sum("removed")} />
  </button>;
}

/** The changes of the turn a message was written in, if its author is still here. */
export function changesOf(message: { from: string; runId?: string }, channel: Channel): { member: TeamMember; runId: string } | undefined {
  const member = channel.members.find((item) => item.name === message.from);
  return member && message.runId ? { member, runId: message.runId } : undefined;
}
