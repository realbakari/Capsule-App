/*
 * The drawings in the guides. A guide places one with `<!-- figure: name -->`.
 * They use the scenes' own pieces, so a control looks the same here, on the
 * home page and in the app. Nothing moves and nothing needs a script.
 */
import type { ReactNode } from "react";
import { AgentGlyph } from "../shell/AgentGlyph";
import { AlertTriangleIcon, CheckIcon, ChevronDownIcon, ClockIcon, DownloadIcon, FileIcon, FolderIcon, GitBranchIcon, LinkIcon, MicIcon, MoreHorizontalIcon, PaperclipIcon, PlayIcon, RefreshIcon, ShieldCheckIcon, ShieldIcon, ShieldOffIcon, ArrowUpIcon, ArrowRightIcon, UndoIcon } from "../shell/icons";
import { CodeLine, Lines } from "./scenes/parts";

type AgentId = "claude" | "codex" | "cursor";
const NAMES: Record<AgentId, string> = { claude: "Claude Code", codex: "Codex", cursor: "Cursor" };
const Agent = ({ id, children }: { id: AgentId; children?: ReactNode }) => <span className="fg-agent"><AgentGlyph id={id} name="" size={14} />{children ?? NAMES[id]}</span>;
const Next = () => <span className="fg-next"><ArrowRightIcon size={15} /></span>;
const Mark = ({ n }: { n: number }) => <i className="fg-mark">{n}</i>;

const turn = <div className="fg-turn">
  <div className="fg-node">Your message</div><Next />
  <div className="fg-loop"><b>The agent works</b><div><span className="fg-node">Read</span><Next /><span className="fg-node">Change</span><Next /><span className="fg-node">Check</span></div><small>again until it is done</small></div>
  <Next /><div className="fg-node">You review</div>
  <p>Step in at any time: <span>send more</span><span>answer a request</span><span>stop it</span></p>
</div>;

const messageBox = <div className="fg-message">
  <div className="sc-composer">
    <div className="sc-composer-text">The cart badge shows 1 for three copies of a book. Fix the count in <u>@src/cart/CartBadge.tsx</u></div>
    <div className="sc-composer-tools"><span><PaperclipIcon size={15} /><Mark n={1} /></span><span>@<Mark n={2} /></span><span>/<Mark n={3} /></span>
      <span className="sc-model"><AgentGlyph id="claude" name="" size={14} />Claude Code<Mark n={4} /></span><MicIcon size={15} /><span className="sc-send" data-ready=""><ArrowUpIcon size={15} /></span></div>
  </div>
  <div className="sc-composer-foot"><span className="sc-branch"><FolderIcon size={13} />Current checkout<ChevronDownIcon size={12} /><Mark n={5} /></span><span className="sc-branch">Run on…<Mark n={6} /></span>
    <span className="sc-branch fg-end"><GitBranchIcon size={13} />main</span><span className="sc-permission"><ShieldCheckIcon size={13} />Auto<Mark n={7} /></span></div>
</div>;

const MODES = [
  ["Read a file in the project", "yes", "yes", "yes"],
  ["Edit a file in the project", "ask", "yes", "yes"],
  ["Run the tests", "ask", "yes", "yes"],
  ["Push or publish", "ask", "ask", "yes"],
  ["Delete something outside the project", "ask", "ask", "yes"],
  ["Run a command as administrator", "ask", "ask", "yes"],
] as const;
const modes = <table className="fg-modes">
  <thead><tr><th scope="col">The agent wants to</th><th scope="col"><ShieldIcon size={13} />Ask</th><th scope="col"><ShieldCheckIcon size={13} />Auto</th><th scope="col"><ShieldOffIcon size={13} />Full</th></tr></thead>
  <tbody>{MODES.map(([what, ...answers]) => <tr key={what}><th scope="row">{what}</th>{answers.map((answer, index) => <td key={index} data-answer={answer}>{answer === "ask" ? "Asks you" : <><CheckIcon size={13} /><span>Goes ahead</span></>}</td>)}</tr>)}</tbody>
</table>;

const approval = <div className="sc-approval fg-approval">
  <p className="fg-risk"><AlertTriangleIcon size={14} />Deletes files</p>
  <div className="fg-sentence">Run this command in storefront</div>
  <div className="fg-steps"><code>pnpm build <i>&amp;&amp;</i></code><code data-risky="">rm -rf <i>dist/</i>old</code></div>
  <div className="sc-approval-foot"><Agent id="claude" /><span className="sc-buttons"><span className="sc-button">Deny</span><span className="sc-button sc-button-main">Approve once</span><span className="sc-button"><MoreHorizontalIcon size={15} /></span></span></div>
</div>;

const worktrees = <div className="fg-worktrees">
  <div className="fg-card"><b><FolderIcon size={14} />Your project folder</b><code><GitBranchIcon size={12} />main</code><small>Stays as you left it</small></div>
  <span className="fg-fork"><i /><i /></span>
  <div className="fg-stack">
    <div className="fg-card"><b><Agent id="claude">Dark mode</Agent></b><code><GitBranchIcon size={12} />dark-mode</code><small>Its own copy of the files</small></div>
    <div className="fg-card"><b><Agent id="codex">CSV export</Agent></b><code><GitBranchIcon size={12} />csv-export</code><small>Its own copy of the files</small></div>
  </div>
</div>;

const together = <div className="fg-ways">
  <div><b>Switch</b><div className="fg-line"><Agent id="claude" /><Next /><Agent id="codex" /></div><small>The next agent carries on in the same conversation.</small></div>
  <div><b>Compare</b><div className="fg-line"><Agent id="claude" /><Agent id="codex" /><Next /><span className="fg-kept"><CheckIcon size={13} />Keep one</span></div><small>The same prompt, each in its own copy.</small></div>
  <div><b>Team</b><div className="fg-line"><Agent id="claude">Lead</Agent><Next /><Agent id="codex">Refunds</Agent><Agent id="cursor">Tests</Agent></div><small>One goal in parts, in one folder.</small></div>
  <div><b>Board</b><div className="fg-line"><span className="fg-kept"><CheckIcon size={13} />Orders table</span><Next /><Agent id="codex">CSV export</Agent></div><small>One task starts when another is marked done.</small></div>
</div>;

const checkpoints = <ol className="fg-turns">
  <li><b>Add the orders table</b><Lines added={64} removed={2} /></li>
  <li data-here=""><b>Show past orders</b><Lines added={88} removed={12} /><em><UndoIcon size={12} />Restored to here</em></li>
  <li data-gone=""><b>Rewrite the cart to match</b><Lines added={212} removed={140} /></li>
</ol>;

const review = <div className="fg-review">
  <div className="sc-diff">
    <div className="sc-diff-head"><span><span className="sc-faint">src/cart/</span>CartBadge.tsx</span><Lines added={2} removed={1} /></div>
    <div className="fg-block"><span>Lines 5–6</span><span className="sc-button">Keep</span><span className="sc-button">Reject</span></div>
    <div className="sc-diff-body">
      <CodeLine number={4}>{"  const { items } = useCart();"}</CodeLine>
      <CodeLine number={5} sign="-">{"  const count = items.length;"}</CodeLine>
      <CodeLine number={5} sign="+">{"  const count = items.reduce("}</CodeLine>
      <CodeLine number={6} sign="+">{"    (sum, item) => sum + item.quantity, 0);"}</CodeLine>
      <div className="fg-comment"><b>Your note on line 6</b>What if a quantity is missing? Add a test for it.</div>
      <CodeLine number={7}>{"  return <b>{count}</b>;"}</CodeLine>
    </div>
  </div>
</div>;

const Candidate = ({ id, time, files, added, removed, reply }: { id: AgentId; time: string; files: string; added: number; removed: number; reply: string }) => <div className="cs-card">
  <div className="cs-head"><AgentGlyph id={id} name="" size={17} /><span><b>{NAMES[id]}</b><small>Default model</small></span><span className="cs-badge">Done · {time}</span></div>
  <div className="cs-facts"><span>Changes</span><span>{files} <Lines added={added} removed={removed} /></span><span>Checks</span><span className="sc-add">Passed</span></div>
  <div className="cs-reply">{reply}</div>
  <div className="cs-actions" data-on=""><span>View diff</span><span className="sc-button sc-button-main">Keep this one</span></div>
</div>;
const compare = <div className="cs-cards fg-compare">
  <Candidate id="claude" time="3m 48s" files="2 files" added={14} removed={3} reply="The badge now adds up each book’s quantity. I changed the count and its test, and nothing else." />
  <Candidate id="codex" time="2m 10s" files="6 files" added={88} removed={41} reply="I moved the count into a new cart store and updated the five components that read it." />
</div>;

const Card = ({ id, title, children, warn }: { id: AgentId; title: string; children: ReactNode; warn?: boolean }) => <div className="bs-card" data-warn={warn}><div className="bs-title"><AgentGlyph id={id} name="" size={13} /><span>{title}</span></div><div className="bs-note">{children}</div></div>;
const board = <div className="fg-board">
  <div><b>Queued</b><Card id="codex" title="Past orders"><LinkIcon size={12} />After Orders table</Card><Card id="claude" title="CSV export"><LinkIcon size={12} />After Orders table</Card></div>
  <div><b>Running</b><Card id="codex" title="Dark mode"><i />Check the contrast</Card></div>
  <div><b className="sc-warn">Needs you</b><Card id="claude" title="React 19 upgrade" warn>Waiting for your approval</Card></div>
  <div><b>Review</b><Card id="claude" title="Orders table"><CheckIcon size={12} />Mark done to start the two that wait</Card></div>
</div>;

const checks = <ol className="fg-flow">
  <li><PlayIcon size={13} /><b>The turn ends</b><span>3 files changed</span></li>
  <li data-tone="bad"><AlertTriangleIcon size={13} /><b>Check failed</b><span>1 of 48 tests, and its output goes back to the agent</span></li>
  <li><RefreshIcon size={13} /><b>The agent fixes it</b><span>1 file changed</span></li>
  <li data-tone="good"><CheckIcon size={13} /><b>Checks passed</b><span>48 of 48 tests</span></li>
</ol>;

const update = <div className="fg-states">
  <div><span className="sc-chip"><DownloadIcon size={14} />Restart &amp; install</span><small>Ready. One press restarts Capsule.</small></div>
  <div><span className="sc-chip"><ClockIcon size={14} />Restart now…</span><small>Waiting for your agents to finish.</small></div>
</div>;

/** A folder and what each thing in it is for. `depth` is how far in it sits. */
type Entry = readonly [depth: number, name: string, what: string];
const Tree = ({ entries }: { entries: readonly Entry[] }) => <ul className="fg-tree">{entries.map(([depth, name, what]) => <li key={name + depth} style={{ paddingLeft: `${depth * 1.25}rem` }}>
  {name.endsWith("/") ? <FolderIcon size={14} /> : <FileIcon size={14} />}<code>{name}</code>{what && <span>{what}</span>}</li>)}</ul>;
const folders = <div className="fg-folders">
  <div><b>In your project</b><Tree entries={[
    [0, "AGENTS.md", "Rules that belong with the code"],
    [0, "capsule.json", "Shared actions and prompts"],
    [0, ".worktreeinclude", "Ignored files a worktree needs"],
    [0, ".capsule/", ""],
    [1, "settings.json", "The team’s settings, rules and hooks"],
    [1, "settings.local.json", "Yours for this project, not in Git"],
    [1, "commands/", "Prompts to run by name"],
    [1, "profiles/", "Agent, model and permissions in one pick"],
    [1, "themes/", "Colors for this project"],
  ]} /></div>
  <div><b>In your home folder</b><Tree entries={[
    [0, "~/.capsule/", ""],
    [1, "settings.json", "Your settings for every project"],
    [1, "keybindings.json", "Your shortcuts"],
    [1, "commands/", "Your own commands"],
    [1, "profiles/", "Your own profiles"],
    [1, "themes/", "Your own themes"],
    [0, "~/.agents/skills/", "Skills every agent can use"],
  ]} /></div>
</div>;

/** A drawing, and what it shows for someone who cannot see it. One without a label is text already. */
const FIGURES: Record<string, { draw: ReactNode; label?: string }> = {
  turn: { draw: turn, label: "A turn. Your message starts the agent, which reads, changes and checks until it is done, and then you review. You can send more, answer a request or stop it at any time." },
  "message-box": { draw: messageBox, label: "The message box with seven numbered parts, listed below." },
  modes: { draw: modes },
  approval: { draw: approval, label: "An approval card. A red line says “Deletes files”. The command’s two steps are on their own lines, and the one that deletes is marked. Below are Deny, Approve once and more options." },
  worktrees: { draw: worktrees, label: "A project folder on the branch main, and two conversations beside it. Each has its own branch and its own copy of the files, so the project folder stays as you left it." },
  together: { draw: together },
  checkpoints: { draw: checkpoints, label: "Three turns in order. The conversation was restored to the second, and the third is set aside." },
  review: { draw: review, label: "Review showing a change to CartBadge.tsx. The block has Keep and Reject, and line 6 has a note asking for a test." },
  compare: { draw: compare, label: "Two result cards. Claude Code changed 2 files in 3m 48s and Codex changed 6 in 2m 10s. Both passed the checks, and each has a Keep this one button." },
  board: { draw: board, label: "Four of the board’s columns. Two cards in Queued wait for “Orders table”, which is in Review. Marking it done starts them." },
  checks: { draw: checks },
  update: { draw: update },
  folders: { draw: folders },
};

export function Figure({ name }: { name: string }) {
  const figure = FIGURES[name];
  if (!figure) throw new Error(`A guide asks for a drawing called “${name}”, and there is none.`);
  return <figure className="guide-figure"><div className="sc" {...(figure.label ? { role: "img", "aria-label": figure.label } : {})}>{figure.draw}</div></figure>;
}
