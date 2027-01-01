import { id, optBool, optStr, str } from "@capsule/contracts";
import { CONTROL_CHANNELS, isTurnMode, parseThreadTriageAction, readChannelOp, readFollowUpOp, type AgentQuestionAnswers, type AgentQuestionExtras, type MessageAttachment } from "@capsule/shared";
import { commitScope } from "./git-args";

const NO_ATTACHMENTS = "Attach local files from the desktop app.";

/** The phone selects by ID. Instructions and local paths stay on the host. */
export function phoneSkillList(skills: readonly import("@capsule/shared").Skill[]) {
  return skills.filter(skill => skill.status === "installed").map(({ id, name, description, status, provider }) => ({
    id, name, description, status, ...(provider && { provider: { name: provider.name } }),
  }));
}

/** The iPhone app has no side chats, so a request from one would name a conversation it cannot open. */
export function phoneApprovals<T extends { runId: string }>(approvals: readonly T[], besideOnly: (runId: string) => boolean): T[] {
  return approvals.filter((approval) => !besideOnly(approval.runId));
}

/** What a phone may upload: photos, PDFs and plain text, decoded size capped. */
export const UPLOAD_LIMIT_BYTES = 3 * 1024 * 1024;
export const UPLOAD_TYPES: ReadonlySet<string> = new Set(["image/jpeg", "image/png", "application/pdf", "text/plain", "text/markdown", "application/json"]);

/*
 * Files a phone uploaded, by thread or channel. A phone attaches a file by naming the
 * path this computer gave it back; the attachment that reaches the agent is
 * rebuilt from this record, never from what the phone sent.
 */
export class RemoteUploads {
  private readonly bySession = new Map<string, Map<string, MessageAttachment>>();

  add(sessionId: string, attachment: MessageAttachment): void {
    const files = this.bySession.get(sessionId) ?? new Map<string, MessageAttachment>();
    files.set(attachment.path, attachment);
    this.bySession.set(sessionId, files);
  }

  get(sessionId: string, path: string): MessageAttachment | undefined {
    return this.bySession.get(sessionId)?.get(path);
  }
}

export interface RemoteCaller {
  /** "terminal" is the capsule command on this computer, used by the person at it. */
  transport: "browser" | "phone" | "terminal";
  uploads?: RemoteUploads;
}

/** Rebuild remote mutation arguments; never pass arbitrary renderer fields through. */
export function remoteControlArgs(channel: string, args: unknown[], { transport, uploads }: RemoteCaller = { transport: "browser" }): unknown[] {
  // The terminal command is the person at this computer; the engine lets nobody else loosen a permission.
  const outside = transport === "terminal" ? {} : { outside: true as const };
  if (channel === "stopRun" || channel === "forceStopRun") return [id(args[0], channel, 0)];
  if (channel === "resolveApproval") {
    const decision = args[1];
    // "For this thread" lasts only as long as the agent session. A phone on the
    // pinned channel and this computer's own terminal may grant it; a browser link stays once-only.
    const allowed = transport !== "browser" ? ["approved_once", "approved_session", "denied"] : ["approved_once", "denied"];
    if (typeof decision !== "string" || !allowed.includes(decision)) throw new Error("Browser approvals are once-only or deny.");
    return [id(args[0], channel, 0), decision];
  }
  if (channel === "answerAgentQuestion") {
    const files = questionFiles(args[2], uploads);
    return [id(args[0], channel, 0), questionAnswers(args[1]), ...(files ? [files] : [])];
  }
  if (channel === "setSessionTurnMode") {
    if (!isTurnMode(args[1])) throw new Error("Choose Plan or Act.");
    return [id(args[0], channel, 0), args[1]];
  }
  if (channel === "updateChannel") {
    const op = readChannelOp(args[1]);
    if (!op) throw new Error("That didn't reach the channel. Try again.");
    if (["add", "remove", "edit", "archive", "restore"].includes(op.type)) throw new Error("Change a channel's agents and settings on the computer.");
    const channelId = id(args[0], channel, 0);
    return [channelId, op.type === "post" && op.files ? { ...op, files: uploadedAttachments(op.files, channelId, uploads) } : op];
  }
  if (channel === "updateFollowUps") return followUpArgs(args, uploads, outside);
  if (channel === "uploadAttachment") {
    if (transport !== "phone") throw new Error(NO_ATTACHMENTS);
    const mimeType = str(args[2], channel, 2);
    if (!UPLOAD_TYPES.has(mimeType)) throw new Error("A phone can attach photos, PDFs and plain text files.");
    const data = str(args[3], channel, 3);
    // base64 is 4/3 the size; reject before decoding anything large.
    if (data.length > Math.ceil(UPLOAD_LIMIT_BYTES / 3) * 4 + 4) throw new Error("That file is over 3 MB.");
    const name = str(args[1], channel, 1).replace(/[\\/:\0]/gu, "_").slice(0, 120).trim() || "Attachment";
    return [id(args[0], channel, 0), name, mimeType, data];
  }
  if (["archiveSession", "restoreSession", "startSideChat", "endSideChat", "clearSessionGoal"].includes(channel)) return [id(args[0], channel, 0)];
  if (channel === "pinSession") {
    if (typeof args[1] !== "boolean") throw new Error("Pin or unpin a conversation.");
    return [id(args[0], channel, 0), args[1]];
  }
  if (channel === "triageSession") return [id(args[0], channel, 0), parseThreadTriageAction(args[1])];
  if (channel === "setSessionModel") return [id(args[0], channel, 0), modelName(args[1], channel, 1), optStr(args[2], channel, 2) || undefined];
  if (channel === "discoverHarness") {
    const model = optStr(args[2], channel, 2);
    const sessionId = optStr(args[3], channel, 3);
    return [id(args[0], channel, 0), id(args[1], channel, 1), model ? modelName(model, channel, 2) : undefined, sessionId || undefined];
  }
  if (channel === "steerHarness") {
    const text = str(args[1], channel, 1);
    if (!text.trim()) throw new Error("Write a message first.");
    return [id(args[0], channel, 0), text];
  }
  if (channel === "gitCommit") {
    const message = str(args[1], channel, 1).trim();
    if (!message || message.length > 20_000) throw new Error("Write a commit message first.");
    return [id(args[0], channel, 0), message, optStr(args[2], channel, 2) || undefined, commitScope(args[3] ?? undefined, channel, 3)];
  }
  // The default branch still needs its own yes, which the computer checks.
  if (channel === "gitPush") return [id(args[0], channel, 0), optStr(args[1], channel, 1) || undefined, optBool(args[2] ?? undefined, channel, 2)];
  if (channel === "renameSession") {
    const title = str(args[1], channel, 1).trim();
    if (!title || title.length > 200) throw new Error("A conversation title is 1 to 200 characters.");
    return [id(args[0], channel, 0), title];
  }
  if (channel !== "createSession" && channel !== "sendMessage") {
    // A control channel with no rebuilder here is refused, not passed through:
    // adding one to the scope table must come with its argument rules.
    if ((CONTROL_CHANNELS as readonly string[]).includes(channel)) throw new Error("That isn’t available from a paired device. Use Capsule on the computer.");
    return args;
  }
  const input = args[0];
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid conversation request.");
  const field = (key: string): unknown => Reflect.get(input, key);
  const mode = field("mode");
  if (mode !== undefined && (typeof mode !== "string" || !["chat", "agent", "code", "plan", "research", "browser", "automation"].includes(mode))) throw new Error("Invalid conversation mode.");
  const common = { agentId: optStr(field("agentId"), channel, 0), mode };
  if (channel === "createSession") {
    const profileId = optStr(field("profileId"), channel, 0);
    // The person's own defaults decide permission and workspace here, as they do in the window. It may only ask for a worktree.
    if (transport === "terminal") {
      return [{ ...common, projectId: id(field("projectId"), channel, 0), title: optStr(field("title"), channel, 0),
        ...(field("workspaceMode") === "worktree" ? { workspaceMode: "worktree" } : {}), ...(profileId ? { profileId } : {}),
        // Named by the command when an agent runs it. It only ever takes freedom away.
        ...(optStr(field("startedFrom"), channel, 0) ? { startedFrom: optStr(field("startedFrom"), channel, 0) } : {}) }];
    }
    // A profile may pick the agent and model; the paired device still cannot loosen permission or leave the checkout.
    return [{ ...common, projectId: id(field("projectId"), channel, 0),
      title: optStr(field("title"), channel, 0), workspaceMode: "local", permissionProfile: "strict", ...(profileId ? { profileId } : {}) }];
  }
  const sessionId = id(field("sessionId"), channel, 0);
  const attachments = uploadedAttachments(field("attachments"), sessionId, uploads);
  return [{ ...common, sessionId, content: str(field("content"), channel, 0),
    skillId: optStr(field("skillId"), channel, 0), ...(attachments.length ? { attachments } : {}), ...outside }];
}

function modelName(value: unknown, channel: string, index: number): string {
  const model = str(value, channel, index).trim();
  if (!model || model.length > 4096) throw new Error("Choose one of the models this agent offers.");
  return model;
}

/*
 * Answers keyed by question id, each a short list of strings. The engine checks
 * them against the questions the agent actually asked; this only keeps the
 * shape and size bounded and drops anything else the device sent.
 */
function questionAnswers(value: unknown): AgentQuestionAnswers {
  const invalid = () => new Error("Those answers couldn’t be sent. Answer each question and try again.");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  const entries = Object.entries(value);
  if (entries.length > 8) throw invalid();
  return Object.fromEntries(entries.map(([key, given]) => {
    if (key.length > 200 || !Array.isArray(given) || given.length > 13) throw invalid();
    if (!given.every((item) => typeof item === "string" && item.length <= 4_000)) throw invalid();
    return [key, [...given] as string[]];
  }));
}

/** Files a phone put with its answers, each rebuilt from what it uploaded to that conversation. */
function questionFiles(value: unknown, uploads: RemoteUploads | undefined): AgentQuestionExtras | undefined {
  if (!value || typeof value !== "object") return undefined;
  const { sessionId, files } = value as { sessionId?: unknown; files?: unknown };
  if (!files || typeof files !== "object" || Array.isArray(files)) return undefined;
  const entries = Object.entries(files);
  if (!entries.length) return undefined;
  if (entries.length > 8) throw new Error(NO_ATTACHMENTS);
  const own = id(sessionId, "answerAgentQuestion", 2);
  return { sessionId: own, files: Object.fromEntries(entries.map(([key, given]) => [key, uploadedAttachments(given, own, uploads)])) };
}

/*
 * Queued follow-ups carry attachments, which are paths on this computer. A
 * paired device may queue, reorder and remove text prompts, but never name a
 * file, and never schedule a resume (that replays a stopped turn's files).
 */
function followUpArgs(args: unknown[], uploads: RemoteUploads | undefined, outside: { outside?: true }): unknown[] {
  const sessionId = id(args[0], "updateFollowUps", 0);
  const op = readFollowUpOp(args[1]);
  if (!op) throw new Error("That change to the follow-ups is not valid.");
  switch (op.type) {
    case "add":
    case "replace": {
      const attachments = uploadedAttachments(op.prompt.attachments, sessionId, uploads);
      if (!op.prompt.content.trim() && !attachments.length) throw new Error("A queued message needs text.");
      const prompt = { content: op.prompt.content, attachments, ...(op.prompt.skillId ? { skillId: op.prompt.skillId } : {}), ...outside };
      return [sessionId, op.type === "add" ? { type: "add", prompt, ...(op.before ? { before: op.before } : {}) } : { type: "replace", id: op.id, prompt }];
    }
    case "remove":
    case "move":
    case "cancel-resume":
    case "release":
    case "model":
      return [sessionId, op];
    case "schedule":
      throw new Error("Schedule a resume from the desktop app.");
  }
}

/** Attachments a phone named, each one a file this computer stored for that thread or channel. */
function uploadedAttachments(value: unknown, sessionId: string, uploads: RemoteUploads | undefined): MessageAttachment[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 8) throw new Error(NO_ATTACHMENTS);
  return value.map((item) => {
    const path = item && typeof item === "object" ? Reflect.get(item, "path") : undefined;
    const known = typeof path === "string" ? uploads?.get(sessionId, path) : undefined;
    if (!known) throw new Error(NO_ATTACHMENTS);
    return { ...known };
  });
}
