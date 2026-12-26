import { useCallback, useEffect, useRef, useState } from "react";
import { ENDED_RUN_STATUSES, type Run } from "@capsule/shared";
import type { TouchedFile } from "../../lib/activity";
import { loadTurnOutcome } from "../../lib/turn-outcomes";
import { useWorkspace } from "../../lib/workspace";
import { SavedTurnDiff } from "./SavedTurnDiff";
import { formatUserError } from "../../lib/errors";
import { ChangedFilesCard } from "./ChangedFilesCard";
import { latestTurn } from "../../lib/review-scope";
import { useOpened } from "../../lib/opened";

/** This component lives inside its originating turn, not below the thread. */
/** onRestore opens the restore choice for this turn; absent where the thread is read-only. */
export function TurnOutcome({ run, cwd, onRestore }: { run: Run; cwd?: string; onRestore?: () => void }) {
  const { api, runs, session } = useWorkspace();
  const [loaded, setLoaded] = useState<{ key: string; files: TouchedFile[]; patch?: string; partial?: boolean; saved?: boolean; filesTruncated?: boolean }>();
  const [showDiff, setShowDiff] = useOpened(`diff:${run.id}`);
  const [selectedPath, setSelectedPath] = useState<string>();
  const diffSection = useRef<HTMLElement>(null);
  /* Only a press moves the view to the diff, not coming back to a turn where it was left open. */
  const pressed = useRef(false);
  /* Counts the presses on a file, so one whose diff is already open still goes to it. */
  const [presses, setPresses] = useState(0);
  const [error, setError] = useState<string>();
  const [retry, setRetry] = useState(0);
  const key = `${run.sessionId}:${run.id}:${run.checkpointRef ?? "events"}`;
  const shownKey = useRef(key);
  useEffect(() => {
    if (shownKey.current === key) return;
    shownKey.current = key;
    setShowDiff(false); setSelectedPath(undefined);
  }, [key, setShowDiff]);
  useEffect(() => {
    let disposed = false;
    setError(undefined);
    const load = async () => {
      const outcome = await loadTurnOutcome(run, cwd, api);
      if (!disposed) setLoaded({ key, ...outcome });
    };
    void load().catch((error) => {
      // Unavailable evidence is not a reason to show another turn's files.
      if (!disposed) { setLoaded(undefined); setError(formatUserError(error)); }
    });
    return () => { disposed = true; };
  }, [api, key, run.id, run.checkpointRef, cwd, retry]);

  const outcome = loaded?.key === key ? loaded : undefined;
  const readPatch = useCallback((path: string) => api.turnDiff(run.id, { relative: path }), [api, run.id]);
  useEffect(() => {
    if (showDiff && pressed.current) {
      pressed.current = false;
      diffSection.current?.focus({ preventScroll: true });
      diffSection.current?.scrollIntoView({ block: "nearest" });
    }
  }, [showDiff, selectedPath, presses]);
  if (error) return <div className="notice" role="alert">Could not load this turn’s changes. {error} <button type="button" className="chip" onClick={() => setRetry((value) => value + 1)}>Retry</button></div>;
  if (!outcome?.files.length && !outcome?.partial) return null;
  return (
    <div className="turn-outcome" data-run-id={run.id}>
      {outcome.partial && <p className="faint">Recent file activity only; no complete saved diff is available.{run.status === "failed" || run.status === "blocked" ? " Turn details below have the earlier activity." : ""}</p>}
      {outcome.filesTruncated && <p className="faint">Large change set. This list and its totals are limited.</p>}
      {outcome.files.length > 0 && <ChangedFilesCard
        key={key}
        files={outcome.files}
        patch={outcome.patch}
        diffOpen={showDiff}
        loadPatch={outcome.saved ? readPatch : undefined}
        filesTruncated={outcome.filesTruncated}
        onOpenDiff={outcome.saved || outcome.patch ? (path) => { pressed.current = true; setPresses((count) => count + 1); setSelectedPath(path); setShowDiff(true); } : undefined}
        onRestore={run.checkpointRef ? onRestore : undefined}
      />}
      {showDiff && (outcome.saved || outcome.patch) && (
        <section ref={diffSection} tabIndex={-1} className="turn-saved-diff" aria-label="This turn's saved changes">
          <div className="turn-saved-diff-heading">
            <span>{selectedPath ? "This file’s saved changes" : "This turn’s changes"}</span>
            {selectedPath && <button type="button" className="ghost" onClick={() => { pressed.current = true; setSelectedPath(undefined); }}>All changed files</button>}
            <button type="button" className="ghost" onClick={() => setShowDiff(false)}>Hide diff</button>
          </div>
          <SavedTurnDiff runId={run.id} path={selectedPath} initialPatch={outcome.patch || undefined}
            rejectable={Boolean(outcome.saved) && session?.id === run.sessionId && latestTurn(runs, run.sessionId)?.id === run.id && ENDED_RUN_STATUSES.has(run.status)} />
        </section>
      )}
    </div>
  );
}
