# Review, worktrees and Git

How Capsule reads and changes a person's repository: the Review panel, commits,
pull requests, worktrees, checkpoints and the checks behind a finished turn. The
rest of the interface is in [desktop.md](./desktop.md).

| Owner | Holds |
| --- | --- |
| `packages/filesystem` | Every local Git process, diffs, checkpoints, worktrees, Apply to local |
| `packages/core/src/checkout-use.ts` | Who is using a checkout, and refusing a write while they are |
| `packages/core/src/branching.ts` | Restore, redo and fork |
| `apps/desktop/src/main/git-args.ts` | Validation of Git arguments that arrive over IPC |
| `features/shell/ReviewCommitForm.tsx`, `ReviewGitActions.tsx` | The commit form, and push, pull and pull request actions |
| `features/review/`, `features/pull-request/`, `features/worktree-base/`, `features/apply/` | Their dialogs and lists, in the renderer |

## What a diff compares

Review shows one of six scopes (`DIFF_SCOPES`): Uncommitted, Staged, Unstaged,
Branch, Commit, or one turn. `turnDiff` and `gitScopedDiff` are read channels,
and one component, `ReviewDiff`, draws them all.

- **Turn, Branch and Commit are read only.** Their hunks describe a past state,
  so staging one would act on something else.
- **A turn choice lasts for the window only.** Reopening Review on an old turn
  would read as the current state. The base for Branch is kept per project in
  `capsule.reviewBase.v1`.
- **Branch measures from the newer copy.** Of the local branch and `origin`'s
  copy, the one HEAD left later is the base, or merged work would show as this
  branch's own. A worktree uses the branch it started from (`reviewBase`).
- **A saved diff never falls back to the current status.** If the checkpoint is
  missing, Review says so, because today's changes are not that turn's.
- **Size never fails a diff.** `readReviewPatch`
  (`packages/filesystem/src/review-diff.ts`) lists what it left out. A new file
  over 1 MB is marked too large, and untracked files stop at 200 or 8 MB. The
  whole patch has a 16 MB budget.
- **Untracked files are shown through a copied index** with intent-to-add. The
  person's index is never written by a read.

Git output is parsed with NUL separators, literal pathspecs, fixed prefixes, no
colour and `--submodule=short`. Hunks are consumed by the line counts they
declare, so a changed line that starts with `--` or `++` is not taken for a file
header.

The list draws 10 files at a time and 160 rows per file, inside a first budget
of 640 lines. Pages and folds are keyed by path, status and occurrence, so a
refresh keeps the reader's place. A lock file (`isLockFile`) starts folded when the
list holds other files, since nobody reads one ahead of the change that caused it.

### Viewed marks and notes

- A viewed mark is stored with the file's hash in `capsule.review.viewed.v1`.
  A file that changes becomes unviewed. The store keeps 40 conversations and
  1,000 marks in each.
- Line notes (`lib/review-comments.ts`) appear only where the path, side, line
  number and text all match. A note on a line that moved is not shown against
  other code.

### Design notes

- `designNotes` (`packages/shared/src/design-notes.ts`) reads the added lines of
  stylesheets and components. It runs no agent and costs nothing. It reports each
  kind of sign once per file.
- **It holds only what a pattern can tell for certain.** Hierarchy, spacing and
  missing states need judgment, so they are in the reviewer's prompt
  (`second-opinion.ts`) and in `DESIGN_GUIDE`, sent with the first message.
- **The depth is read, not sent.** `read_guide` on `capsule-notes` returns one
  built-in skill, or one chapter of a longer one, by its name in `GUIDES`. A
  conversation pays only for the list of names until the work needs one. `read_guide` is
  marked to load in full, and `GUIDES_HINT` names guides by the moment they are for: an
  agent that saw only the tool's name, or only that guides exist, opened none. A test
  fails when a shipped file has no name there. A tool also works where a
  file path would ask for approval. Skills in a `.capsule` folder come through it too, because no agent
  looks there by itself. The first message lists them. A project's own are read from its
  trusted folder and never from a worktree, which can hold a stranger's branch. The Gateway route has no Capsule tools and gets
  the short guide alone.
- Every note says what to do instead, because a bare ban plants what it bans.
- A note is folded away and never blocks a commit. The person may have meant it.

### Acting on part of a file

Each hunk can be kept (staged), unstaged or rejected.

- **Every part is checked before any is applied.** If the working tree refuses
  after the index changed, the index part is reversed.
- **The actions are off while whitespace is ignored.** A `-w` patch does not
  apply.
- **A UTF-16 file is converted to be read** (`utf16-diff.ts`), because Git calls
  it binary. Its hunks follow Git's "Binary files" line, which the parser reads
  as `converted`, and offer no actions: Git cannot apply UTF-8 lines to it. Saved
  turns and pull requests still show such a file as binary.
- A rename moves only with Keep. `gitCheckHunks` takes at most 200 hunks.
- Reject on a saved turn works only for the newest settled run.

## Checking the work

One project action can be the project's check (`check: true`).

- `ReviewCheck` sits above the commit form and shows the result for the
  conversation's last finished turn. Without a check it shows nothing.
- **A result covers one turn's files.** If the files changed since, the check
  runs in the terminal, because `verifyRun` cannot certify them.
- `AfterTurnCheck` (`packages/core/src/after-turn-check.ts`) runs the check after
  a turn that changed files, when `checkAfterTurn` is on. It queues a failure as
  a follow-up, at most three in a row until the check passes or the person
  writes.
- **`checkAfterTurn` is read only from this computer's own copy of an action.**
  `capsule.json` cannot set it, so opening a repository never starts running its
  commands. The copy also fixes the command, so a later change to the file does
  not run by itself.

## Commit, push and pull

`ReviewCommitForm` is the only commit form. **Commit…** in the palette opens
Review and calls `requestCommit()` (`lib/commit-draft.ts`), which leaves a pull
request or past turn for the working tree.

- **When something is staged, only that is committed.** Otherwise the form takes
  every changed file, with a folded **Files to commit** list to narrow it. A
  chosen list uses `commit --only`. `git add -A` is never run before a commit of
  staged files, because it would widen what the person chose.
- **A failed commit keeps the message**, and puts back what was staged of the
  chosen files, partly staged ones included. Messages are kept per folder in
  `capsule.commitMessages`, up to 40.
- **With `commit.cleanup=strip`, a line that starts with the comment character
  is kept.** Another character marks comments for that one commit, so Git still
  strips the lines of a hook that asks which one is in use.
- `commitPlan` reports unmerged files as conflicts and offers no commit.
- Commit and remote commands each have 10 minutes, because hooks can run a whole
  test suite.
- **A command that rewrites the folder has 10 minutes**, a branch switch
  included, because one stopped part-way leaves it half written. A failed
  `post-checkout` hook does not undo a switch, so it is a note, not an error.
- `remoteCommandFailure` gives advice for refusals it knows and otherwise quotes
  the host's `remote:` lines, without addresses, codes or keys.
- A missing `gh` is looked for again after 30 seconds, since one slow answer is
  not proof that it is absent.
- **Upstream counts are used only when the upstream has the same branch name.**
  A branch cut from `main` would otherwise look ready to push to it.
- **A push to the default branch asks for its own yes.** The engine refuses
  without `toDefaultBranch`, whatever the renderer does.
- **Pull is `--ff-only`.** Rebase happens only by choice, and a rebase that
  conflicts is aborted.
- A pull whose remote branch is gone names that branch.
- **A branch Git has open in a worktree whose folder is missing is reported as
  `missingWorktrees`, not `checkedOutElsewhere`.** Capsule never prunes the
  record: the folder may be on a drive that is not connected.
- `gitFetch` runs when Review opens, at most every 2 minutes, or 10 after a
  failure. It never prompts for credentials.
- `gitFailure()` must be read right after an action returns false. The next
  action replaces it.

A trusted paired device can commit and push. It cannot discard, pull, change
branch or force push. See `CONTROL_CHANNELS` in
`packages/shared/src/ipc-scopes.ts`.

## Pull requests

Capsule uses local `git` and the `gh` CLI. It has no GitHub sign-in of its own
and stores no GitHub token.

### Reading

- The list holds 50 and is cached for 2 minutes.
- The list asks whether the signed-in person's review is wanted
  (`viewerLatestReviewRequest`) in the same request as the stacks, so on github.com only.
- A failed read backs off from 30 seconds, or 60 when rate limited, up to 15
  minutes. Refresh skips the ordinary wait but not a rate limit.
- A read retries once on 502, 503 or 504. **A write never retries**, because the
  first attempt may have landed.
- Empty JSON from `gh` counts as a failed read, not as an empty list.
- **A branch's pull request is looked up by owner and branch** as well as by
  branch, so one opened from a fork is found.
- **A host that `gh` has no account on gets no pull request button.** A pull
  request form that pushed first and failed after would be worse than none.
- GitHub refuses the diff of a very large pull request. The diff is then worked
  out from the fetched commits, and files past the limit are named.
- An unknown reading changes nothing on the conversation's saved mark
  (`Session.pullRequest`), which only `setSessionPullRequest` writes.
- Host Markdown is normalised. No HTML is injected and no remote image loads.
- Raw remote output is never shown, since it can contain a URL with a credential.

### Acting

- **Capsule fixes and merges by itself only what the signed-in person opened**
  (`viewerDidAuthor`). A pull request checked out to look at is watched and left
  alone. While GitHub does not say whose it is, nothing is done.
- A fix whose turn could not start counts as one of the three tries.
- **Every action names what was on screen.** `gitPullRequestAction` (merge,
  ready, close, rerun) carries the URL, number and head commit, reads them again
  first, and merges with `--match-head-commit`.
- **Every action asks, and is sent once.** No agent tool reaches these channels.
- **Checks have passed only when nothing required is missing.** GitHub lists a
  check once it has started. When all of them passed and `mergeState` is
  `BLOCKED`, `required-checks.ts` reads the base branch's rules and protection
  (kept for five minutes) and adds the missing names as pending. If the rules
  cannot be read and no review explains the block, `checks` is `pending`.
- Merging or rebasing a stack works on github.com only.
- A review submitted from Capsule (`gitSubmitPullRequestReview`) is pinned to a
  commit and is available on the desktop only.
- Review threads are read over GraphQL. Capsule does not reply to or resolve
  them.
- The description starts with the checks that passed on the commit's own tree
  (`checkedLine` in `core/git-text.ts`). A check counts when the tree it ran on,
  before and after, is the tree of `HEAD`, and Git recorded every file. The writer
  is never shown the line, and `withChecked` puts it back once.
- The new pull request form sends the text exactly as shown. Project writing
  instructions (`prInstructions`) guide the draft and never go into the body.
- Prompts for failed checks or review comments are built from sanitised text,
  with at most eight items. Checks are linked, not quoted, because a log is
  untrusted text.

### Watching

`prWatches` holds one watch per checkout, keyed by project and folder, so
worktree threads do not end each other's. It works in the checkout of the
conversation that started it, one reading at a time. Stop, or deleting the
thread, pauses that checkout only and makes any late result invalid. What was done about a pull request is kept by its address in
`prHistory`: a failure is named by its commit, so the same check failing after a
push is asked about again and the same reading is not. Checks that read pending
forget the commit, so a re-run that fails again is a new failure. After three requests in a
row the watch says so and stops asking until the checks have passed. A required
check that has not started counts as pending, so it neither resets that count nor
lets an automatic merge go ahead.

## Folders

| Field | Meaning |
| --- | --- |
| `projects.workingDirectory` | The primary folder. Git works here. |
| `extra_folders` | More folders for the same project |
| `sessions.working_directory` | Where this conversation runs |
| `sessions.workspace_mode`, `worktree_branch` | Whether it has its own worktree, and which branch |

- File calls accept any folder attached to the project as `root`. Git stays on
  the primary folder.
- A conversation with no project lives in the Inbox, at `~/Documents/Capsule`.
- Opening a folder always opens its own project. It never replaces the folder of
  the current one.
- The project's folder and its worktrees are different checkouts. Read the
  conversation's folder first and the project's second.

## Worktrees

Worktrees live under the app's data folder, or under `worktreesDirectory`, which
must be absolute and not the root of a drive. Cleanup uses the path recorded when
the worktree was made, so changing the setting orphans nothing.

- **The workspace of a conversation can change only before it has messages, runs
  or a live agent.** An agent process keeps the folder it started in.
- **A subfolder project keeps its subfolder.** The worktree is made at the top of
  the repository and the conversation runs in the matching folder
  (`worktreeTop`).
- Submodules the project's folder has are filled in the new worktree. One the
  person never fetched stays empty.
- A setup action can hold the first turn (`setup-wait.ts`). That wait is kept in
  memory only.

### Base

A worktree starts from a resolved commit. The default is `origin/HEAD`, then
`origin/main` or `origin/master`, then `HEAD`. Only `origin` is consulted.

- `--no-track` is always passed. Without it, the default branch becomes the
  upstream and a plain push goes there.
- A fetch has 15 seconds and counts as fresh for 5 minutes per ref. When it
  fails, the local copy is used and the interface says so.
- `listWorktreeBases` is a read and never fetches.
- A pull request's own branch is reused when it is only behind and nobody has it
  checked out (`canReuseBranch`). Otherwise the second branch's push goes to the
  pull request's branch (`trackPullRequest`).
- `setSessionWorktreeBase` uses `reset --keep`. It is refused when the worktree
  has changes or commits of its own, or when the new base lacks the project's
  subfolder. Submodules move to the commits the new base records.
- Names from the renderer pass `parseGitRefName` at the IPC boundary. A branch
  checkout ends with `--`, so a name can never be read as a path.

### From a pull request or an issue

- A pull request is fetched from `refs/pull/<n>/head` into
  `refs/capsule/pull/<n>`, which branch lists hide. No remote is added, and `gh`
  is not used for the checkout.
- Whether it belongs to this repository is decided by comparing commits.
- Issues come from `gh issue list`, up to 100. The channel is a write, because it
  shows content a read-only viewer could not otherwise reach.
- Issue and pull request text is fenced as untrusted. The prompt goes into the
  draft and is never sent for the person.

### Removing one

- `inspectSessionRemoval` lists what would be lost, and `removeWorktree` reads it
  again at the time of removal. Work left uncommitted keeps the worktree.
- **A merge, rebase, cherry-pick or revert in progress keeps it too**, and it is
  not set aside. Git holds what a rebase stashed inside the worktree's own data,
  where neither status nor a snapshot shows it.
- `endWorkIn` waits up to 5 seconds for work in the folder to finish.
- **Files Git ignores go to the Trash, never straight to deletion.** They are
  gathered in one folder first. On a full disk there is no room for that folder,
  so they move one by one, after a check that Git has not locked the worktree.
- If Git lets go of a worktree but cannot empty its folder, the leftovers also
  go to the Trash. They may hold something written since. When the Trash refuses
  them, the removal fails and says what is left, and a later try finishes it.
- **On Windows, links to folders are taken out first**, because some versions of
  Git empty the folder a junction leads to. If Git then refuses, they go back.

## Apply to local

Apply to local brings a worktree's changes into the project's own checkout. It is
owned by `packages/filesystem/src/apply-to-local.ts`. `applyWorktreeToLocal` and
`undoApplyToLocal` are writes, and `worktreeApplyStatus` is a read. It works the
same on every route.

- **The whole state since the merge base is applied as one binary patch**,
  committed or not.
- **The person's index is never written.** The patch goes through
  `git apply --3way` against a private index, so changes arrive unstaged and
  anything already staged stays staged. A patch Git refuses is rolled back.
- **It is refused** during a merge, rebase, cherry-pick or revert, with unmerged
  files, while the conversation's own turn runs, or while any agent works in the
  checkout. A checkout with other changes is allowed.
- It holds the same folder lease as a restore.
- **The undo point is a ref**, `refs/capsule/apply-undo/<session>/<epoch-ms>`. It
  is the only record, and it lists the paths that changed. Undo restores those
  paths and nothing else. Edits made after the apply are kept under
  `refs/capsule/apply-undone`. Both are deleted with the conversation.
- Conflicts leave ordinary Git markers. The dialog offers to open Review, ask the
  agent, or undo.
- It is hidden on paired devices.

Keeping a best-of-N candidate uses the same path. See
[Best-of-N candidates](./harness.md#best-of-n-candidates).

## Checkpoints

A checkpoint is a hidden Git ref that lets a turn be compared or restored. No
branch or history changes.

| Ref under `refs/capsule/checkpoints/<session>/` | Holds |
| --- | --- |
| `turn/0/<run-id>` | The state when a run ended |
| `base/<run-id>` | The state that run found, which its diff starts from |
| `compare/latest` | The state now, for Compare |
| `redo/<point>` | What a restore replaced |
| `set-aside/latest` | The worktree of a best-of-N candidate that was set aside |
| `paused/latest` | The snapshot of a paused worktree |

- Each checkpoint is a commit with no parent, written through a throwaway index.
  It appears in no history, and its ref keeps it from garbage collection.
- **Every ending takes one**, including Stop and failure. Without it the next
  turn would be blamed for the stopped turn's changes.
- A failed capture is retried once with 2 minutes. If it fails again, the reason
  is recorded and `turnDiff` rejects with it.
- Index locks are retried after 100 and 200 ms, for known lock errors only.
- A clean folder reuses `HEAD^{tree}`.
- **The index a snapshot ends with is kept for the next one** in
  `capsule/snapshot-index-<commit>`, in the worktree's own Git directory. The
  user's index does not know files that changed since they last staged, so Git
  would run each through its clean filter again every turn, which is slow with
  large file storage. The kept index is used only at the commit it was made at,
  and only when it can be made to hold exactly what a fresh one would. It is
  dropped if Git has cleaned up an object it names.
- **A read that runs out of time goes on for up to 10 minutes.** The snapshot
  still fails, but the next one waits for that read and starts from it. A slow
  filter stopped part-way would be stopped at the same place every turn.
- **A turn's checkpoint leaves out new files over 50 MB**, and the turn names
  them. A tracked file is always saved, whatever its size. Pausing and setting
  aside a worktree save every file, because they remove the folder.
- **On Windows, a snapshot leaves out what is behind a junction.** Git takes that
  link for a plain folder and would save files that belong to another one. Links
  Git knows as links are saved as links. `folder-links.ts` finds the others, and
  restore, Discard, Reject and Apply to local refuse or skip paths behind one.
- Index files a crash left behind are removed after an hour.
- **With `core.filemode` off, staged executable bits are copied into the
  snapshot.** Git reads that bit from the index there, and a fresh index would
  lose it.
- A patch is stored up to 512 KiB, with metadata up to 1 MiB and 2,000 files.

### Restore and redo

The interface offers files, the conversation, or both. The owner is
`packages/core/src/branching.ts`.

- **A redo point is written before anything changes.** Restore is refused while a
  run is live.
- **What leaves the conversation and the copy Redo needs are saved in one
  transaction.** If it fails, the files go back and nothing is removed.
- **Only the paths that differ from the checkpoint are written.** Git runs a
  file it writes through the repository's filters and line-ending rules, so
  writing one the turn never touched could change it.
- Git gets an index and a tree that hold only those paths. Naming them as
  pathspecs instead takes far longer in a large repository, because Git compares
  each with every file.
- Files go through a private index under a folder lock. The lock covers turns,
  checks, project actions and terminals, in overlapping folders too. It cannot
  cover an outside editor.
- **Edit from here refuses when its own checkpoint is missing.** Reaching for an
  older one would undo more than was asked.
- **Messages taken back are moved into the restore point, not flagged.** One query that
  forgot the flag would show a hidden turn.
- A new turn discards the redo points.
- How each route resumes afterwards is in
  [Forks and restores per route](./harness.md#forks-and-restores-per-route).

### Pausing a worktree

Pausing saves the worktree and removes its folder. The snapshot is a hidden ref
whose second parent is the staging tree. It is not a commit on the branch,
because the next push would publish it.

- Resuming keeps both the folder and the ref when anything differs from what was
  saved.
- `ThreadPauses` signals only processes Capsule started.
- `sendMessage` refuses while a conversation is paused.

## Turn verification

`TurnVerification` appears only when a project has a saved check or a run has
evidence. `verifyRun` and `cancelVerification` are writes and stay on the
desktop.

- **A finished turn and a verified turn are separate facts.** A check never runs
  by itself or when it is saved.
- **Missing evidence means unverified, not failed.**
- The working tree's revision is read before and after. A check that ran while
  files changed does not vouch for either state.

## Safety rules

- **Work and writes do not share a checkout.** `assertCheckoutFree` refuses a
  Git write while an agent, check or action uses the folder. There is no
  override.
- **One repository, one queue.** `inRepository` queues by the common Git folder,
  so worktrees of one repository share it. A read may run beside a waiting hook.
  A write never does. A snapshot may pass work in another worktree, but not in its
  own.
- `gitCancel` ends the process group Capsule started. It does nothing once a pull
  has begun to rewrite files, because stopping there leaves the tree half done.
- Capsule's own refs are written with hooks off. A person's hooks run only for a
  person's commit, push or pull.
- Discarding a file that Git has no copy of moves it to the Trash.
- **Paths go over standard input**, not on the command line, which has a length
  limit.
- Output that is parsed runs with `LC_ALL=C`. Hooks keep the person's language.
  A clone changes only the language of messages, since its progress is parsed.
- An error names the Git subcommand and never the full command line, which can
  hold a path or a URL.

### Reading status without getting in the way

- Optional locks are off, so polling never touches the index or blocks the
  person's own Git.
- `core.checkStat=minimal` is set because iCloud changes a file's ctime when it
  offloads it. On a checkout of 21,000 files that took status from 30 seconds to
  0.3.
- Files whose contents are only in iCloud are skipped (`isOffloaded`), since
  reading one downloads it. Line counts give up after 10 seconds.
- Status is not cached by time. A stale answer here leads to a wrong commit.
