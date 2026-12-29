import { useMemo } from "react";
import type { GitPullRequestCheck, GitPullRequestDetail } from "@capsule/shared";

/* The checks by name, failures first: a failing check is the only one anybody opens this to find. */

const ORDER: Record<GitPullRequestCheck["state"], number> = {
  failure: 0,
  pending: 1,
  cancelled: 2,
  neutral: 3,
  skipped: 4,
  success: 5,
};

const LABEL: Record<GitPullRequestCheck["state"], string> = {
  failure: "Failed",
  pending: "Pending",
  cancelled: "Cancelled",
  neutral: "Neutral",
  skipped: "Skipped",
  success: "Passed",
};

function CheckStatusIcon({ state }: { state: GitPullRequestCheck["state"] }) {
  return <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden>
    <circle cx="8" cy="8" r="6" strokeDasharray={state === "skipped" || state === "neutral" ? "2 2" : undefined} />
    {state === "success" ? <path d="m5 8 2 2 4-4" /> : state === "failure" ? <path d="m6 6 4 4m0-4-4 4" /> : state === "pending" ? <path d="M8 4.5V8l2 1" /> : state === "cancelled" ? <path d="m4 12 8-8" /> : null}
  </svg>;
}

export interface ChecksTally {
  passing: number;
  /*
   * Every check, skipped ones included. GitHub counts them, so a PR that
   * reports 27 checks there must not report 19 here — the same pull request
   * disagreeing with itself is worse than either number alone.
   */
  total: number;
  failing: number;
  pending: number;
}

export function tallyChecks(checks: GitPullRequestCheck[]): ChecksTally {
  let passing = 0;
  let failing = 0;
  let pending = 0;
  for (const check of checks) {
    if (check.state === "success") passing += 1;
    else if (check.state === "failure") failing += 1;
    else if (check.state === "pending") pending += 1;
  }
  return { passing, total: checks.length, failing, pending };
}

/** The one line that goes next to the title. */
export function ChecksBadge({ pullRequest }: { pullRequest: Pick<GitPullRequestDetail, "checkRuns" | "checks" | "mergeState" | "state"> }) {
  const tally = useMemo(() => tallyChecks(pullRequest.checkRuns), [pullRequest.checkRuns]);
  if (tally.total === 0) return null;
  // The list holds only checks that have started, so all of them can pass while GitHub waits for another.
  const waiting = tally.pending > 0 || pullRequest.checks === "pending";
  const tone = tally.failing > 0 ? "failure" : waiting ? "pending" : tally.passing > 0 ? "success" : "neutral";
  const blocked = pullRequest.state === "OPEN" && pullRequest.mergeState === "BLOCKED" && !tally.failing && !tally.pending;
  return (
    <span className={`checks-badge checks-badge--${tone}`}>
      <CheckStatusIcon state={tone} />
      {`${tally.passing} of ${tally.total} passing${blocked ? ", merge blocked" : ""}`}
    </span>
  );
}

const SETTLED = new Set<GitPullRequestCheck["state"]>(["success", "neutral", "skipped"]);
/* A handful of passed checks is quicker to read than to unfold. */
const FEW = 3;

export function PullRequestChecks({ checks, onOpenUrl }: {
  checks: GitPullRequestCheck[];
  onOpenUrl: (url: string) => void;
}) {
  const sorted = useMemo(
    () =>
      [...checks].sort(
        (left, right) => ORDER[left.state] - ORDER[right.state] || left.name.localeCompare(right.name),
      ),
    [checks],
  );
  if (sorted.length === 0) return null;
  const settled = sorted.filter((check) => SETTLED.has(check.state));
  const folded = settled.length > FEW ? settled : [];
  const count = (state: GitPullRequestCheck["state"]) => folded.filter((check) => check.state === state).length;
  const summary = (["success", "skipped", "neutral"] as const).flatMap((state) => count(state) ? [`${count(state)} ${LABEL[state].toLowerCase()}`] : []).join(", ");
  const list = (items: GitPullRequestCheck[]) => (
        <ul className="pr-checks">
          {items.map((check) => {
            const row = (
              <>
                <span className={`pr-check-glyph pr-check-glyph--${check.state}`} aria-hidden>
                  <CheckStatusIcon state={check.state} />
                </span>
                <span className="pr-check-copy">
                  <span className="pr-check-name" title={check.name}>{check.name}</span>
                  {check.workflow ? <span className="pr-check-workflow" title={check.workflow}>{check.workflow}</span> : null}
                </span>
                <span className={`pr-check-state pr-check-state--${check.state}`}>{LABEL[check.state]}</span>
              </>
            );
            return (
              <li key={`${check.workflow ?? ""}/${check.name}`}>
                {check.url ? (
                  <a href={check.url} className="pr-check" onClick={(event) => {
                    event.preventDefault();
                    onOpenUrl(check.url!);
                  }}>
                    {row}
                  </a>
                ) : (
                  <span className="pr-check">{row}</span>
                )}
              </li>
            );
          })}
        </ul>
  );
  const shown = folded.length ? sorted.filter((check) => !SETTLED.has(check.state)) : sorted;
  return <>
    {shown.length ? list(shown) : null}
    {folded.length ? <details className="pr-checks-settled"><summary>{summary}</summary>{list(folded)}</details> : null}
  </>;
}
