/*
 * Pages for people who search for a way to do something and have not heard of
 * Capsule. Each has to be worth reading without it, and says only what the
 * guides it links to say.
 */
import type { ReactNode } from "react";
import { Screenshot } from "./Screenshot";
import { Scene } from "./scenes/Scene";
import { Arrow, SiteShell } from "./SiteShell";
import { MAC_DOWNLOAD, USE_LINKS } from "./site-content";

interface Use {
  slug: (typeof USE_LINKS)[number]["slug"];
  title: string;
  search: string;
  description: string;
  lead: string;
  picture: ReactNode;
  body: ReactNode;
  guides: ReadonlyArray<{ slug: string; label: string }>;
}

export const USES: readonly Use[] = [
  {
    slug: "claude-code-app", title: "Claude Code in a desktop app",
    search: "Claude Code GUI: a free desktop app for Mac and Windows",
    description: "Run Claude Code in a free, open source desktop app. Read each diff beside the conversation, undo a turn, and work on several tasks at once.",
    lead: "Keep Claude Code and the plan you have. Capsule gives it a window, where you can read each change, undo it, and run more than one task at a time.",
    picture: <Screenshot name="conversation" />,
    body: <>
      <p>Claude Code is good in a terminal while there is one task to follow. With three under way, or a large change to read, the work is easier to see in a window.</p>
      <h2>What the window adds</h2>
      <ul>
        <li><strong>The change, next to the reply.</strong> Keep or reject each block of a diff. Leave a note on a line and send it back.</li>
        <li><strong>A way back.</strong> In a Git project, every turn saves a checkpoint. Put the files, the conversation or both back to an earlier one.</li>
        <li><strong>Requests you can read.</strong> An approval shows the command and marks a known risk, such as deleting files.</li>
        <li><strong>Several tasks at once.</strong> Each conversation can have its own Git worktree, so two of them never write to the same files.</li>
        <li><strong>Your limits.</strong> See how much of each window Claude Code last said you had used, and when it resets.</li>
        <li><strong>Somewhere to go at a limit.</strong> Send the message again when the limit resets, or let another agent carry on.</li>
      </ul>
      <h2>It is still your Claude Code</h2>
      <p>Capsule starts the <code>claude</code> program on your own computer. If you have it, Capsule runs your copy. If you don’t, Capsule can install it. You sign in with your Claude plan or use an API key, and Anthropic bills you as before.</p>
      <p>Claude Code still reads your project’s <code>CLAUDE.md</code>. Hooks and tool servers that come with a project wait until you say that you trust it.</p>
      <h2>Carry on with a session from your terminal</h2>
      <ol>
        <li>Open the project in Capsule. In its menu, choose <strong>Import sessions…</strong>.</li>
        <li>Find the session and choose <strong>Import</strong>.</li>
        <li>Close it in the terminal, then send your next message. Claude Code opens the same session and remembers what is in it.</li>
      </ol>
      <p>The original file is not changed.</p>
      <h2>What it runs on</h2>
      <p>Macs with Apple Silicon, and Windows 10 and 11 as an unsigned preview. There is no Linux version. If you prefer to stay in a terminal, the <code>capsule</code> command shows the same conversations there on a Mac.</p>
    </>,
    guides: [{ slug: "quickstart", label: "Quickstart" }, { slug: "providers", label: "Set up Claude Code" }, { slug: "importing-sessions", label: "Import a session" }, { slug: "permissions", label: "What it may do without asking" }],
  },
  {
    slug: "codex-app", title: "Codex in a desktop app",
    search: "Codex GUI: a free desktop app for Mac and Windows",
    description: "Run the Codex CLI in a free, open source desktop app. See what its sandbox allows, read each diff, undo a turn, and let another agent carry on.",
    lead: "Keep the codex command and the ChatGPT plan you have. Capsule gives it a window, and puts your other agents in the same one.",
    picture: <Scene name="switch" />,
    body: <>
      <p>OpenAI has an app of its own for Codex. Capsule is for people who use Codex next to Claude Code or another agent, or who want an app that is open source. It runs the same <code>codex</code> program that you have in your terminal.</p>
      <h2>What Codex may do</h2>
      <p>Pick one of these for each conversation, under the message box:</p>
      <div className="guide-table" tabIndex={0}><table>
        <thead><tr><th>Setting</th><th>What Codex can do alone</th></tr></thead>
        <tbody>
          <tr><td>Ask</td><td>Read. It works in a read-only sandbox and asks for the rest.</td></tr>
          <tr><td>Auto</td><td>Edit, delete and run commands in the project folder, with no network. It asks to go beyond that.</td></tr>
          <tr><td>Full</td><td>Work without a sandbox. It almost never asks.</td></tr>
        </tbody>
      </table></div>
      <p>If you add a <a href="/docs/permissions">permission rule</a> of your own, Codex asks Capsule about every action, so that the rule sees each one.</p>
      <h2>What the window adds</h2>
      <ul>
        <li><strong>The change, next to the reply.</strong> Keep or reject each block of a diff, and leave notes on lines.</li>
        <li><strong>A way back.</strong> In a Git project, every turn saves a checkpoint of the files and the conversation.</li>
        <li><strong>A word while it works.</strong> Your message joins the running turn at its next step.</li>
        <li><strong>A goal.</strong> Type <code>/goal</code> and what must be true at the end, and Codex works until it is.</li>
        <li><strong>Your limits.</strong> See what Codex last said about your plan, and when it resets.</li>
        <li><strong>Someone to carry on.</strong> At a limit, let Claude Code or another agent finish in the same conversation.</li>
      </ul>
      <h2>Your account and your files stay as they are</h2>
      <p>You sign in to Codex with ChatGPT or use an API key, and OpenAI bills you as before. Codex still reads <code>AGENTS.md</code> in your project. If you don’t have the command yet, Capsule can install it.</p>
      <p>To carry on with a session from your terminal, open the project’s menu, choose <strong>Import sessions…</strong> and pick it. Close it in the terminal before you send a message. The original file is not changed.</p>
      <h2>What it runs on</h2>
      <p>Macs with Apple Silicon, and Windows 10 and 11 as an unsigned preview. There is no Linux version.</p>
    </>,
    guides: [{ slug: "quickstart", label: "Quickstart" }, { slug: "providers", label: "Set up Codex" }, { slug: "permissions", label: "What it may do without asking" }, { slug: "importing-sessions", label: "Import a session" }],
  },
  {
    slug: "agents-talk-to-each-other", title: "Get coding agents to talk to each other",
    search: "How to get AI coding agents to talk to each other",
    description: "Two ways for Claude Code, Codex and other agents to hand work to each other: a shared file you can set up now, and a channel where they write themselves.",
    lead: "Agents from different makers cannot see each other’s work, so you end up carrying messages between two windows. Here are two ways to stop doing that.",
    picture: <Scene name="channel" />,
    body: <>
      <h2>With a file, in any terminal</h2>
      <p>Agents that share a folder can share a file. Add this to <code>AGENTS.md</code> and to <code>CLAUDE.md</code>, so each of them reads it at the start:</p>
      <figure className="guide-code"><figcaption>AGENTS.md</figcaption><pre tabIndex={0}><code>{"Read HANDOFF.md before you start.\nBefore you stop, add to it:\n- what you changed, by file\n- what you checked, and what you did not\n- what the next agent should do"}</code></pre></figure>
      <p>This costs nothing, and for one agent after another it is often enough. But a file wakes nobody. You still have to go to the other window and say “your turn”, and two agents that write to it at once can lose a note.</p>
      <h2>In a channel</h2>
      <p>A channel in Capsule is a place where you and up to eight agents write. Naming an agent starts it, and that works for the agents too.</p>
      <ol>
        <li>Open <strong>Channels</strong>, choose <strong>New channel</strong> and add the agents. Each can work in a project of its own, so one can have the API and another the website.</li>
        <li>Write <code>@claude</code> and what you need. The line under the message box says who will start.</li>
        <li>When Claude Code is done with its part, it can write <code>@codex</code> and pass the rest on. An agent that needs you writes <code>@you</code>.</li>
      </ol>
      <p>Each agent reads only what is new to it, so a long channel is not read again every time. The answers, and the files that each turn changed, stay under the message that asked.</p>
      <h2>A first message that works</h2>
      <figure className="guide-ask"><p>@codex the export fails for orders without a postcode. Find out why and fix it. @claude read the fix before it goes in, and write @you when you both agree.</p></figure>
      <p>It gives each agent one job, says who checks the work, and says when to come back to you.</p>
      <h2>Keep it from running away</h2>
      <ul>
        <li><strong>Count the turns.</strong> Agents that are polite to each other can go on for a long time. After 20 turns among themselves, a channel waits for you. You can change the number.</li>
        <li><strong>Keep them off the same files.</strong> Give them different projects, or a worktree each. When two report a change to the same file, the channel tells you, but it does not see a change that a command made.</li>
        <li><strong>Let the checker be someone else.</strong> An agent from another maker tends to see what the first one missed.</li>
        <li><strong>Expect to pay for each.</strong> Every turn uses that agent’s own plan or API key, also a turn that another agent started.</li>
      </ul>
      <h2>Who can join</h2>
      <p>Claude Code, Codex, Cursor and most other agents that Capsule runs. An agent that cannot use Capsule’s tools cannot write in a channel, so Cline and Muse Code cannot join.</p>
    </>,
    guides: [{ slug: "channels", label: "Channels" }, { slug: "several-agents", label: "Channel, team or board" }, { slug: "teams", label: "Agent teams" }, { slug: "permissions", label: "What they may do without asking" }],
  },
  {
    slug: "claude-code-and-codex", title: "Use Claude Code and Codex together",
    search: "Use Claude Code and Codex together on one project",
    description: "Five ways to use Claude Code and Codex on one project: hand work over at a limit, compare two attempts, review each other, or share a channel or team.",
    lead: "You don’t have to choose one. They can take turns in a conversation, try the same task apart, or check each other’s work.",
    picture: <Scene name="switch" />,
    body: <>
      <p>Two agents from different makers make different mistakes. That is the best reason to use both: what one misses, the other often sees. The second reason is simpler. When one reaches its limit, the other can carry on.</p>
      <h2>Five ways to do it</h2>
      <div className="guide-table" tabIndex={0}><table>
        <thead><tr><th>You want</th><th>What to do</th><th>Where they work</th></tr></thead>
        <tbody>
          <tr><td>To carry on after a limit</td><td><a href="/docs/composer#choose-the-agent-model-and-effort">Switch agents</a> between two turns</td><td>The same conversation and files</td></tr>
          <tr><td>The better of two answers</td><td><a href="/docs/best-of-n">Send one prompt to both</a></td><td>A worktree each</td></tr>
          <tr><td>A second pair of eyes</td><td><a href="/docs/review#get-a-second-opinion">Ask one to review the other</a></td><td>The reviewer reads and does not write</td></tr>
          <tr><td>One goal, split in parts</td><td><a href="/docs/teams">Put them on a team</a></td><td>One folder, with a shared board</td></tr>
          <tr><td>To have both at hand, for as long as the work goes on</td><td><a href="/use/agents-talk-to-each-other">Put them in a channel</a></td><td>A project each, or the same one</td></tr>
        </tbody>
      </table></div>
      <h2>What the second agent knows</h2>
      <p>After a switch, the new agent gets your messages and the replies so far, shortened if there are many. It does not get the first agent’s reasoning or tool output, so say what matters in your next message. The files are the same ones, so it can read what was done.</p>
      <p>A reviewer is told what you asked for, but not how the first agent explained its work. It has to judge the change by reading it.</p>
      <h2>Give both the same rules</h2>
      <p>Codex reads <code>AGENTS.md</code>. Claude Code reads <code>CLAUDE.md</code>, and falls back to <code>AGENTS.md</code> only when there is no <code>CLAUDE.md</code>. If your project has both, put this line at the top of <code>CLAUDE.md</code>, and they work from the same rules:</p>
      <figure className="guide-code"><figcaption>CLAUDE.md</figcaption><pre tabIndex={0}><code>@AGENTS.md</code></pre></figure>
      <h2>What it costs</h2>
      <p>Each agent uses its own plan or API key. Switching costs nothing extra beyond reading the conversation again. Two agents on one prompt cost about twice as much as one, so keep that for work where a better answer is worth it.</p>
    </>,
    guides: [{ slug: "several-agents", label: "Which way to choose" }, { slug: "providers", label: "Set up both agents" }, { slug: "usage", label: "See what each has left" }, { slug: "customizing", label: "Write AGENTS.md" }],
  },
  {
    slug: "parallel-coding-agents", title: "Run coding agents in parallel",
    search: "Run coding agents in parallel with Git worktrees",
    description: "Run several coding agents at once without them overwriting each other. How Git worktrees keep them apart, what they do not separate, and how to merge.",
    lead: "Several agents in one folder can overwrite each other’s work. Give each its own Git worktree, and they can all work at once.",
    picture: <Scene name="board" />,
    body: <>
      <p>A worktree is a second folder of the same repository, on a branch of its own. It shares the history, so it is quick to make. An agent there edits, tests and commits without touching the folder you have open.</p>
      <h2>By hand, with Git</h2>
      <figure className="guide-code"><pre tabIndex={0}><code>{"git worktree add ../shop-export -b csv-export\ncd ../shop-export\nclaude"}</code></pre></figure>
      <p>Do that once for each task. When a branch is merged, <code>git worktree remove ../shop-export</code> takes the folder away.</p>
      <h2>In Capsule</h2>
      <ol>
        <li>Start a conversation and pick <strong>Worktree</strong> under the message box. Capsule makes the folder and the branch.</li>
        <li>Do the same for the next task, with any agent. The sidebar shows which are working and which need you.</li>
        <li>For a longer list, put each task on <a href="/docs/board">the board</a> as a card. A card can wait for another one to be done.</li>
      </ol>
      <h2>What a worktree does not keep apart</h2>
      <ul>
        <li><strong>Files that Git ignores.</strong> A new worktree has no <code>node_modules</code> and no <code>.env</code>. In Capsule, name the files to bring along in <a href="/docs/project-file">a <code>.worktreeinclude</code> file</a>.</li>
        <li><strong>Ports.</strong> Two development servers cannot both have port 3000.</li>
        <li><strong>The database.</strong> If two agents run migrations on one database, they break each other’s tests. Give each its own.</li>
        <li><strong>The same lines.</strong> Worktrees put a conflict off until you merge. They do not prevent it. Divide the work by files, not by steps.</li>
      </ul>
      <h2>How many at once</h2>
      <p>As many as you can review. An agent needs minutes to write what takes you half an hour to read, so two or three good tasks are usually better than eight. Each one also uses its own plan or account.</p>
      <h2>Bring the work together</h2>
      <p>Read one branch at a time, and merge the smallest first. Commit and open a pull request from the worktree, or choose <strong>Apply to local checkout</strong> to get the changes in your own folder, not yet committed.</p>
    </>,
    guides: [{ slug: "projects-and-previews", label: "Projects and worktrees" }, { slug: "board", label: "The board" }, { slug: "several-agents", label: "Apart or together" }, { slug: "staying-on-top", label: "Know which one needs you" }],
  },
  {
    slug: "compare-coding-agents", title: "Compare coding agents on your own code",
    search: "Compare coding agents on your own code, side by side",
    description: "Find out which coding agent or model suits your project. Give two to four of them the same task and compare the diffs, tests and time side by side.",
    lead: "A benchmark says how an agent did on someone else’s code. To find out how it does on yours, give two of them the same task.",
    picture: <Scene name="compare" />,
    body: <>
      <h2>Pick a task with more than one good answer</h2>
      <div className="guide-table" tabIndex={0}><table>
        <thead><tr><th>Worth comparing</th><th>Not worth it</th></tr></thead>
        <tbody>
          <tr><td>Make this page load in under a second</td><td>Rename this function</td></tr>
          <tr><td>Find out why this test fails sometimes</td><td>Fix a typing mistake</td></tr>
          <tr><td>Split this file into parts that make sense</td><td>Upgrade every dependency</td></tr>
        </tbody>
      </table></div>
      <p>Say how the result will be checked, in the same words for all of them. A prompt that is open to two readings compares the readings, not the agents.</p>
      <h2>Keep them apart</h2>
      <p>Each needs its own copy of the project, from the same commit. Otherwise the second one reads the first one’s answer. In Capsule, choose <strong>Run on…</strong> under the message box and pick two to four agents, or one agent with different models. Each gets its own Git worktree, and none of them sees the others.</p>
      <h2>What to look at</h2>
      <ol>
        <li><strong>Does the check pass?</strong> Run the same tests on each. If one fails, you can often stop there.</li>
        <li><strong>How large is the change?</strong> When two both pass, the smaller one is usually better. Code that nobody asked for is more to review and more that can break.</li>
        <li><strong>Did it change the tests?</strong> A test that was loosened is not a test that passes.</li>
        <li><strong>How long did it take, and how much did it use?</strong> This matters only once the first three are equal.</li>
      </ol>
      <p>One task tells you about that task. Do it a few times with real work before you decide which agent to use for what.</p>
      <h2>Keep one</h2>
      <p>Choose <strong>Keep this one</strong>, and its changes arrive in your project folder, not yet committed. You can undo that and pick another. The rest can be set aside, with their files saved.</p>
      <h2>What it costs</h2>
      <p>Each agent uses its own plan or API key, so three on one prompt cost about three times as much as one.</p>
    </>,
    guides: [{ slug: "best-of-n", label: "Compare agents on one task" }, { slug: "asking", label: "Write a clear prompt" }, { slug: "verification", label: "Run checks" }, { slug: "compatibility", label: "Agents you can compare" }],
  },
  {
    slug: "review-ai-code", title: "Review code that an agent wrote",
    search: "How to review AI-generated code before you merge it",
    description: "How to review code from Claude Code, Codex or another agent: what to read first, the mistakes to look for, and how to have a second agent check it.",
    lead: "An agent writes faster than you can read. These are the things to look at first, and the parts that you can hand to something else.",
    picture: <Screenshot name="review" />,
    body: <>
      <h2>Start with the size</h2>
      <p>Compare what you asked for with how much changed. A one-line fix that touches nine files needs an explanation before it needs a review. Ask for it, or go back and ask for less.</p>
      <h2>Read in this order</h2>
      <ol>
        <li><strong>The tests.</strong> They say what the agent believes the code should do. Look for one that was removed, skipped or made easier to pass.</li>
        <li><strong>The edges.</strong> Requests, files and other people’s data. What happens when it is empty, late, twice or wrong?</li>
        <li><strong>The middle.</strong> With the first two right, faults here are cheaper to find and to fix.</li>
      </ol>
      <h2>Mistakes that look like good code</h2>
      <ul>
        <li>An error that is caught and then ignored, so that nothing seems to fail.</li>
        <li>A second helper that does what one in the project already does.</li>
        <li>A check that comes before the lock, so two requests at the same moment both pass.</li>
        <li>A new package for something small.</li>
        <li>A comment that describes the request instead of the code.</li>
      </ul>
      <h2>Send it back</h2>
      <p>Put a note on the line, not in a long message. In Capsule, point at a line in <strong>Review</strong> and choose <strong>+</strong>. Your notes go to the agent with their file and line. Keep the blocks that are right and reject the ones that are not.</p>
      <h2>Have another agent read it first</h2>
      <p>An agent that did not write the change has nothing to defend. Choose <strong>Second opinion</strong> and pick one. It reads the change without the first agent’s explanation and lists what it finds. The first agent then checks each point, and fixes it or says why not.</p>
      <p>To do that every time, turn on <strong>Check every turn</strong>. It ends when nothing more is found, or after three tries. It uses the reviewer’s own plan, so it is off until you choose it.</p>
      <h2>What not to hand over</h2>
      <p>“All tests pass” is the agent’s side of the story. Run the check yourself, or let Capsule run it and record the result. And read anything that touches money, sign-in or deleting data, whoever reviewed it.</p>
    </>,
    guides: [{ slug: "review", label: "Review and commit" }, { slug: "verification", label: "Run checks" }, { slug: "checkpoints", label: "Undo a turn" }, { slug: "asking", label: "Ask for the right work" }],
  },
];

export function UsePage({ use }: { use: Use }) {
  return <SiteShell current="">
    <header className="site-page-heading use-heading"><h1>{use.title}</h1><p>{use.lead}</p></header>
    <div className="site-page-content">
      {use.picture}
      <div className="use-body">
        <article className="guide-prose">{use.body}</article>
        <aside>
          <nav aria-label="Guides"><h2>Do it in Capsule</h2>{use.guides.map(({ slug, label }) => <a key={slug} className="site-text-link" href={`/docs/${slug}`}>{label}<Arrow /></a>)}</nav>
          <nav aria-label="More uses"><h2>More</h2>{USES.filter((other) => other !== use).map(({ slug, title }) => <a key={slug} className="site-text-link" href={`/use/${slug}`}>{title}<Arrow /></a>)}</nav>
        </aside>
      </div>
    </div>
    <section className="site-closing" aria-labelledby="closing-title"><h2 id="closing-title">Start with the agent you already have</h2><p>Free and open source. Capsule is an independent project, not made by the companies whose agents it runs.</p><div className="site-cta"><a className="site-btn site-btn-primary" href={MAC_DOWNLOAD}>Download for macOS</a><a className="site-btn site-btn-secondary" href="/#download">Other platforms</a></div></section>
  </SiteShell>;
}
