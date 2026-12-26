import type { CapsuleRepositories } from "@capsule/database";
import { createSessionRecord } from "@capsule/sessions";
import { SECOND_OPINION_OPEN, secondOpinionPrompt, secondOpinionReturn, TEAM_WAKE_OPEN, type ChatMessage, type HarnessId, type Project, type Session, type SecondOpinionInput } from "@capsule/shared";

export interface SecondOpinionHost {
  repos: CapsuleRepositories;
  assertWorkAllowed(): void;
  requireProject(id: string): Project;
  refusal(harnessId: HarnessId): string | undefined;
  agentName(harnessId: string | undefined): string;
  isBusy(sessionId: string): boolean;
  /** The branch this conversation's own branch was cut from. */
  baseOf(session: Session): Promise<string | undefined>;
  send(sessionId: string, content: string): Promise<unknown>;
  followUp(sessionId: string, content: string): void;
  deleteSession(id: string): Promise<void>;
  emit(): void;
}

/** Another agent's review of a conversation's changes, in a conversation that asks before it does anything and starts in Plan. */
export class SecondOpinion {
  constructor(private readonly host: SecondOpinionHost) {}

  async start(input: SecondOpinionInput): Promise<Session> {
    this.host.assertWorkAllowed();
    const source = this.require(input.sessionId);
    if (this.host.isBusy(source.id)) throw new Error("Wait for this turn to finish, so the review reads finished work.");
    const refusal = this.host.refusal(input.harnessId);
    if (refusal) throw new Error(refusal);
    const project = this.host.requireProject(source.projectId);
    const request = askedFor(this.host.repos.listMessages(source.id));
    const review = createSessionRecord(project, {
      projectId: project.id,
      title: `Review: ${source.title}`,
      mode: source.mode,
      workingDirectory: source.workingDirectory,
      workspaceMode: source.workspaceMode,
    }, input.harnessId);
    review.harnessId = input.harnessId;
    // It quotes what was asked, so it is saved only when that conversation is.
    if (source.temporary) review.temporary = true;
    review.worktreeBranch = source.worktreeBranch;
    review.permissionProfile = "strict";
    review.turnMode = "plan";
    if (input.model) review.modelOverride = input.model;
    review.origin = { kind: "review", sessionId: source.id };
    const base = await this.host.baseOf(source);
    this.host.repos.insertSession(review);
    this.host.emit();
    try {
      await this.host.send(review.id, secondOpinionPrompt({ request, base }));
    } catch (error) {
      await this.host.deleteSession(review.id).catch(() => undefined);
      throw error;
    }
    return this.host.repos.getSession(review.id) ?? review;
  }

  /** Give the reviewer's last answer to the conversation it reviewed. */
  giveBack(reviewId: string): Session {
    this.host.assertWorkAllowed();
    const review = this.require(reviewId);
    if (review.origin?.kind !== "review") throw new Error("This conversation is not a review.");
    if (this.host.isBusy(review.id)) throw new Error("Wait for the review to finish.");
    const source = this.host.repos.getSession(review.origin.sessionId);
    if (!source) throw new Error("The conversation it reviewed no longer exists.");
    if (source.state === "archived") throw new Error("Restore the conversation it reviewed first.");
    const findings = this.host.repos.listMessages(review.id).filter((message) => message.role === "assistant" && message.content.trim()).at(-1)?.content;
    if (!findings) throw new Error("There are no findings to send yet.");
    this.host.followUp(source.id, secondOpinionReturn(this.host.agentName(review.harnessId), findings));
    return source;
  }

  private require(id: string): Session {
    const session = this.host.repos.getSession(id);
    if (!session) throw new Error("That conversation no longer exists.");
    return session;
  }
}

/** What the person asked for: how it began, and the last thing they said. Not what teammates or an earlier review wrote. */
function askedFor(messages: readonly ChatMessage[]): string | undefined {
  const asked = messages.filter((message) => message.role === "user" && message.content.trim() && !message.content.startsWith(TEAM_WAKE_OPEN) && !message.content.includes(SECOND_OPINION_OPEN)).map((message) => message.content.trim());
  return [...new Set([asked[0], asked.at(-1)])].filter(Boolean).join("\n\n") || undefined;
}
