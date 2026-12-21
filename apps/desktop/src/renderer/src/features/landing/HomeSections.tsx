import { AgentGlyph } from "../shell/AgentGlyph";
import { ClockIcon, UsersIcon, ColumnsIcon, GitPullRequestIcon, SparkIcon, TerminalIcon } from "../shell/icons";
import { Arrow } from "./SiteShell";
import { AGENTS, RELEASE, RELEASE_DATE } from "./site-content";

export function AgentStrip() {
  return <section className="agent-strip" aria-label="Supported agents">
    <a className="site-text-link" href="/docs/providers#installing-and-signing-in">Supported agents<Arrow /></a>
    <ul>{AGENTS.slice(0, 6).map(({ id, name }) =>
      <li key={id}><AgentGlyph id={id} name={name} size={22} />{name}</li>)}</ul>
  </section>;
}

const cases = [
  { icon: UsersIcon, title: "Plan with your team", guide: "channels", text: "Bring an agent into a shared channel to turn a discussion into a task." },
  { icon: ColumnsIcon, title: "Coordinate a release", guide: "board", text: "Run independent tasks together. Queue the next step until you’ve reviewed the work it depends on." },
  { icon: SparkIcon, title: "Share project knowledge", guide: "skills", text: "Save your team’s coding conventions as a skill in the repository." },
  { icon: TerminalIcon, title: "Trace a failing test", guide: "projects-and-previews", text: "Send the stack trace to your agent and check the fix in the same workspace." },
  { icon: GitPullRequestIcon, title: "Ship a change", guide: "review", text: "Leave feedback on a line of code, commit the fix, and open a pull request." },
  { icon: ClockIcon, title: "Automate daily checks", guide: "automations", text: "Schedule a regression check and start each morning with the results." },
];

export function UseCases() {
  return <section className="home-section" aria-labelledby="use-cases">
    <div className="home-heading"><h2 id="use-cases">How teams use Capsule</h2><a className="site-text-link" href="/features">All features<Arrow /></a></div>
    <div className="home-cases">{cases.map(({ icon: Icon, title, guide, text }) =>
      <a key={guide} href={"/docs/" + guide}>
        <Icon size={22} /><h3>{title}<Arrow /></h3><p>{text}</p>
      </a>)}</div>
  </section>;
}

export function ReleaseHighlights() {
  const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }).format(new Date(RELEASE_DATE));
  return <section className="home-section" aria-labelledby="latest-update">
    <div className="home-heading"><h2 id="latest-update">Latest release</h2><a className="site-text-link" href="/updates">Full changelog<Arrow /></a></div>
    <a href="/updates" className="home-release">
      <time dateTime={RELEASE_DATE}>{date}</time><strong>{RELEASE}</strong>
      <span>Find requests in the menu bar, commit from Review, and browse installed skills.</span>
    </a>
  </section>;
}
