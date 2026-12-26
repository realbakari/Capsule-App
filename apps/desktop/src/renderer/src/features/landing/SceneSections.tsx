import type { ComponentType } from "react";
import { Arrow } from "./SiteShell";
import { BoardScene } from "./scenes/BoardScene";
import { CompareScene } from "./scenes/CompareScene";
import { PhoneScene } from "./scenes/PhoneScene";
import { ReviewScene } from "./scenes/ReviewScene";
import { guidePath } from "./site-content";

interface SceneSection {
  id: string;
  title: string;
  text: string;
  /** What else it does, for the features page. */
  points: readonly string[];
  guide: { file: string; label: string };
  scene: ComponentType;
  /** The scene takes the whole column, under its words. */
  wide?: boolean;
}

const SECTIONS: readonly SceneSection[] = [
  {
    id: "review", title: "Comment on a line and get it fixed", scene: ReviewScene,
    text: "Leave a note on any line in Review and add it to your next message. The agent gets the file, the line and what you wrote.",
    points: ["Keep, unstage or reject each block of changes.", "See the whole branch, one commit or a single turn.", "Commit, push and open a pull request from the same panel."],
    guide: { file: "review.md", label: "Reviewing changes" },
  },
  {
    id: "board", title: "Queue work behind other work", scene: BoardScene, wide: true,
    text: "Choose the cards a task depends on. It waits until you mark them done, then starts on its own.",
    points: ["If an earlier card fails, the next one waits and says what blocked it.", "In a Git project, each card gets its own worktree unless you turn that off.", "One board can show every project."],
    guide: { file: "board.md", label: "Using the board" },
  },
  {
    id: "phone", title: "Answer from your iPhone", scene: PhoneScene,
    text: "Agents keep running on your computer. When one needs a decision, read the command and allow or deny it from your phone. The iPhone and iPad app is in development.",
    points: ["Deny a request and say what to do instead.", "Send a message into a running turn.", "Revoke a paired phone at any time."],
    guide: { file: "mobile-app.md", label: "Pairing a phone" },
  },
  {
    id: "compare", title: "Give one task to two agents", scene: CompareScene,
    text: "Each agent works in its own worktree. Compare what they changed and whether the checks passed, then keep one.",
    points: ["Run up to four, or one agent on different models.", "See how each one changed the same file.", "The one you keep is applied to your folder, uncommitted."],
    guide: { file: "best-of-n.md", label: "Comparing agents" },
  },
];

export function SceneSections({ detailed = false }: { detailed?: boolean }) {
  return SECTIONS.map(({ id, title, text, points, guide, scene: Scene, wide }) => <section key={id} className="scene-section" data-wide={wide} aria-labelledby={`scene-${id}`}>
    <div className="scene-copy">
      <h2 id={`scene-${id}`}>{title}</h2>
      <div>
        <p>{text}</p>
        {detailed ? <ul>{points.map((point) => <li key={point}>{point}</li>)}</ul> : null}
        <a className="site-text-link" href={guidePath(guide.file)}>{guide.label}<Arrow /></a>
      </div>
    </div>
    <Scene />
  </section>);
}
