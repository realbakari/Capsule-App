import { useState } from "react";
import { FOLDER_REQUIRED } from "../../lib/harness-preflight";
import { useWorkspace } from "../../lib/workspace";
import { NewProjectDialog } from "../onboarding/NewProjectDialog";
import { CloneRepositoryDialog } from "../shell/CloneRepositoryDialog";

/**
 * An empty thread with no folder: why that matters for the agent picked, and
 * the ways to give it one. A named project gets the folder attached to it; with
 * no project, or the Inbox, a new folder, one already here or a cloned
 * repository becomes a project of its own.
 * Picking a folder is a dialog on the computer running Capsule, so a paired
 * device gets the words without the buttons.
 */
export function EmptyThreadFolder() {
  const { api, project, sendBlockReason, pickProjectDirectory, createProjectFromFolder } = useWorkspace();
  const [adder, setAdder] = useState<"new" | "clone">();
  const named = Boolean(project && project.name !== "Inbox");
  const local = api.isDesktop !== false;
  return <>
    <p>
      {named
        ? "Attach a folder so the agent can read files, run git, and make changes."
        : sendBlockReason === FOLDER_REQUIRED
          ? "Agents work inside a folder on this computer. Start a new one, or open one you have."
          : "Start typing, or open a folder when the work needs one."}
    </p>
    {local ? <div className="actions">
      {named
        ? <button className="send" onClick={() => void pickProjectDirectory()}>Attach folder</button>
        : <>
          <button className="send" onClick={() => setAdder("new")}>New project</button>
          <button className="chip" onClick={() => void createProjectFromFolder()}>Open a folder</button>
          <button className="chip" onClick={() => setAdder("clone")}>Clone a repository</button>
        </>}
    </div> : null}
    {adder === "new" ? <NewProjectDialog onClose={() => setAdder(undefined)} /> : adder ? <CloneRepositoryDialog onClose={() => setAdder(undefined)} /> : null}
  </>;
}
