import { useState, type ReactNode } from "react";
import { messagePreview, sanitizeUntrusted, type ChannelAnswer, type ChannelLine, type TeamMemberState } from "@capsule/shared";
import { formatFullStamp, formatStamp } from "../../lib/display-prefs";
import { useWorkspace } from "../../lib/workspace";
import { ChevronDownIcon } from "../shell/icons";
import { MemberState } from "../teams/TeamPane";
import { Face } from "./ChannelMessage";
import { useChannels } from "./Channels";
import "./channels.css";

/** What fits under a step without becoming a second channel. */
const SHOWN = 5;

/** What an agent read of its channel, drawn as the channel draws it. A message opens there, where the whole of it is. */
export function ChannelAnswerCard({ answer: { me, people, posted, lines = [], cut } }: { answer: ChannelAnswer }) {
  const { session } = useWorkspace();
  const { channels, open } = useChannels();
  const [all, setAll] = useState(false);
  const channel = channels?.find((view) => view.channel.members.some((member) => member.sessionId === session?.id))?.channel;
  const members = channel?.members ?? [];
  if (people) return <ul className="activity-step-body activity-step-card channel-answer">
    {people.map(({ name, agent, project, role, state, limit }) => <li key={name} className="channel-answer-row">
      <Face name={name} members={agent ? [{ name, harnessId: agent, sessionId: "", readTo: 0 }] : members} />
      <span className="channel-answer-who"><b>{name}</b>{name === me ? <em>This agent</em> : null}<small>{[project, role, limit].filter(Boolean).join(" · ")}</small></span>
      {state ? <MemberState state={state as TeamMemberState} /> : null}
    </li>)}
  </ul>;
  const place = (number: number, inside: ReactNode) => channel ? <button type="button" className="channel-answer-row" title="Open in the channel" onClick={() => open(channel.id, number)}>{inside}</button> : <div className="channel-answer-row">{inside}</div>;
  if (posted) {
    const own = members.find((member) => member.sessionId === session?.id);
    return <div className="activity-step-body activity-step-card channel-answer">{place(posted.number, <>{own ? <Face name={own.name} members={members} /> : null}<span className="channel-answer-said">{posted.said}</span></>)}</div>;
  }
  const more = lines.length > SHOWN + 1;
  const row = (line: ChannelLine) => {
    const you = line.from === "The person";
    const said = <>
      <Face name={you ? "you" : line.from} members={members} />
      <span className="channel-answer-said">
        <span className="channel-answer-who"><b>{you ? "You" : line.from}</b>{line.task ? <em data-task={line.task}>{line.task === "done" ? "Task done" : "Task"}</em> : null}{line.at ? <time dateTime={line.at} title={formatFullStamp(line.at)}>{formatStamp(line.at)}</time> : null}</span>
        <span className="channel-answer-text">{messagePreview(sanitizeUntrusted(line.text), 400)}</span>
        {line.result ? <span className="channel-answer-text"><b>Result</b> {messagePreview(line.result, 400)}</span> : null}
      </span>
    </>;
    return <li key={line.number}>{place(line.thread ?? line.number, said)}</li>;
  };
  return <div className="activity-step-body activity-step-card">
    {lines.length ? <ul className="channel-answer">{(all || !more ? lines : lines.slice(0, SHOWN)).map(row)}</ul> : <p className="activity-part-empty">Nothing new in the channel.</p>}
    {more ? <button type="button" className="activity-part-more channel-answer-more" aria-expanded={all} onClick={() => setAll((value) => !value)}>{all ? "Show less" : `Show all ${lines.length} messages`}<ChevronDownIcon size={12} className={all ? "open" : ""} aria-hidden /></button> : null}
    {cut ? <p className="activity-part-note">Only part of what it read is kept here. The channel has all of it.</p> : null}
  </div>;
}
