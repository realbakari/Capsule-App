import fs from "node:fs";
import path from "node:path";

import type { FileEntry } from "@capsule/shared";
import { readPreviewFile } from "./preview.js";
import { assertPathContained, resolveProjectPath } from "./contained-path.js";
import { readBoundedFileSync } from "./bounded-read.js";

export { readBoundedFile, readBoundedFileSync, readFileStart, FileTooLargeError } from "./bounded-read.js";
export { previewCheckpoint } from "./checkpoint-preview.js";
export { applyHunk, checkHunks, readScopedDiff } from "./git-hunks.js";
export { readBranchPatch, readGitDiff, readReviewTargets } from "./review-diff.js";

export type { FileEntry };
export { changeGitOperation, operationName } from "./git-operation.js";
export { cancelGit, cancellableGit, inRepository, pastCancelling, repositoryRoot } from "./git-process.js";
export {
  clearFetchState,
  commitsSince,
  readRemoteBranches,
  pullRequestTemplate,
  recentSubjects,
  fetchRemote,
  pullCurrentBranch,
  pushCurrentBranch,
  readTracking,
  REMOTE_TIMEOUT,
  trackForkBranch,
} from "./git-sync.js";
export {
  cloneRepository,
  cloneRepositoryArgs,
  repositoryNameFromUrl,
  type CloneRepositoryResult,
} from "./clone.js";
export {
  attachmentPromptBlock,
  MAX_MESSAGE_ATTACHMENT_BYTES,
  MAX_MESSAGE_ATTACHMENTS,
  validateMessageAttachments,
} from "./attachments.js";
export {
  checkoutBranch,
  commitChanges,
  COMMIT_TIMEOUT,
  createBranch,
  initializeRepository,
  discardFile,
  readGitStatus,
  stageFile,
  unstageFile,
} from "./git.js";
export {
  clearGhCache,
  createPullRequest,
  createPullRequestArgs,
  enrichGitStatus,
  ghAvailable,
  parseLabels,
  setPullRequestListener,
  lastCommitSubject,
  listPullRequests,
  listIssues,
  parseIssueList,
  parsePullRequestDetail,
  readPullRequestDetail,
  readCommitDiff,
  mergePullRequest,
  mergePullRequestArgs,
  changePullRequest,
  mergePullRequestStack,
  rebasePullRequestStack,
  pullRequestBody,
  parsePullRequestList,
  pollPullRequest,
  pollPullRequestList,
  pullRequestListFailure,
  viewPullRequest,
  submitPullRequestReview,
  fetchPullRequest,
} from "./github.js";
export {
  captureCheckpoint,
  copyCheckpointRef,
  deleteCheckpointRef,
  threadSnapshotRef,
  readWorktreeRevision,
  checkpointNumstat,
  checkpointRef,
  deleteCheckpoints,
  diffCheckpoints,
  hasCheckpoint,
  isGitRepository,
  restoreCheckpoint,
  sameCheckpointFiles,
} from "./checkpoints.js";
export {
  applyUndoRef,
  applyWorktreeChanges,
  checkoutBlocker,
  deleteApplyRecords,
  latestApplyRecord,
  readApplyRecord,
  readWorktreeChangeCount,
  undoWorktreeApply,
} from "./apply-to-local.js";
export { detectSourceControlTools, type ToolStatus } from "./tooling.js";
export {
  listListeningPorts,
  listLocalServers,
  parseLsofPorts,
  parsePageTitle,
  probeLocalServer,
  type ListeningPort,
} from "./ports.js";
export {
  readAgentProcesses,
  readProcessTable,
  selectAgentPids,
  type AgentProcess,
  type ProcessRow,
} from "./process-tree.js";
export { readProjectFile } from "./project-file.js";
export { createWorktree, listWorktreeBases, rebaseFreshWorktree, removeWorktree, restoreWorktree, setAsideWorktree, type WorktreeResult } from "./worktrees.js";
export { readRemovalState, type MoveToTrash } from "./worktree-removal.js";
export { restorePausedWorktree, savePausedWorktree, type PausedWorktree, type ResumeOutcome } from "./pause-snapshot.js";
export { availableBranchName, checkoutPullRequestLocally, forkPushNote } from "./pull-request-checkout.js";
export {
  isSupportedProjectIcon,
  readProjectIconDataUrl,
  resolveProjectIconPath,
} from "./project-icons.js";
export { previewFromBytes, readPreviewFile } from "./preview.js";
export { searchContents } from "./search.js";

export class FilesystemAdapter {
  constructor(private readonly projectRoot?: string) {}

  resolve(target: string): string {
    // Without a project root there is nothing to contain paths against, and
    // falling back to process.cwd() silently sandboxed the adapter to whatever
    // directory the app happened to launch from. Refuse instead.
    if (!this.projectRoot) {
      throw new Error("Project has no working directory");
    }
    return resolveProjectPath(this.projectRoot, target);
  }

  list(relative = "."): FileEntry[] {
    const dir = this.resolve(relative);
    // Missing or inaccessible folders are failed reads, not empty listings.
    return fs.readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory() || entry.isFile() || entry.isSymbolicLink()).map((entry) => ({
      name: entry.name,
      path: path.posix.join(relative === "." ? "" : relative.replaceAll("\\", "/"), entry.name).replace(/^\//, ""),
      ...(entry.isSymbolicLink() ? this.linkKind(path.join(dir, entry.name)) : { type: entry.isDirectory() ? "directory" as const : "file" as const }),
    }));
  }

  /** A link is listed as what it points to. One that leaves the project, or leads nowhere, is named but never opened. */
  private linkKind(link: string): Pick<FileEntry, "type" | "link"> {
    let target: fs.Stats;
    try { target = fs.statSync(link); } catch { return { type: "file", link: "broken" }; }
    const type = target.isDirectory() ? "directory" : "file";
    // Both sides as they really are: the project itself may be reached through a link.
    try { assertPathContained(fs.realpathSync(this.projectRoot!), fs.realpathSync(link)); } catch { return { type, link: "outside" }; }
    return { type, link: "inside" };
  }

  /** A listing for the Files tree: the same entries, with the ones the project ignores marked. */
  async listForTree(relative = "."): Promise<FileEntry[]> {
    const entries = this.list(relative);
    const ignored = await ignoredPaths(this.resolve("."), entries.map((entry) => entry.path));
    return ignored.size === 0 ? entries : entries.map((entry) => (ignored.has(entry.path) ? { ...entry, ignored: true } : entry));
  }

  /*
   * Answers from the project's remembered file list, ranked.
   *
   * This used to walk the tree on every query, stop at a fixed depth, and
   * return whatever the walk reached first — so a deep file was invisible and
   * "index" in a large project answered with eighty arbitrary ones.
   */
  async search(query = "", limit = 80): Promise<FileEntry[]> {
    if (!this.projectRoot) return [];
    const root = this.resolve(".");
    if (!fs.existsSync(root)) return [];
    return rankFiles(await projectFiles(root), query, limit).map((file) => ({
      name: file.name,
      path: file.path,
      type: "file" as const,
    }));
  }

  read(relative: string): string {
    const file = this.resolve(relative);
    return readBoundedFileSync(file, 1_000_000, this.projectRoot).toString("utf8");
  }

  preview(relative: string) {
    return readPreviewFile(this.resolve(relative), relative.replaceAll("\\", "/"), this.projectRoot);
  }

  /*
   * Atomic, because this is how the editor and the agent write the user's own
   * source. A truncating write that fails halfway leaves them with an empty
   * file and no copy of what was in it.
   */
  write(relative: string, content: string): void {
    writeFileAtomic(this.resolve(relative), content);
  }
}
import { projectFiles, rankFiles } from "./file-index.js";
import { ignoredPaths } from "./ignored.js";
import { writeFileAtomic } from "./atomic-write.js";

export {
  clearFileIndex,
  projectFiles,
  rankFiles,
  readProjectFiles,
  scorePath,
  FILE_INDEX_TTL_MS,
  type RankedFile,
} from "./file-index.js";
export { writeFileAtomic } from "./atomic-write.js";
export { avatarsFor, clearAvatarCache } from "./avatars.js";
