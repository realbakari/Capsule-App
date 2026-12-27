import { useLiveReply } from "../../lib/reply-progress";
import { MessageBody } from "./MessageBody";

/** A cut-off reply is as long as this; the finished message has the rest. */
const SHOWN_LIMIT = 65_000;

/**
 * The message the agent is writing. It is not one of the conversation's
 * messages yet, so it has no time, copy or fork, and find passes over it.
 */
export function LiveReply({ sessionId, runId, shown }: { sessionId?: string; runId?: string; /** Messages already on screen, by id. */ shown: ReadonlyMap<string, unknown> }) {
  const reply = useLiveReply(sessionId, runId, shown);
  if (!reply) return null;
  return <div className="msg assistant live-reply">
    <h2 className="sr-only">Agent, still writing</h2>
    <MessageBody content={reply.text} threadImages streaming />
    {reply.text.length > SHOWN_LIMIT && <p className="faint">This message is long. The rest shows when it is finished.</p>}
  </div>;
}
