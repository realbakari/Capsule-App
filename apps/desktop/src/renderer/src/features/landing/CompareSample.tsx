import { useState } from "react";
import { CheckIcon, GitBranchIcon } from "../shell/icons";
import { Arrow } from "./SiteShell";

const candidates = [
  { branch: "cart/reduce", method: "Sum the quantities with reduce.", code: "return items.reduce(\n  (count, item) => count + item.quantity,\n  0\n);" },
  { branch: "cart/loop", method: "Add each quantity in a loop.", code: "let count = 0;\nfor (const item of items) {\n  count += item.quantity;\n}\nreturn count;" },
];

export function CompareSample() {
  const [kept, setKept] = useState<string>();
  return <section className="home-section" aria-labelledby="compare-heading">
    <div className="home-heading">
      <h2 id="compare-heading">Explore different approaches</h2>
      <a className="site-text-link" href="/docs/best-of-n">Compare agents<Arrow /></a>
    </div>
    <p className="compare-task">Two agents take on the same bug. The cart shows one item for three copies of the same book.</p>
    <div className="compare-sample">
      {candidates.map(({ branch, method, code }) => {
        const selected = kept === branch;
        return <article key={branch} data-kept={selected || undefined}>
          <h3><GitBranchIcon size={16} />{branch}</h3>
          <p>{method}</p>
          <pre><del>− return items.length;</del><ins>{code.split("\n").map(line => "+ " + line).join("\n")}</ins></pre>
          <button type="button" className="site-btn site-btn-secondary" aria-label={(selected ? "Undo " : "Keep changes from ") + branch}
            disabled={Boolean(kept && !selected)} onClick={() => setKept(selected ? undefined : branch)}>
            {selected && <CheckIcon size={15} />}{selected ? "Undo" : "Keep changes"}
          </button>
        </article>;
      })}
    </div>
    <p className="compare-status" role="status">{kept ? `Applied ${kept} to the sample project.` : "Try either fix in the sample project."}</p>
  </section>;
}
