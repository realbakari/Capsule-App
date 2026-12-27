import type { CapsuleRepositories } from "@capsule/database";
import { createSessionRecord } from "@capsule/sessions";
import { SIDE_CHAT_TITLE, isSideChat, sideChatContext, type Project, type RunEvent, type Session } from "@capsule/shared";
import { carryOverFor } from "./branching.js";

export interface SideChatHost {
  repos: CapsuleRepositories;
  assertWorkAllowed(): void;
  requireProject(id: string): Project;
  deleteSession(id: string): Promise<void>;
  emit(command: "sessions-updated"): void;
  log(message: string): void;
}

/*
 * The agent's own mode is a way around "asks first": a conversation running
 * with full access would hand it to its side chat. The model and effort carry.
 */
const OWN_ACCESS = /(^|[^a-z])mode([^a-z]|$)|permission|approval|sandbox|access/iu;

/** A question beside a conversation. One per conversation, in memory only, gone with its parent. */
export class SideChats {
  constructor(private readonly host: SideChatHost) {}

  /** The side chat beside a conversation, if there is one. */
  of(parentId: string): Session | undefined {
    return this.host.repos.listSessions().find((session) => isSideChat(session) && session.origin?.kind === "side" && session.origin.sessionId === parentId);
  }

  /** The conversation's side chat, made when it has none. */
  start(parentId: string): Session {
    this.host.assertWorkAllowed();
    const parent = this.host.repos.getSession(parentId);
    if (!parent) throw new Error("That conversation no longer exists.");
    if (isSideChat(parent)) throw new Error("A side chat cannot have one of its own.");
    const existing = this.of(parentId);
    if (existing) return existing;
    if (parent.state === "archived") throw new Error("Restore this conversation before asking beside it.");
    if (parent.paused) throw new Error("This conversation is paused. Resume it before asking beside it.");
    const project = this.host.requireProject(parent.projectId);
    const side = createSessionRecord(project, {
      projectId: project.id,
      title: SIDE_CHAT_TITLE,
      mode: parent.mode,
      workingDirectory: parent.workingDirectory,
    }, parent.harnessId ?? parent.agentId);
    side.temporary = true;
    side.origin = { kind: "side", sessionId: parent.id };
    side.permissionProfile = "strict";
    side.modelOverride = parent.modelOverride;
    if (parent.harnessId) side.harnessId = parent.harnessId;
    const carry = carryOverFor(parent, false);
    if (carry) {
      const { configuration, ...rest } = carry;
      const kept = Object.entries(configuration ?? {}).filter(([key]) => !OWN_ACCESS.test(key));
      side.carryOver = { ...rest, ...(kept.length ? { configuration: Object.fromEntries(kept) } : {}) };
    }
    this.host.repos.insertSession(side);
    this.host.emit("sessions-updated");
    return this.host.repos.getSession(side.id) ?? side;
  }

  /** Close a side chat for good. Refuses anything that is not one, so it can never delete a conversation. */
  async end(id: string): Promise<void> {
    const session = this.host.repos.getSession(id);
    if (!session) return;
    if (!isSideChat(session)) throw new Error("That is a saved conversation, not a side chat.");
    await this.host.deleteSession(id);
    this.host.emit("sessions-updated");
  }

  /** A conversation that goes away takes its side chat with it. */
  async endFor(parentId: string): Promise<void> {
    const side = this.of(parentId);
    if (!side) return;
    try { await this.end(side.id); }
    catch (error) { this.host.log(`Could not close the side chat of ${parentId}: ${String(error)}`); }
  }

  /** What this question carries about the main conversation: everything on the first, the news after that. */
  context(side: Session, runId: string): string {
    if (side.origin?.kind !== "side" || !isSideChat(side)) return "";
    const parent = this.host.repos.getSession(side.origin.sessionId);
    if (!parent) return "";
    // A contract means the agent was reached. One that starts over is told everything again.
    const last = side.carryOver?.replayTranscript ? undefined
      : this.host.repos.listRunOutlines(side.id).filter((run) => run.id !== runId && run.contractId).map((run) => run.createdAt).sort().at(-1);
    const run = this.host.repos.findReplyRun(parent.id);
    const events: RunEvent[] = run ? this.host.repos.listRunEvents(run.id) : [];
    return sideChatContext({
      title: parent.title,
      messages: this.host.repos.listMessages(parent.id),
      ...(run ? { active: { run, events } } : {}),
    }, last);
  }
}
