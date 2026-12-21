import { useState } from "react";
import { AgentGlyph } from "../shell/AgentGlyph";
import { CheckIcon, ClockIcon, ColumnsIcon, DiffIcon, PlayIcon } from "../shell/icons";
import { AGENTS } from "./site-content";

const tasks = [
  { agent: "claude", title: "Limit checkout requests", detail: "148 tests passed · 3 files changed" },
  { agent: "codex", title: "Show a retry countdown", detail: "Reading the Retry-After header" },
  { agent: "gemini", title: "Document the new limit", detail: "Updating the checkout guide" },
];

const stages = {
  Review: DiffIcon,
  Done: CheckIcon,
  Queued: ClockIcon,
  Running: PlayIcon,
};

/** Two dependent cards start together after the user accepts the first task. */
export function BoardSample() {
  const [done, setDone] = useState(false);
  return <div className="board-sample">
    <div className="board-sample-bar"><ColumnsIcon size={18} />ledger-api<span>Checkout</span></div>
    <div className="board-sample-body">
      <h2>Set the order of work.</h2>
      <p role="status">{done
        ? "The checkout fix is done. The app and documentation tasks are now running in parallel."
        : "Mark the checkout fix done to start the app and documentation tasks together."}</p>
      <ol>{tasks.map(({ agent, title, detail }, index) => {
        const provider = AGENTS.find(item => item.id === agent)!;
        const stage = index === 0 ? (done ? "Done" : "Review") : (done ? "Running" : "Queued");
        const Icon = stages[stage];
        return <li key={agent} data-stage={stage}>
          <span><Icon size={15} />{stage}</span>
          <h3>{title}</h3>
          <p>{stage === "Queued" ? "Waiting for the checkout fix" : detail}</p>
          <span><AgentGlyph {...provider} size={18} />{provider.name}</span>
        </li>;
      })}</ol>
      <button type="button" className="site-btn site-btn-primary" onClick={() => setDone(!done)}>
        {done ? "Reset example" : "Mark done"}
      </button>
    </div>
  </div>;
}
