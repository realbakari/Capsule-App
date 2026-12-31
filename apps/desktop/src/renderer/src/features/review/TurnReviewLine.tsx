import type { TurnReview } from "@capsule/shared";
import { harnessDisplayName } from "../../lib/harness";
import { useWorkspace } from "../../lib/workspace";

export function turnReviewState(name: string, review: TurnReview): string {
  switch (review.state) {
    case "reading": return `${name} is checking this turn…`;
    case "clear": return `${name} checked this turn and found nothing to fix`;
    case "returned": return `${name} found something to fix and sent it back`;
    case "open": return `${name} still finds something to fix after three tries`;
    case "unfinished": return `${name} could not check this turn`;
  }
}

/** What the project's checking agent made of a turn, under the changes it read. Opens what that agent wrote. */
export function TurnReviewLine({ review }: { review: TurnReview }) {
  const { sessions, harnesses, setProjectId, setView } = useWorkspace();
  const conversation = sessions.find((item) => item.id === review.sessionId);
  const text = turnReviewState(harnessDisplayName(harnesses, review.by, "Another agent"), review);
  return (
    <p className="turn-review" data-state={review.state} role="status">
      <span>{text}{review.note ? <>. <span className="faint">{review.note}</span></> : null}</span>
      {conversation ? <button type="button" className="link-button" onClick={() => { setProjectId(conversation.projectId, conversation.id); setView("chat"); }}>{review.state === "open" ? "Read what is left" : "Open"}</button> : null}
    </p>
  );
}
