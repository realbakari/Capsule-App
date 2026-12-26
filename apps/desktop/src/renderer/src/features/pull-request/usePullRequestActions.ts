import { useEffect, useRef, useState } from "react";
import type { GitPullRequestDetail, PrMergeMethod, PullRequestAction } from "@capsule/shared";
import { formatUserError } from "../../lib/errors";
import { openPullRequest } from "../../lib/pull-requests";
import { mergeQuestion } from "./merge-question";
import type { ReviewConfirm } from "./PullRequestReview";

export interface PullRequestActionHost {
  /** How this project merges, so the question says what will happen. */
  merge: { method: PrMergeMethod; auto: boolean };
  run: (action: PullRequestAction) => Promise<string>;
}

const BUSY: Record<PullRequestAction["kind"], string> = { merge: "Merging…", ready: "Marking ready…", close: "Closing…", rerun: "Starting checks…" };

/**
 * What can be done to a pull request from its page. Each asks first and
 * carries the commit on screen when it was asked, so GitHub is never told to
 * act on something nobody has seen.
 */
export function usePullRequestActions({ detail, host, confirm, onDone, onNotice }: {
  detail?: GitPullRequestDetail;
  host?: PullRequestActionHost;
  confirm?: (request: ReviewConfirm) => void;
  onDone: () => void;
  onNotice: (message: string, tone?: "success" | "error" | "info") => void;
}) {
  const [busy, setBusy] = useState<PullRequestAction["kind"]>();
  const here = useRef(true);
  useEffect(() => { here.current = true; return () => { here.current = false; }; }, []);
  if (!detail?.headCommit || !host || !confirm || !openPullRequest(detail)) return { ask: {}, busy: undefined };
  const { headCommit, url, number } = detail;
  const ask = (kind: PullRequestAction["kind"], question: Omit<ReviewConfirm, "onConfirm">) => () => {
    if (busy) return;
    confirm({ ...question, onConfirm: () => {
      setBusy(kind);
      void host.run({ kind, url, number, headCommit })
        .then((message) => onNotice(message), (error: unknown) => onNotice(formatUserError(error), "error"))
        .finally(() => { if (here.current) { setBusy(undefined); onDone(); } });
    } });
  };
  // A layered pull request is merged with the layers under it, from its own button.
  const layered = (detail.stackDetail?.layers.length ?? 0) >= 2;
  return {
    busy: busy && BUSY[busy],
    ask: {
      merge: detail.isDraft || layered ? undefined : ask("merge", { ...mergeQuestion(detail, detail, host.merge.method, host.merge.auto), danger: true }),
      ready: detail.isDraft ? ask("ready", { title: `Mark #${number} ready for review?`, detail: "It stops being a draft, and GitHub may ask reviewers to look at it.", confirmLabel: "Mark ready" }) : undefined,
      close: ask("close", { title: `Close #${number} without merging?`, detail: "Its branch and commits stay on GitHub. You can reopen it there.", confirmLabel: "Close pull request", danger: true }),
      rerun: detail.checkRuns.some(({ state }) => state === "failure" || state === "cancelled")
        ? ask("rerun", { title: `Run the failed checks of #${number} again?`, detail: "GitHub Actions starts only the jobs that failed on this commit. This uses the repository's Actions minutes.", confirmLabel: "Run again" }) : undefined,
    } satisfies Partial<Record<PullRequestAction["kind"], (() => void) | undefined>>,
  };
}
