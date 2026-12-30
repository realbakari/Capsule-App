import { useMemo, useState } from "react";
import { tasksFromRunEvents, type ChatMessage, type Run, type RunEvent } from "@capsule/shared";
import { suggestNextStep, turnFacts } from "../../lib/next-step";
import { latestTurn } from "../../lib/review-scope";
import { turnTranscript } from "../../lib/turn-timeline";

/** The suggestion for this conversation's last turn, until it is dismissed or another turn runs. */
export function useNextStep({ enabled, sessionId, runs, events, messages }: {
  enabled: boolean; sessionId?: string; runs: readonly Run[]; events: readonly RunEvent[]; messages: readonly ChatMessage[];
}): { text?: string; dismiss: () => void } {
  const [dismissed, setDismissed] = useState<string>();
  const run = useMemo(() => latestTurn(runs, sessionId), [runs, sessionId]);
  const text = useMemo(() => {
    if (!enabled || run?.status !== "completed") return undefined;
    const own = events.filter((event) => event.runId === run.id);
    // Claude says itself what may come next, a moment after its turn.
    const predicted = own.findLast((event) => event.type === "suggestion")?.message;
    if (predicted) return predicted;
    const tools = turnTranscript([], own, run).rows.flatMap((row) => row.kind === "activity" ? row.tools : []);
    const reply = messages.findLast((message) => message.role === "assistant" && message.sessionId === sessionId)?.content;
    return suggestNextStep(turnFacts({ reply, tools, tasks: tasksFromRunEvents(own) }));
  }, [enabled, events, messages, run, sessionId]);
  return { text: run && dismissed !== run.id ? text : undefined, dismiss: () => setDismissed(run?.id) };
}
