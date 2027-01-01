import { CheckIcon, CopyIcon } from "../shell/icons";
import { AgentGlyph } from "../shell/AgentGlyph";
import { Questions } from "./Questions";
import { Scenes } from "./SceneSections";
import { Scene } from "./scenes/Scene";
import { Arrow, Chevron, SiteShell } from "./SiteShell";
import { AGENTS, MAC_DOWNLOAD, RELEASE, releaseUrl, REPO, WINDOWS_DOWNLOAD } from "./site-content";

const CLONE_COMMAND = "git clone https://github.com/realbakari/Capsule-App.git && cd Capsule-App && pnpm install && pnpm dev";

const JOBS = [
  { title: "A bug with more than one likely cause", text: "Give it to two agents at once and keep the fix you trust.", href: "/use/compare-coding-agents", guide: "Comparing agents" },
  { title: "A migration you keep putting off", text: "Give it to a team. One agent leads and hands parts to the others.", href: "/docs/teams", guide: "Agent teams" },
  { title: "A pile of small fixes", text: "Put each one on the board. They run in separate worktrees, so they don’t collide.", href: "/use/parallel-coding-agents", guide: "Agents in parallel" },
  { title: "The same chore every Monday", text: "Put the prompt on a schedule. While Capsule is open, each run lands in a new conversation.", href: "/docs/automations", guide: "Automations" },
];

const YOURS = [
  { title: "Your plans", text: "Sign in to each agent with the plan or API key you have. Its provider bills you as before, and Capsule adds nothing." },
  { title: "Your computer", text: "Projects and conversations are stored on your computer. An agent sends its provider what it needs for the task, as it does without Capsule." },
  { title: "Your repository", text: "Agents work in ordinary branches and worktrees, so your editor and Git tools see all of it. If a turn goes wrong, put the files back." },
];

export function LandingPage() {
  return <SiteShell current="/">
    <section className="site-hero" aria-labelledby="site-title">
      <h1 id="site-title">Put every coding agent to work</h1>
      <p>Capsule runs Claude Code, Codex, Antigravity CLI and nine more on the plans you already pay for. Put them in one channel, where they hand each other work and ask you when the decision is yours.</p>
      <div className="site-cta">
        <a className="site-btn site-btn-primary" href={MAC_DOWNLOAD} data-windows={WINDOWS_DOWNLOAD}><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M8 1v10m-4-4 4 4 4-4M2 12v2h12v-2" /></svg><span>Download for macOS</span></a>
        <a className="site-btn site-btn-secondary" href="/docs/quickstart">Quickstart<Arrow /></a>
      </div>
      <p className="site-fine">Free and open source. For Macs with Apple Silicon, with a <a href="#download">Windows preview</a>.</p>
    </section>

    <div className="site-shot"><Scene name="hero" /></div>

    <section className="site-agents" aria-labelledby="agents-title">
      <h2 id="agents-title">Twelve agents. One branch to merge.</h2>
      <p>They work on the same project, in the same conversation if you like. <a href="/docs/compatibility">What each one supports</a></p>
      <Scene name="flow" />
      <ul>{AGENTS.map(({ id, name }) => <li key={id}><AgentGlyph id={id} name={name} size={18} />{name}</li>)}</ul>
    </section>

    <Scenes ids={["channel", "switch", "compare", "review"]} />

    <section className="site-section" aria-labelledby="jobs-title">
      <div className="site-section-head"><h2 id="jobs-title">Work worth handing over</h2></div>
      <ul className="site-more site-jobs">{JOBS.map(({ title, text, href, guide }) => <li key={title}><a href={href}><strong>{title}</strong><span>{text}</span><em>{guide}<Arrow /></em></a></li>)}</ul>
    </section>

    <section className="site-section" aria-labelledby="yours-title">
      <div className="site-section-head"><h2 id="yours-title">No new account. No new bill.</h2><p>Capsule is free under the MIT license, and <a href={REPO}>all of its code is on GitHub</a>.</p></div>
      <div className="site-yours">{YOURS.map(({ title, text }) => <div key={title}><h3>{title}</h3><p>{text}</p></div>)}</div>
    </section>

    <section className="site-section site-asked" aria-labelledby="asked-title">
      <div className="site-section-head"><h2 id="asked-title">Questions</h2></div>
      <div><Questions home /><a className="site-text-link" href="/faq">All questions<Arrow /></a></div>
    </section>

    <section id="download" className="site-section site-download" aria-labelledby="download-title">
      <div className="site-section-head"><h2 id="download-title">Start with the agent you already have</h2><p>Install Capsule, sign in to one agent and open a project. <a href={releaseUrl(RELEASE)}>What’s in {RELEASE}</a></p></div>
      <div className="site-download-grid">
        <article>
          <div><h3>macOS</h3><p>Apple Silicon. Signed and notarized.</p></div>
          <a className="site-btn site-btn-primary" href={MAC_DOWNLOAD}>Download for macOS</a>
          <p className="site-fine">Open the disk image and drag Capsule to Applications. Or use Homebrew: <code>brew install --cask realbakari/tap/capsule</code></p>
        </article>
        <article>
          <div><h3>Windows <span className="site-tag">Preview</span></h3><p>Windows 10 and 11, x64. Unsigned.</p></div>
          <a className="site-btn site-btn-secondary" href={WINDOWS_DOWNLOAD}>Download for Windows</a>
          <p className="site-fine">Windows may warn about an unknown publisher. <a href="/docs/windows">Installing the preview</a></p>
        </article>
      </div>
      <details className="site-source">
        <summary><span>Build from source</span><Chevron /></summary>
        <div className="site-source-body">
          <p>Needs Node.js 22 or newer and pnpm 10 or newer.</p>
          <div className="site-clone"><code>{CLONE_COMMAND}</code><button type="button" className="site-copy" aria-label="Copy the build command" hidden>
            <span className="site-icon-swap"><CopyIcon size={15} /><CheckIcon size={15} /></span>
          </button></div>
          <p className="site-fine" role="status">Installs dependencies and starts Capsule.</p>
          <a className="site-text-link" href={`${REPO}/blob/main/CONTRIBUTING.md`}>Contributor setup<Arrow external /></a>
        </div>
      </details>
    </section>
  </SiteShell>;
}
