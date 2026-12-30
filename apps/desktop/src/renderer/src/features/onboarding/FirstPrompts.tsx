import { useComposerDraft, useWorkspace } from "../../lib/workspace";
import { focusComposer } from "./focus-composer";
import "./onboarding.css";

interface FirstPrompt { label: string; prompt: string }

const FOR_AN_EMPTY_FOLDER: FirstPrompt[] = [
  { label: "Make a web page", prompt: "Make a simple web page. Ask me what it is about first, then build it and show it to me." },
  { label: "Build a small tool", prompt: "Help me build a small tool. Ask me what it should do, make the simplest version that works, then show me how to use it." },
  { label: "Plan an idea", prompt: "I have an idea for a project. Ask me about it one question at a time, then write a short plan. Don't build anything yet." },
];
const FOR_EXISTING_WORK: FirstPrompt[] = [
  { label: "Explain this project", prompt: "Explain what this project does, how its main parts fit together and how to run it. Don't change anything." },
  { label: "Get it running", prompt: "Find out how to run this project, start it, and show me the result. If something is missing, tell me before you install it." },
  { label: "Suggest three small fixes", prompt: "Suggest three small, safe improvements to this project, with a sentence on each. Wait for me to pick one before you change anything." },
];

/**
 * Something to say first, in a project that has no conversations yet. A press
 * fills the message box and sends nothing, so it can be read and changed.
 */
export function FirstPrompts() {
  const { project, session, sessions, files, setDraft } = useWorkspace();
  const { draft } = useComposerDraft();
  const first = Boolean(project?.workingDirectory) && project?.name !== "Inbox"
    && !sessions.some((item) => item.projectId === project?.id && item.id !== session?.id);
  if (!first) return null;
  // The row keeps its place while the folder is read and once something is typed, so the message box never moves.
  return <ul className="first-prompts" aria-label="Ideas for a first message" data-shown={files && !draft.trim() ? "" : undefined}>
    {(files?.length === 0 ? FOR_AN_EMPTY_FOLDER : FOR_EXISTING_WORK).map(({ label, prompt }) => <li key={label}>
      <button type="button" className="chip" onClick={() => { setDraft(prompt); focusComposer(); }}>{label}</button>
    </li>)}
  </ul>;
}
