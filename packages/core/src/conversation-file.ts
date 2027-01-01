import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { gunzip, gzip } from "node:zlib";
import type { CapsuleRepositories } from "@capsule/database";
import { availableBranchName, packWork, unpackWork, type CarriedWork } from "@capsule/filesystem";
import { presetFor } from "@capsule/harness";
import { createSessionRecord } from "@capsule/sessions";
import { applyBranchPrefix, createId, safeFileName, type ChatMessage, type HarnessPermissionProfile, type MessageAttachment, type Project, type Session } from "@capsule/shared";

/*
 * A conversation in one file, to go on with on another computer.
 *
 * It holds what was said, the files sent with it and the work in its folder
 * (carried-work.ts). The agent's own memory of the conversation stays behind,
 * because each agent keeps that in its own way, so the next message starts a
 * fresh agent session that is given the transcript, as an imported one is.
 *
 * Opening one always makes a new conversation in its own worktree: nothing in
 * the project folder changes. The file may come from anyone, so it gives no
 * permission and no path, and nothing in it runs by being opened. The original
 * is only read.
 */

const FORMAT = "capsule-conversation";
const VERSION = 1;
/** Of the file, and of what it unpacks to: a small file must not be able to fill the memory. */
const MAX_BYTES = 200 * 1024 * 1024;
const TOO_LARGE = "This conversation is too large for one file. Push its commits first, so that only what is new goes along.";
const DAMAGED = "This file is not a conversation from Capsule, or it is damaged.";

interface CarriedConversation {
  format: typeof FORMAT;
  version: number;
  /** Of this copy. Opening it a second time shows the conversation it already made. */
  id: string;
  title: string;
  harnessId?: string;
  model?: string;
  messages: Array<Pick<ChatMessage, "role" | "kind" | "content" | "createdAt"> & { attachments?: Array<Pick<MessageAttachment, "name" | "mimeType" | "thumbnail"> & { data: string }> }>;
  work?: CarriedWork & { bundle: string };
}

export interface ConversationFilesHost {
  repos: CapsuleRepositories;
  assertWorkAllowed(): void;
  requireProject(id: string): Project;
  working(sessionId: string): boolean;
  permissionProfile(project: Project): HarnessPermissionProfile;
  branchPrefix(project: Project): string | undefined;
  worktreeFolder(projectId: string, sessionId: string): string;
  attachmentsFolder: string;
  emit(command: "sessions-updated"): void;
  log(message: string): void;
}

export class ConversationFiles {
  constructor(private readonly host: ConversationFilesHost) {}

  /** Writes the conversation to `target`. Returns how many files sent with it were gone, and whether the work in its folder went along. */
  async save(sessionId: string, target: string): Promise<{ missing: number; work: boolean }> {
    const session = this.host.repos.getSession(sessionId);
    if (!session) throw new Error("That conversation no longer exists.");
    if (this.host.working(sessionId)) throw new Error("The agent is still working. Wait for it to finish, or stop it, so that nothing is left behind.");
    const folder = session.workingDirectory ?? this.host.requireProject(session.projectId).workingDirectory;
    let missing = 0;
    let size = 0;
    const take = async (file: string) => {
      const data = await readFile(file);
      size += data.length;
      if (size > MAX_BYTES) throw new Error(TOO_LARGE);
      return data.toString("base64");
    };
    const messages: CarriedConversation["messages"] = [];
    for (const { role, kind, content, createdAt, attachments = [] } of this.host.repos.listMessages(sessionId)) {
      const files = [];
      for (const { name, path: file, mimeType, thumbnail } of attachments) {
        // Somebody tidied it away since. The conversation reads without it.
        if (!(await stat(file).catch(() => undefined))?.isFile()) { missing++; continue; }
        files.push({ name, mimeType, thumbnail, data: await take(file) });
      }
      messages.push({ role, kind, content, createdAt, ...(files.length ? { attachments: files } : {}) });
    }
    const work = folder ? await inTemporaryFolder(async (temporary) => {
      const bundle = path.join(temporary, "work.bundle");
      const packed = await packWork(folder, bundle);
      return packed && { ...packed, bundle: await take(bundle) };
    }) : undefined;
    const carried: CarriedConversation = { format: FORMAT, version: VERSION, id: randomUUID(), title: session.title, harnessId: session.harnessId, model: session.modelOverride, messages, work };
    // It holds everything that was said, so only the person's own account may read it.
    await writeFile(target, await promisify(gzip)(JSON.stringify(carried)), { mode: 0o600 });
    this.host.log(`Saved ${sessionId} to a file for another computer.`);
    return { missing, work: work !== undefined };
  }

  /** Makes a conversation in this project from a file. Nothing is left behind when it cannot be finished. */
  async open(projectId: string, source: string): Promise<Session> {
    this.host.assertWorkAllowed();
    const project = this.host.requireProject(projectId);
    if (!project.workingDirectory) throw new Error("Attach a folder to this project first.");
    const carried = await read(source);
    const already = this.host.repos.listSessions(project.id).find(({ origin }) => origin?.kind === "computer" && origin.fileId === carried.id);
    if (already) return already;

    const agent = presetFor(carried.harnessId ?? "")?.id;
    const session = createSessionRecord(project, { projectId: project.id, title: carried.title, mode: "code" }, agent ?? project.defaultAgentId ?? "claude");
    session.permissionProfile = this.host.permissionProfile(project);
    session.carryOver = { replayTranscript: true };
    session.origin = { kind: "computer", fileId: carried.id };
    if (agent) Object.assign(session, { harnessId: agent, modelOverride: carried.model });
    const attachments = path.join(this.host.attachmentsFolder, "carried", session.id);
    let messages: ChatMessage[];
    try {
      messages = await this.messages(session.id, carried, attachments);
      // Last, because it cleans up after itself.
      if (carried.work) await this.unpack(session, project, project.workingDirectory, carried.work);
    } catch (error) {
      await rm(attachments, { recursive: true, force: true });
      throw error;
    }
    this.host.repos.insertSession(session);
    for (const message of messages) this.host.repos.insertMessage(message);
    this.host.log(`Opened a conversation from another computer as ${session.id}.`);
    this.host.emit("sessions-updated");
    return this.host.repos.getSession(session.id) ?? session;
  }

  /** The messages, with the files sent with them written to this computer. */
  private async messages(sessionId: string, carried: CarriedConversation, attachments: string): Promise<ChatMessage[]> {
    const messages: ChatMessage[] = [];
    for (const { attachments: files = [], ...message } of carried.messages) {
      const kept: MessageAttachment[] = [];
      for (const { data, ...file } of files) {
        const bytes = Buffer.from(data, "base64");
        // A folder each: two messages may have sent files of one name.
        const place = path.join(attachments, createId("file"), safeFileName(file.name).replace(/^\.+/u, "") || "file");
        await mkdir(path.dirname(place), { recursive: true, mode: 0o700 });
        await writeFile(place, bytes, { mode: 0o600 });
        kept.push({ ...file, path: place, size: bytes.length });
      }
      messages.push({ ...message, id: createId("msg"), sessionId, ...(kept.length ? { attachments: kept } : {}) });
    }
    return messages;
  }

  private async unpack(session: Session, project: Project, folder: string, { bundle, ...work }: NonNullable<CarriedConversation["work"]>): Promise<void> {
    const opened = await inTemporaryFolder(async (temporary) => {
      const file = path.join(temporary, "work.bundle");
      await writeFile(file, Buffer.from(bundle, "base64"));
      const name = (work.branch?.split("/").at(-1) ?? "").replace(/[^A-Za-z0-9._-]+/gu, "-").replace(/^[-.]+|[-.]+$/gu, "").slice(0, 60);
      return unpackWork(folder, file, work, {
        destination: this.host.worktreeFolder(project.id, session.id),
        branch: await availableBranchName(folder, applyBranchPrefix(this.host.branchPrefix(project), `${name || "conversation"}-here`)),
        session: session.id,
      });
    });
    if (!opened.ok) throw new Error(opened.detail);
    Object.assign(session, { workspaceMode: "worktree", workingDirectory: opened.folder, worktreeBranch: opened.branch });
  }
}

async function read(source: string): Promise<CarriedConversation> {
  if ((await stat(source)).size > MAX_BYTES * 1.5) throw new Error(TOO_LARGE);
  let value: CarriedConversation;
  try {
    value = JSON.parse((await promisify(gunzip)(await readFile(source), { maxOutputLength: MAX_BYTES * 2 })).toString("utf8")) as CarriedConversation;
  } catch {
    throw new Error(DAMAGED);
  }
  if (value?.format !== FORMAT) throw new Error(DAMAGED);
  if (value.version !== VERSION) throw new Error("This file was made by a newer Capsule. Update Capsule on this computer and try again.");
  const text = (item: unknown, limit = Infinity) => typeof item === "string" && item.length <= limit;
  // The database has null where there is nothing.
  const maybe = (item: unknown, limit?: number) => item == null || text(item, limit);
  const good = text(value.id, 100) && text(value.title, 2_000) && maybe(value.harnessId, 100) && maybe(value.model, 200)
    && Array.isArray(value.messages) && value.messages.every((message) => message && ["user", "assistant", "system"].includes(message.role)
      && (message.kind == null || message.kind === "steer" || message.kind === "automatic") && text(message.content) && Number.isFinite(Date.parse(message.createdAt))
      && (message.attachments == null || Array.isArray(message.attachments) && message.attachments.every((file) => file && text(file.name, 500) && maybe(file.mimeType, 200) && text(file.data)
        && (file.thumbnail == null || text(file.thumbnail, 1_000_000) && /^data:image\/(?:png|jpeg|webp);base64,/u.test(file.thumbnail)))))
    && (value.work == null || text(value.work.ref, 200) && text(value.work.root, 64) && maybe(value.work.branch, 500) && text(value.work.bundle));
  if (!good) throw new Error(DAMAGED);
  // Only what is named here goes further, so that a file cannot set anything else on a message.
  return { ...value, messages: value.messages.map(({ role, kind, content, createdAt, attachments }) => ({ role, kind, content, createdAt: new Date(createdAt).toISOString(), attachments: attachments?.map(({ name, mimeType, thumbnail, data }) => ({ name, mimeType, thumbnail, data })) })) };
}

async function inTemporaryFolder<T>(use: (folder: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(path.join(tmpdir(), "capsule-conversation-"));
  try { return await use(folder); } finally { await rm(folder, { recursive: true, force: true }); }
}
