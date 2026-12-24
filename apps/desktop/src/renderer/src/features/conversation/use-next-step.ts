import { useMemo, useState } from "react";
import { tasksFromRunEvents, type ChatMessage, type Run, type RunEvent } from "@capsule/shared";
import { suggestNextStep, turnFacts } from "../../lib/next-step";
import { turnTranscript } from "../../lib/turn-timeline";

/** The suggestion for this conversation's last turn, until it is dismissed or another turn runs. */
export function useNextStep({ enabled, sessionId, runs, events, messages }: {
  enabled: boolean; sessionId?: string; runs: readonly Run[]; events: readonly RunEvent[]; messages: readonly ChatMessage[];
}): { text?: string; dismiss: () => void } {
  const [dismissed, setDismissed] = useState<string>();
  const run = useMemo(() => runs.filter((item) => item.sessionId === sessionId)
    .reduce<Run | undefined>((latest, item) => !latest || item.createdAt > latest.createdAt ? item : latest, undefined), [runs, sessionId]);
  const text = useMemo(() => {
    if (!enabled || run?.status !== "completed") return undefined;
    const own = events.filter((event) => event.runId === run.id);
    const tools = turnTranscript([], own, run).rows.flatMap((row) => row.kind === "activity" ? row.tools : []);
    const reply = messages.findLast((message) => message.role === "assistant" && message.sessionId === sessionId)?.content;
    return suggestNextStep(turnFacts({ reply, tools, tasks: tasksFromRunEvents(own) }));
  }, [enabled, events, messages, run, sessionId]);
  return { text: run && dismissed !== run.id ? text : undefined, dismiss: () => setDismissed(run?.id) };
}
