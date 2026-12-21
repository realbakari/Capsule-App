import { useState } from "react";
import { Arrow } from "./SiteShell";

const steps = {
  request: {
    title: "Decide what runs.",
    body: "Your agent wants to test a fix for expired coupons. You can approve this command once without granting permanent access.",
    link: "providers", label: "Agent permissions",
  },
  review: {
    title: "Check the change.",
    body: "The tests passed. Coupons now expire at the exact cutoff time. Keep the fix or restore the original code.",
    link: "review", label: "Reviewing changes",
  },
  denied: {
    title: "Change direction.",
    body: "The tests didn’t run. You can give the agent new instructions in the same conversation.",
    link: "composer", label: "Writing a follow-up",
  },
  kept: {
    title: "Ready for your commit.",
    body: "The fix is in your working folder. You can still restore the previous version from a checkpoint.",
    link: "checkpoints", label: "Restoring a turn",
  },
  rejected: {
    title: "Leave the file as it was.",
    body: "The original code is back. You can pick up the conversation where you left off.",
    link: "review", label: "Reviewing changes",
  },
};

export function Workflow() {
  const [step, setStep] = useState<keyof typeof steps>("request");
  const current = steps[step];
  const decided = step !== "request" && step !== "review";
  return <section className="site-workflow site-section" aria-label="Interactive example">
    <div className="site-section-head">
      <span className="site-eyebrow">Sample approval</span>
      <h2 aria-live="polite">{current.title}</h2>
      <p>{current.body}</p>
      <a className="site-text-link" href={"/docs/" + current.link}>{current.label}<Arrow /></a>
    </div>
    <div className="site-example">
      <div className="example-title">Checkout <span>/</span> Coupon expiry</div>
      <div className="example-body">
        <p>{step === "request" ? "Run the coupon tests?" : step === "denied" ? "Command denied" : "3 tests passed"}</p>
        {step === "request" || step === "denied" ?
          <pre><span>~/shop</span> pnpm test coupons</pre> :
          <pre><span>src/coupons.ts</span>{"\n"}{step !== "kept" && <del>− return now &gt; expiresAt;</del>}{step !== "rejected" && <ins>+ return now &gt;= expiresAt;</ins>}</pre>}
        <div className="example-actions">
          {decided ? <button type="button" className="site-btn site-btn-secondary" onClick={() => setStep("request")}>Try again</button> : <>
            <button type="button" className="site-btn site-btn-secondary" onClick={() => setStep(step === "request" ? "denied" : "rejected")}>{step === "request" ? "Deny" : "Reject"}</button>
            <button type="button" className="site-btn site-btn-primary" onClick={() => setStep(step === "request" ? "review" : "kept")}>{step === "request" ? "Allow once" : "Keep"}</button>
          </>}
        </div>
      </div>
    </div>
  </section>;
}
