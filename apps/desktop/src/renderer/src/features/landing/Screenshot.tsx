/** Real windows of the app with sample work in them, from `assets/screenshots`. */
const SHOTS = {
  conversation: "Capsule on a Mac. Claude Code has added a rate limit to a checkout and says that 148 tests pass. The sidebar lists conversations with Claude Code and Codex from three projects.",
  review: "Capsule on a Mac with Review open beside the conversation. It shows three changed files, a diff with Keep and Reject, and buttons to commit, push and open a pull request.",
};

/** One picture for each theme. The stylesheet shows the one that fits, and the browser does not load the other. */
export function Screenshot({ name }: { name: keyof typeof SHOTS }) {
  return <div className="site-screenshot">{(["light", "dark"] as const).map((theme) => <img key={theme} data-for={theme} src={`/pictures/${name}-${theme}.webp`} alt={SHOTS[name]} width={2000} height={1116} loading="lazy" />)}</div>;
}
