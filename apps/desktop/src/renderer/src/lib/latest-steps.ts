import { useEffect, useMemo, useRef, useState } from "react";
import { ACTIVE_RUN_STATUSES, type Run } from "@capsule/shared";
import { latestStep } from "./board";

/** The newest step of each conversation, read from its latest run's events, and the conversations whose first one is on its way. */
export function useLatestSteps(api: typeof window.capsule, sessionIds: readonly string[], latestRuns: ReadonlyMap<string, Run>): { steps: Map<string, string>; loading: Set<string> } {
  const [steps, setSteps] = useState(() => new Map<string, string>());
  const loaded = useRef(new Map<string, string>());
  const wanted = useMemo(() => sessionIds.flatMap((sessionId) => { const run = latestRuns.get(sessionId); return run ? [{ sessionId, run }] : []; }), [sessionIds, latestRuns]);
  const [tick, setTick] = useState(0);
  const anyRunning = wanted.some(({ run }) => ACTIVE_RUN_STATUSES.has(run.status));
  useEffect(() => {
    if (!anyRunning) return;
    const timer = setInterval(() => setTick((value) => value + 1), 4000);
    return () => clearInterval(timer);
  }, [anyRunning]);
  useEffect(() => {
    for (const { sessionId, run } of wanted) {
      const running = ACTIVE_RUN_STATUSES.has(run.status);
      const key = `${run.id}:${run.updatedAt}:${running ? tick : "settled"}`;
      if (loaded.current.get(sessionId) === key) continue;
      loaded.current.set(sessionId, key);
      void api.listRunEventPage(run.id).then((page) => {
        const step = latestStep(page.events, !running) ?? (run.status === "completed" ? "Finished" : "");
        setSteps((current) => current.get(sessionId) === step ? current : new Map(current).set(sessionId, step));
      }).catch(() => {
        loaded.current.delete(sessionId);
        // Nothing to show until a later read works, rather than a load that never ends.
        setSteps((current) => current.has(sessionId) ? current : new Map(current).set(sessionId, ""));
      });
    }
  }, [api, wanted, tick]);
  return { steps, loading: new Set(wanted.map(({ sessionId }) => sessionId).filter((id) => !steps.has(id))) };
}
