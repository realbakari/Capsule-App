import type { Session } from "@capsule/shared";
import type { useRealWorkspace } from "./real-workspace";
import { assert, until } from "./control-harness";

/** Exercise admission through the real provider, not a mocked composer action. */
export async function runDraftAdmissionRegressions(get: () => ReturnType<typeof useRealWorkspace>, threads: Session[]) {
  const api = window.capsule;
  const original = { validate: api.validateAttachments, send: api.sendMessage, save: api.saveTextAttachment, status: api.harnessStatus, spawn: api.spawnHarness, configure: api.setHarnessConfig, option: api.setHarnessOption };
  const thread = threads.find((item) => item.id === get().sessionId)!;
  const originalThread = { ...thread };
  const draft = get().draft;
  const attachments = [...get().attachments];
  const skill = get().skillId;
  let sent: Parameters<typeof api.sendMessage>[0] | undefined;
  api.sendMessage = async (input) => { sent = input; return undefined as never; };
  try {
    for (const item of get().attachments) get().removeAttachment(item.path);
    await until(() => get().attachments.length === 0);
    let finish!: (value: never) => void;
    api.validateAttachments = async () => new Promise((resolve) => { finish = resolve; });
    const paths = Array.from({ length: 8 }, (_, index) => `/fixture/pending-${index}.txt`);
    const preparing = get().attachFiles(paths);
    await until(() => get().preparingAttachments === 8 && finish);
    assert(!await get().send() && !sent, "Send passed a pending attachment reservation");
    assert(!await get().attachFiles(["/fixture/ninth.txt"]), "Concurrent attachment exceeded the eight-file budget");
    finish(paths.map((path) => ({ path, name: path.split("/").pop(), size: 1 })) as never);
    assert(await preparing, "Reserved attachments were not admitted");
    await until(() => get().attachments.length === 8 && get().preparingAttachments === 0);
    for (const item of get().attachments) get().removeAttachment(item.path);
    await until(() => get().attachments.length === 0);
    // One bad file in a batch does not cost the others.
    api.validateAttachments = async (files) => {
      if (files.some((file) => file.path.includes("gone"))) throw new Error("gone.txt was moved or deleted. Attach it again.");
      return files.map((file) => ({ ...file, size: 1 }));
    };
    assert(await get().attachFiles(["/fixture/here.txt", "/fixture/gone.txt"]), "A batch with one bad file attached nothing");
    await until(() => get().attachments.length === 1 && get().notice?.includes("gone.txt was moved"));
    for (const item of get().attachments) get().removeAttachment(item.path);
    await until(() => get().attachments.length === 0);
    api.validateAttachments = original.validate;

    get().setDraft("Keep this draft"); get().setSkillId("keep-skill");
    await get().attachFiles(["/fixture/keep.txt"]);
    await until(() => get().draft === "Keep this draft" && get().attachments.length === 1);
    api.saveTextAttachment = async () => { throw new Error("Disk full"); };
    const paste = "A large recovered paste\n".repeat(2000);
    assert(!await get().attachPastedText(paste), "Failed paste was reported as attached");
    await until(() => get().promptStashes.some((entry) => entry.prompt === paste));
    assert(get().draft === "Keep this draft" && get().attachments[0]?.path === "/fixture/keep.txt", "Failed paste damaged existing work");

    const configurationCalls: string[] = [];
    api.spawnHarness = async (input) => { configurationCalls.push(`spawn:${(input as { model?: string }).model}`); return { session: thread } as never; };
    api.setHarnessConfig = async (_id, key, value) => { configurationCalls.push(`${key}:${value}`); return undefined as never; };
    api.setHarnessOption = async (input) => { configurationCalls.push(`model:${(input as { value: string }).value}`); return undefined as never; };
    api.sendMessage = async (input) => { configurationCalls.push("send"); sent = input; return undefined as never; };
    get().setDraftHarnessConfig({ model: "reported-model", options: { provider_effort: "high", permissions: "supervised" } });
    await until(() => get().draftHarnessConfig.model === "reported-model");
    assert(await get().send(), `Configured first turn failed: ${get().notice}`);
    assert(configurationCalls.join(",") === "spawn:reported-model,model:reported-model,provider_effort:high,permissions:supervised,send", "Draft settings did not reach the agent before the prompt");
    await until(() => !get().draftHarnessConfig.model);
    sent = undefined;
    get().setDraft("Keep this draft"); get().setSkillId("keep-skill");
    await get().attachFiles(["/fixture/keep.txt"]);
    await until(() => get().draft === "Keep this draft" && get().attachments.length === 1);

    thread.harnessId = "codex"; thread.openclawSessionKey = "direct:acp:codex:fixture"; thread.harnessState = "waiting";
    api.harnessStatus = async () => ({ sessionId: thread.id, harnessId: "codex", openclawSessionKey: thread.openclawSessionKey,
      parsed: { availableCommands: [{ name: "compact", description: "Compact context" }] } } as never);
    await get().refresh();
    await get().refreshHarnessStatus(thread.id);
    await until(() => get().harnessStatuses[thread.id]?.parsed?.availableCommands?.length === 1);
    assert(!await get().runAgentCommand("not-advertised") && !sent, "An unreported command was dispatched");
    assert(await get().runAgentCommand("compact"), `Advertised command was rejected: ${get().notice}`);
    const command = sent as { content: string; attachments?: unknown[]; skillId?: string } | undefined;
    assert(command?.content === "/compact" && command.attachments?.length === 0 && !command.skillId, "Command consumed draft context");
    assert(get().draft === "Keep this draft" && get().attachments.length === 1 && get().skillId === "keep-skill", "Command dispatch cleared unfinished work");
    // An imported conversation shows how full its session already is, and its compact offer has something to act on.
    assert(!get().contextUsage, "A conversation with no reading showed a context size");
    thread.directSession = { sessionId: "native", harnessId: "codex", cwd: "/fixture", launchSignature: "fixture" };
    thread.origin = { kind: "import", agent: "codex", nativeSessionId: "native", continuation: "resume", importedAt: thread.createdAt, context: { source: "agent", used: 190_000, size: 200_000 } };
    await get().refresh();
    await until(() => get().contextUsage?.used === 190_000 && get().contextUsage?.limit === 200_000);
    // Claude's and Codex's own sessions take their commands too.
    sent = undefined; thread.openclawSessionKey = "direct:codex:codex:fixture";
    await get().refresh(); await get().refreshHarnessStatus(thread.id);
    await until(() => get().session?.openclawSessionKey === "direct:codex:codex:fixture");
    assert(await get().runAgentCommand("compact") && (sent as { content: string } | undefined)?.content === "/compact", `A native session refused its own command: ${get().notice}`);
    // A saved session that is not running is opened again to compact, and takes nothing else it has not listed.
    sent = undefined; thread.harnessState = "closed";
    api.harnessStatus = async () => ({ sessionId: thread.id, harnessId: "codex", parsed: {} } as never);
    await get().refresh();
    await until(() => get().session?.harnessState === "closed");
    assert(!await get().runAgentCommand("review") && !sent, "A command the closed agent never listed was sent");
    assert(await get().runAgentCommand("compact") && (sent as { content: string } | undefined)?.content === "/compact", `A saved session refused to compact: ${get().notice}`);

    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function () { throw new DOMException("Quota exceeded", "QuotaExceededError"); };
    try {
      get().setDraft("Unsaved but recoverable draft");
      await until(() => get().notice?.includes("temporarily"));
      const other = threads.find((item) => item.id !== thread.id)!;
      get().setProjectId(other.projectId, other.id);
      await until(() => get().sessionId === other.id);
      get().setProjectId(thread.projectId, thread.id);
      await until(() => get().sessionId === thread.id && get().draft === "Unsaved but recoverable draft");
    } finally { Storage.prototype.setItem = setItem; }
  } finally {
    api.validateAttachments = original.validate; api.sendMessage = original.send; api.saveTextAttachment = original.save; api.harnessStatus = original.status;
    api.spawnHarness = original.spawn; api.setHarnessConfig = original.configure;
    api.setHarnessOption = original.option;
    Object.assign(thread, originalThread);
    for (const key of ["harnessId", "openclawSessionKey", "harnessState"] as const) if (!(key in originalThread)) delete thread[key];
    for (const item of get().attachments) get().removeAttachment(item.path);
    await until(() => get().attachments.length === 0);
    await get().attachFiles(attachments.map((item) => item.path));
    get().setDraft(draft); get().setSkillId(skill);
    await get().refresh();
  }
}
