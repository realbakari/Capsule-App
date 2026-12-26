import path from "node:path";
import { repositoryRoot } from "@capsule/filesystem";

export interface FolderUser {
  /** The folder it works in. */
  cwd: string;
  /** What to call it: a conversation's title or an action's name. */
  name: string;
  kind: "agent" | "action";
}

/**
 * Who is working in the same checkout as `cwd`. Compared by the checkout's top
 * folder: a project can be a subfolder, and two of them can share a branch. A
 * worktree kept inside the project folder is a checkout of its own.
 */
export async function checkoutUser(cwd: string, users: readonly FolderUser[]): Promise<FolderUser | undefined> {
  if (users.length === 0) return undefined;
  const top = async (folder: string) => path.resolve(await repositoryRoot(folder));
  const mine = await top(cwd);
  for (const user of users) if (await top(user.cwd) === mine) return user;
  return undefined;
}

export function checkoutBusyMessage(user: FolderUser, change: string): string {
  return user.kind === "agent"
    ? `“${user.name}” is still working in this folder. Stop it or wait for it to finish, then ${change}.`
    : `The action “${user.name}” is still running in this folder. Stop it, then ${change}.`;
}
