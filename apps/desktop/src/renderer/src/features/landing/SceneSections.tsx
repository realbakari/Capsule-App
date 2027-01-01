import { Arrow } from "./SiteShell";
import { Scene, type SceneName } from "./scenes/Scene";
import { guidePath } from "./site-content";

interface SceneSection {
  id: SceneName;
  title: string;
  text: string;
  /** What else it does, for the features page. */
  points: readonly string[];
  guide: { file: string; label: string };
  /** The scene takes the whole column, under its words. */
  wide?: boolean;
}

const SECTIONS: readonly SceneSection[] = [
  {
    id: "channel", title: "Put them in a channel. They hand each other work.", wide: true,
    text: "Name an agent and it starts. It can pass a task to another, have its work checked, and write @you when the decision is yours.",
    points: ["Up to eight agents from different makers, each in its own project.", "See who has each task, what they changed, and who is working now.", "After 20 turns among themselves, they stop and wait for you."],
    guide: { file: "channels.md", label: "Channels" },
  },
  {
    id: "switch", title: "Hit a limit? Let another agent finish.", wide: true,
    text: "Pick a different agent in the message box and keep going. It gets your messages and the replies so far, and works on the same files.",
    points: ["Change the agent, the model or the effort between any two turns.", "Or have Capsule send the message again when the limit resets.", "See how much of your Claude Code and Codex limits you have used."],
    guide: { file: "composer.md", label: "Switching agents" },
  },
  {
    id: "review", title: "Comment on a line. It comes back fixed.", wide: true,
    text: "Read the diff beside the conversation and leave a note where something is off. For a second opinion, ask a different agent to review the work.",
    points: ["Keep or reject each block of changes.", "Send a reviewer’s findings back to the agent that wrote the code.", "Commit, push and open a pull request from the same panel."],
    guide: { file: "review.md", label: "Reviewing and committing" },
  },
  {
    id: "board", title: "Line up what comes next", wide: true,
    text: "Put tasks on a board and say which ones wait for others. When you mark a card done, the work behind it starts.",
    points: ["If an earlier card fails, the next one waits and says what blocked it.", "In a Git project, each card gets its own worktree unless you turn that off.", "One board can show every project."],
    guide: { file: "board.md", label: "Using the board" },
  },
  {
    id: "phone", title: "Answer from your iPhone",
    text: "Agents keep running on your computer. When one needs a decision, read the command and allow or deny it from your phone. The iPhone and iPad app is in development.",
    points: ["Deny a request and say what to do instead.", "Send a message into a running turn.", "Revoke a paired phone at any time."],
    guide: { file: "mobile-app.md", label: "Pairing a phone" },
  },
  {
    id: "team", title: "Put them on one team", wide: true,
    text: "Give one goal to up to four agents from different makers. The lead splits the work, they write to each other, and they come to you when a decision is yours.",
    points: ["Read every message on the team’s board, and write on it yourself.", "Name an agent in a message to start a turn for it.", "After 20 turns on its own, the team waits for you."],
    guide: { file: "teams.md", label: "Agent teams" },
  },
  {
    id: "compare", title: "Let two agents try it. Keep the better one.", wide: true,
    text: "Send one prompt to both. Each works in its own copy of the project, so you can compare the changes and the test results before you choose.",
    points: ["Run up to four, or one agent on different models.", "See how each one changed the same file.", "The one you keep is applied to your folder, uncommitted."],
    guide: { file: "best-of-n.md", label: "Comparing agents" },
  },
];

/** Scenes beside their words, in the order asked for. `detailed` adds what else each one does. */
export function Scenes({ ids, detailed = false }: { ids: readonly SceneName[]; detailed?: boolean }) {
  return ids.map((wanted) => {
    const { id, title, text, points, guide, wide } = SECTIONS.find((section) => section.id === wanted)!;
    return <section key={id} className="scene-section" data-wide={wide} aria-labelledby={`scene-${id}`}>
      <div className="scene-copy">
        <h2 id={`scene-${id}`}>{title}</h2>
        <div>
          <p>{text}</p>
          {detailed ? <ul>{points.map((point) => <li key={point}>{point}</li>)}</ul> : null}
          <a className="site-text-link" href={guidePath(guide.file)}>{guide.label}<Arrow /></a>
        </div>
      </div>
      <Scene name={id} />
    </section>;
  });
}
