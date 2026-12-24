import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, expect, it, vi } from "vitest";
import type { MessageAttachment, Session } from "@capsule/shared";
import { CapsuleEngine } from "./engine.js";

const cleanup: Array<() => Promise<void>> = [];
afterEach(async () => { for (const dispose of cleanup.splice(0)) await dispose(); });

async function fixture(draftUses: (token: string) => Promise<boolean> = async () => false) {
  const profile = mkdtempSync(path.join(tmpdir(), "capsule-attachments-"));
  const attachments = path.join(profile, "attachments");
  mkdirSync(attachments);
  const engine = new CapsuleEngine({ databasePath: path.join(profile, "state.sqlite"), userDataDir: profile, autoConnect: false,
    attachments: { directory: attachments, usedByDraft: draftUses } });
  cleanup.push(async () => { await engine.stop(); rmSync(profile, { recursive: true, force: true }); });
  await engine.start();
  const project = engine.createProject({ name: "Attachments", workingDirectory: profile });
  const file = (name = `Pasted image ${randomUUID()}.png`, directory = attachments): MessageAttachment => {
    const target = path.join(directory, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, "png");
    return { name: path.basename(name), path: target, size: 3, mimeType: "image/png" };
  };
  let count = 0;
  const say = (session: Session, ...sent: MessageAttachment[]) => engine.repos.insertMessage({ id: `m${count++}`, sessionId: session.id, role: "user", content: "Look", attachments: sent, createdAt: new Date().toISOString() });
  const thread = () => engine.createSession({ projectId: project.id, mode: "chat" });
  return { profile, attachments, engine, project, file, say, thread };
}

it("keeps an image a fork still shows, and removes it with the last conversation that does", async () => {
  const f = await fixture();
  const image = f.file();
  const [original, fork] = [await f.thread(), await f.thread()];
  f.say(original, image); f.say(fork, image);
  await f.engine.deleteSession(original.id);
  expect(existsSync(image.path)).toBe(true);
  await f.engine.deleteSession(fork.id);
  expect(existsSync(image.path)).toBe(false);
});

it.each(["queue", "restore point", "draft"])("keeps a file a %s still uses", async (use) => {
  let used = "";
  const f = await fixture(async (token) => use === "draft" && used.includes(token));
  const image = f.file();
  used = image.path;
  const [gone, other] = [await f.thread(), await f.thread()];
  f.say(gone, image);
  if (use === "queue") f.engine.updateFollowUps(other.id, { type: "add", prompt: { content: "Next", attachments: [image] } });
  if (use === "restore point") f.engine.repos.insertRestorePoint({ id: "p", sessionId: other.id, scope: "conversation", edit: false, hiddenMessages: 1, filesSaved: false,
    parkedRows: { messages: [{ id: "x", attachments: JSON.stringify([image]) }] }, createdAt: new Date().toISOString() } as never);
  await f.engine.deleteSession(gone.id);
  expect(existsSync(image.path)).toBe(true);
});

it("removes named text and phone uploads with their own folder, and never anything Capsule did not save", async () => {
  const f = await fixture();
  const thread = await f.thread();
  const text = f.file(path.join(randomUUID(), "Diff.md"));
  const upload = f.file(path.join("remote", thread.id, `${randomUUID()}-photo.jpg`));
  const outside = f.file(`Pasted image ${randomUUID()}.png`, path.join(f.profile, "project"));
  const unnamed = f.file("notes.txt");
  const linked = { ...f.file(`Pasted image ${randomUUID()}.png`, path.join(f.profile, "elsewhere")) };
  symlinkSync(path.dirname(linked.path), path.join(f.attachments, "link"));
  const throughLink = { ...linked, path: path.join(f.attachments, "link", path.basename(linked.path)) };
  const climbing = { ...outside, path: path.join(f.attachments, "..", "project", path.basename(outside.path)) };
  const unrelated = f.file();
  f.say(thread, text, upload, outside, unnamed, throughLink, climbing);
  await f.engine.deleteSession(thread.id);
  expect([text, upload].map((item) => existsSync(item.path))).toEqual([false, false]);
  expect(existsSync(path.dirname(text.path))).toBe(false);
  expect([outside, unnamed, linked, unrelated].map((item) => existsSync(item.path))).toEqual([true, true, true, true]);
});

it("removes the files of a deleted project's conversations", async () => {
  const f = await fixture();
  const image = f.file();
  f.say(await f.thread(), image);
  await f.engine.deleteProject(f.project.id);
  expect(existsSync(image.path)).toBe(false);
});

it("sends a picture with an answer, keeps the question open when the file is gone, and cleans up with the conversation", async () => {
  const f = await fixture();
  const [thread, other] = [await f.thread(), await f.thread()];
  const { run } = await f.engine.sendMessage({ sessionId: thread.id, content: "[question] pick a database", mode: "chat", agentId: "general" });
  await vi.waitFor(() => expect(f.engine.listApprovals("pending")).toHaveLength(1), { timeout: 8000 });
  const asked = f.engine.listApprovals("pending")[0]!.id;
  const image = f.file();
  const answers = { db: [], checks: ["Lint"] };
  await expect(f.engine.answerAgentQuestion(asked, answers, { sessionId: thread.id, files: { db: [{ ...image, path: `${image.path}.gone` }] } })).rejects.toThrow("Attach it again");
  await expect(f.engine.answerAgentQuestion(asked, answers, { sessionId: other.id, files: { db: [image] } })).rejects.toThrow("another conversation");
  expect(f.engine.listApprovals("pending")).toHaveLength(1);
  await f.engine.answerAgentQuestion(asked, answers, { sessionId: thread.id, files: { db: [image] } });
  expect(f.engine.listRunEvents(run.id).find((event) => event.type === "question.answered")?.data?.questions)
    .toMatchObject([{ answer: "", files: [{ name: image.name, path: image.path }] }, { answer: "Lint" }]);
  await vi.waitFor(() => expect(f.engine.getRun(run.id)?.result).toContain(`the attached image "${image.name}"`), { timeout: 8000 });
  // Another conversation shows the same picture: it stays until both are gone.
  f.say(other, image);
  await f.engine.deleteSession(other.id);
  expect(existsSync(image.path)).toBe(true);
  await f.engine.deleteSession(thread.id);
  expect(existsSync(image.path)).toBe(false);
});
