import { useEffect, useState } from "react";
import { sanitizeUntrusted, type Channel, type TaskCheck, type TaskReport, type TeamMemberState, type TeamMessage } from "@capsule/shared";
import { useWorkspace } from "../../lib/workspace";
import { ChevronDownIcon } from "../shell/icons";
import { LineCounts } from "../shell/LineCounts";
import { isBusyMember } from "../teams/TeamPane";
import { TaskCheck as Tick, taskState } from "./ChannelMessage";
import { useChannels, useOpenMember } from "./Channels";

const RESULT: Record<TaskCheck["result"], string> = { passed: "Passed", failed: "Failed", unknown: "No result", none: "Ran no tests" };
/** What needs the person comes first: a failure, then what proves nothing, then what passed. */
const weight = ({ result, stale }: TaskCheck) => result === "failed" ? 0 : result !== "passed" || stale ? 1 : 2;
const list = new Intl.ListFormat("en", { type: "conjunction" });
const files = (count: number) => count === 1 ? "1 file" : `${count.toLocaleString("en")} files`;
/** More passed checks than this are counted, and named only when asked for. */
const PASSED_SHOWN = 3;

/** What to write to a task's owner when it is sent back: the checks that failed, or else the ones to run again. */
function whatIsMissing(checks: readonly TaskCheck[]): string {
  const name = (wanted: TaskCheck[]) => list.format(wanted.slice(0, 3).map(({ command }) => `\`${sanitizeUntrusted(command, { singleLine: true, maxChars: 160 })}\``));
  const failed = checks.filter((check) => check.result === "failed"), stale = checks.filter((check) => check.stale);
  return failed.length ? `${name(failed)} failed.` : stale.length ? `Run ${name(stale)} again. Files have changed since.` : "";
}

/**
 * A message's task. Once it is done, what came of it: what each agent changed,
 * the checks that ran, who read it and what was left unchecked. It is open
 * while its changes wait for a commit, which is when the person has to decide.
 */
export function TaskResult({ message, channel, states, onSendBack }: { message: TeamMessage; channel: Channel; states: Record<string, TeamMemberState>; /** Write to its owner, in its thread. */ onSendBack: (begin: string) => void }) {
  const { api, projects } = useWorkspace();
  const { apply, manages, writable } = useChannels();
  const open = useOpenMember();
  const task = message.task!, done = task.state === "done";
  const [report, setReport] = useState<TaskReport>();
  const [chosen, setChosen] = useState<boolean>();
  const [all, setAll] = useState(false);
  const busy = channel.members.some((member) => isBusyMember(states[member.sessionId]));
  useEffect(() => {
    if (!done) { setReport(undefined); setChosen(undefined); return undefined; }
    let current = true;
    // Without it the task still says that it is done. Review says what is wrong with a folder.
    void api.readTaskReport(channel.id, message.seq).then((value) => { if (current) setReport(value); }, () => undefined);
    return () => { current = false; };
  }, [api, channel.id, message.seq, done, busy]);

  const { changes = [], checks = [], readers = [] } = report ?? {};
  const waiting = changes.find((change) => change.uncommitted);
  const shown = chosen ?? Boolean(waiting);
  const review = (change: TaskReport["changes"][number]) => open(change, change.turns > 1 && change.uncommitted ? { kind: "uncommitted" } : { kind: "turn", runId: change.runId });
  const saved = changes.find((change) => change.files);
  const has = changes.length || checks.length || task.notChecked;
  const failed = checks.filter((check) => check.result === "failed").length;
  const ordered = checks.toSorted((a, b) => weight(a) - weight(b)), passed = ordered.filter((check) => weight(check) === 2).length;
  const counted = passed > PASSED_SHOWN;
  const named = counted && !all ? ordered.slice(0, -passed) : ordered;
  const places = new Set(changes.map((change) => change.projectId)).size > 1;
  const sendBack = () => void apply(channel.id, { type: "task", seq: message.seq, state: "open" }).then((opened) => { if (opened) onSendBack(`${task.owner ? `@${task.owner} ` : ""}${whatIsMissing(checks)}`); });
  // The next step comes first: back to its owner when a check failed, a commit once every check passed and someone else read it, else a look at the changes.
  const proven = passed > 0 && passed === checks.length && readers.length > 0 && !task.notChecked;
  const back = writable && !channel.endedAt ? <button type="button" title="Open it again and say what is missing" onClick={sendBack}>Send back</button> : null;
  const commit = waiting && manages ? <button type="button" onClick={() => open(waiting, { kind: "uncommitted" })}>Commit…</button> : null;

  return <div className="channel-task" data-state={task.state} data-result={has && shown ? "" : undefined}>
    <div className="channel-task-head">
      <Tick message={message} channelId={channel.id} />
      <span title={task.owner && `Task for ${task.owner}`}>{task.owner ? <>Task for <b>{task.owner}</b></> : "Task"}</span>
      <span className="channel-task-state" data-failed={Boolean(failed && !shown) || undefined}>{failed && !shown ? `Done, ${failed} ${failed === 1 ? "check" : "checks"} failed` : taskState(message)}</span>
      {has ? <button type="button" className="icon-btn" aria-expanded={shown} aria-label="What came of it" title={shown ? "Show less" : "What came of it"} onClick={() => setChosen(!shown)}><ChevronDownIcon size={13} /></button> : null}
    </div>
    {has && shown ? <>
      <dl className="channel-result">
        {changes.length ? <><dt>Changed</dt><dd>{changes.map((change) => {
          const place = places ? projects.find((project) => project.id === change.projectId)?.name : undefined;
          return <button key={change.sessionId} type="button" disabled={!change.files} title={change.files ? `Open what ${change.member} changed in Review` : undefined} onClick={() => review(change)}>
            <span><b>{change.member}</b> {change.files ? files(change.files) : "files that weren’t recorded"}{place ? ` in ${place}` : ""}{change.files && change.lost ? ", and more that wasn’t recorded" : ""}</span>
            <LineCounts added={change.added} removed={change.removed} />
          </button>;
        })}</dd></> : null}
        {changes.length || checks.length ? <><dt>Checks</dt><dd>{checks.length ? named.map((check) => {
          const late = check.stale && check.result === "passed";
          return <p key={`${check.by} ${check.command}`} data-failed={check.result === "failed" || undefined} title={`${check.command}${check.by === "capsule" ? "" : `\nRun by ${check.by}`}${check.stale ? "\nFiles were changed after it ran" : ""}`}>
            <code>{sanitizeUntrusted(check.command, { singleLine: true, maxChars: 160 })}</code>
            <span>{late ? "Out of date" : RESULT[check.result]}</span>
          </p>;
        }) : <p>None ran</p>}
          {counted ? <button type="button" className="channel-result-more" aria-expanded={all} onClick={() => setAll(!all)}><span>{passed === checks.length ? `All ${passed} passed` : `${passed} others passed`}</span><span>{all ? "Hide" : "Show"}</span></button> : null}</dd></> : null}
        {readers.length ? <><dt>Read by</dt><dd><p title="They opened the changes after the last one was made">{list.format(readers)}</p></dd></> : null}
        {task.notChecked ? <><dt>Not checked</dt><dd><p>{sanitizeUntrusted(task.notChecked, { singleLine: true, maxChars: 400 })}</p></dd></> : null}
      </dl>
      {saved || back ? <div className="channel-result-actions">
        {failed ? back : null}
        {proven ? commit : null}
        {saved ? <button type="button" onClick={() => review(saved)}>Review</button> : null}
        {proven ? null : commit}
        {failed ? null : back}
      </div> : null}
    </> : null}
  </div>;
}
