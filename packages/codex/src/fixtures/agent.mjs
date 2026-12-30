import { existsSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import process from "node:process";
import { setTimeout } from "node:timers";
const scenario = process.argv[2] ?? "normal";
const send = (value) => process.stdout.write(JSON.stringify(value) + "\n");
const reply = (id, result) => send({ id, result });
let initialized = false;
let experimental = false;
let threadId = "native-thread";
let turnId;
let counter = 0;
let model = "model-one";
let approvalId;
let turnSettings;
let goal = scenario === "goal-active" ? { objective: "Old goal", status: "active" } : undefined;
let steps = 0;
let archived = scenario.startsWith("archived");
const notify = (method, params) => send({ method, params: { threadId, turnId, ...params } });
const finish = (status = "completed", message) => notify("turn/completed", { turn: { id: turnId, status, error: message ? { message } : null } });
const goalReply = () => ({ ...goal, threadId, createdAt: 0, updatedAt: 0, timeUsedSeconds: 0, tokensUsed: 0 });
const goalChanged = () => send({ method: "thread/goal/updated", params: { threadId, goal: goalReply() } });
// Codex runs a goal's steps itself: each is a native turn it starts when the last one ends.
const step = () => {
  turnId = `turn-${++counter}`; steps += 1;
  notify("turn/started", { turn: { id: turnId, status: "inProgress" } });
  notify("item/completed", { item: { id: `step-${steps}`, type: "agentMessage", text: `Step ${steps}. ` } });
  if (scenario === "goal-wait") return;
  if (steps === 3) { goal.status = scenario === "goal-blocked" ? "blocked" : "complete"; goalChanged(); }
  finish();
  if (goal?.status === "active" && scenario !== "goal-idle") setTimeout(() => { if (goal?.status === "active") step(); }, 20);
};
const respond = () => {
  send({ method: "item/agentMessage/delta", params: { threadId: "foreign", turnId, itemId: "foreign", delta: "Wrong thread" } });
  notify("turn/plan/updated", { plan: [{ step: "Inspect", status: "completed" }] });
  notify("item/started", { item: { type: "commandExecution", id: "command", command: "pwd", status: "inProgress" } });
  notify("item/completed", { item: { type: "commandExecution", id: "command", command: "pwd", status: "completed", exitCode: scenario === "command-failed" ? 1 : 0, aggregatedOutput: "/fixture" } });
  notify("item/agentMessage/delta", { itemId: "answer", delta: scenario === "settings" || scenario.startsWith("speeds") ? JSON.stringify(turnSettings) : `Hello ${model}` });
  notify("item/completed", { item: { id: "answer", type: "agentMessage", text: `Hello ${model}` } });
  notify("thread/tokenUsage/updated", { tokenUsage: { total: { totalTokens: 100 }, last: { inputTokens: 8, outputTokens: 12, totalTokens: 20, cachedInputTokens: 3 }, modelContextWindow: 1000 } });
  finish();
};
/** Commands left running, by process id. One from an earlier turn is not this turn's to stop. */
const terminals = new Map();
const spawnChild = (parent = threadId, child = "child-thread", nickname = "Euler") => send({ method: "thread/started", params: { thread: { id: child, parentThreadId: parent, agentNickname: nickname, agentRole: "explorer" } } });
const elicitation = { method: "mcpServer/elicitation/request", serverName: "tracker", mode: "form" };
const childSays = (method, params) => send({ method, params: { threadId: "child-thread", turnId: "child-turn", ...params } });
let startedWith;
const limits = (rateLimits) => send({ method: "account/rateLimits/updated", params: { rateLimits } });
/** Turns that say one thing beside the reply. */
const BESIDE = {
  "reply-again": () => {
    notify("item/agentMessage/delta", { itemId: "lost", delta: "Hel" });
    BESIDE.retry();
    notify("item/agentMessage/delta", { itemId: "lost-too", delta: "Hello mo" });
    BESIDE.retry();
  },
  searches: () => {
    notify("item/started", { item: { type: "webSearch", id: "search", query: "", action: null } });
    notify("item/completed", { item: { type: "webSearch", id: "search", query: "sqlite vacuum", action: { type: "search", query: "sqlite vacuum", queries: ["sqlite vacuum", "sqlite wal"] } } });
    notify("item/completed", { item: { type: "webSearch", id: "page", query: "", action: { type: "find_in_page", url: "https://example.com/docs", pattern: "VACUUM" } } });
  },
  hooks: () => {
    notify("hook/completed", { run: { id: "h1", status: "completed", entries: [{ kind: "context", text: "Not for the person" }, { kind: "warning", text: "\u001b[31mThis branch is protected\u001b[0m\nmore" }] } });
    send({ method: "hook/completed", params: { threadId: "foreign", turnId, run: { id: "h2", status: "stopped", entries: [] } } });
    notify("hook/completed", { run: { id: "h3", status: "stopped", entries: [{ kind: "stop", text: "Prompts may not name customers" }] } });
  },
  pictures: () => {
    const picture = process.env.CAPSULE_CODEX_TEST_PICTURE;
    notify("item/completed", { item: { type: "imageGeneration", id: "made", status: "completed", revisedPrompt: "A small red square", failure: null, savedPath: picture, generationId: null, result: "" } });
    notify("item/completed", { item: { type: "imageGeneration", id: "refused", status: "failed", revisedPrompt: "Another", failure: { type: "usageLimitExceeded", limitId: "images", resetsAt: null }, generationId: null, result: "" } });
    notify("item/completed", { item: { type: "imageView", id: "seen", path: picture } });
    notify("item/completed", { item: { type: "mcpToolCall", id: "shot", tool: "screenshot", status: "completed", result: { content: [{ type: "image", mimeType: "image/png", data: "bm90IGEgcGljdHVyZQ==" }] } } });
  },
  retry: () => notify("error", { error: { message: "Reconnecting... 2/5", codexErrorInfo: null }, willRetry: true }),
  "retry-plain": () => notify("error", { error: { message: "stream disconnected" }, willRetry: true }),
  rerouted: () => notify("model/rerouted", { fromModel: "model-one", toModel: "model-two", reason: "highRiskCyberActivity" }),
  limits: () => {
    limits({ limitId: "codex", primary: { usedPercent: 40.4, windowDurationMins: 300, resetsAt: 1893495600 }, secondary: { usedPercent: 12, windowDurationMins: 10080, resetsAt: 1893900000 }, planType: "plus" });
    limits({ limitId: "codex", primary: { usedPercent: 41, windowDurationMins: 300, resetsAt: 1893495600 } });
    limits({ limitId: "other-model", primary: { usedPercent: 99, windowDurationMins: 300, resetsAt: 1893495600 } });
  },
  helpers: () => {
    spawnChild();
    childSays("item/started", { item: { type: "commandExecution", id: "look", command: "rg TODO", status: "inProgress" } });
    childSays("item/agentMessage/delta", { itemId: "said", delta: "Child prose" });
  },
  "helpers-fail": () => BESIDE.helpers(),
  // Two that end together, after the reply, and one of them started by the other.
  "helpers-report": () => {
    spawnChild(); spawnChild(threadId, "second-child", "Noether"); spawnChild("child-thread", "grandchild", "Gauss");
    const ends = (child, words) => {
      childSays("item/completed", { threadId: child, item: { type: "agentMessage", id: `${child}-said`, text: words } });
      childSays("turn/completed", { threadId: child, turn: { id: child, status: "completed" } });
    };
    for (const child of ["child-thread", "second-child", "grandchild"]) childSays("turn/started", { threadId: child, turn: { id: child, status: "inProgress" } });
    setTimeout(() => { ends("grandchild", "For my parent"); ends("child-thread", "The answer is 42"); ends("second-child", "All tests pass"); }, 60);
  },
  "helpers-stay": () => { spawnChild(); childSays("turn/started", { turn: { id: "child-turn", status: "inProgress" } }); },
  "helpers-ask-late": () => BESIDE["helpers-stay"](),
};
/** Requests whose answer the turn repeats. */
const ASKS = {
  "mcp-tool": { ...elicitation, message: "Allow the tracker server to run tool \"create_issue\"?", requestedSchema: { type: "object", properties: {} },
    _meta: { codex_approval_kind: "mcp_tool_call", persist: ["session", "always"], tool_name: "create_issue", tool_params: { title: "Broken link" } } },
  "mcp-form": { ...elicitation, message: "Which board?", requestedSchema: { type: "object", required: ["board"], properties: {
    board: { type: "string", title: "Board", enum: ["b1", "b2"], enumNames: ["Web", "Phone"] }, notify: { type: "boolean", title: "Tell the team" }, size: { type: "integer" } } } },
  "mcp-url": { ...elicitation, mode: "url", message: "Sign in to continue", url: "https://example.com/connect", elicitationId: "e1" },
  permissions: { method: "item/permissions/requestApproval", cwd: "/work", reason: "Write the cache", permissions: { fileSystem: { write: ["/tmp/cache"], read: null }, network: { enabled: true } } },
  "permissions-empty": { method: "item/permissions/requestApproval", cwd: "/work", permissions: {} },
  "permissions-unknown": { method: "item/permissions/requestApproval", cwd: "/work", permissions: { network: { enabled: true }, camera: true } },
  unreadable: { method: "item/tool/requestUserInput", questions: [] },
  "unknown-ask": { method: "item/tool/call", tool: "mystery" },
  "child-approval": { method: "item/commandExecution/requestApproval", child: "child-thread", command: "ls", before: () => spawnChild() },
  "grandchild-approval": { method: "item/commandExecution/requestApproval", child: "grandchild", command: "ls", before: () => { spawnChild(); spawnChild("child-thread", "grandchild", "Noether"); } },
  "called-child-approval": { method: "item/fileChange/requestApproval", child: "child-thread", before: () => notify("item/completed", { item: { type: "collabAgentToolCall", id: "spawn", tool: "spawnAgent", status: "completed", senderThreadId: threadId, receiverThreadIds: ["child-thread"], prompt: "Look around", agentsStates: {} } }) },
  // The turn is acknowledged only after the subagent has begun, worked and asked.
  "early-child-approval": { method: "item/fileChange/requestApproval", child: "child-thread", early: true, before: () => { ASKS["called-child-approval"].before(); childSays("turn/started", { turn: { id: "child-turn", status: "inProgress" } }); } },
  "early-grandchild-approval": { method: "item/commandExecution/requestApproval", child: "grandchild", command: "ls", early: true, before: () => { ASKS["called-child-approval"].before(); spawnChild("child-thread", "grandchild", "Noether"); } },
  "crowded-child-approval": { method: "item/commandExecution/requestApproval", child: "child-thread", command: "ls", before: () => {
    for (let index = 0; index < 256; index += 1) {
      const child = `done-${index}`;
      spawnChild(threadId, child, `Helper ${index}`);
      childSays("turn/started", { threadId: child, turn: { id: child, status: "inProgress" } });
      childSays("turn/completed", { threadId: child, turn: { id: child, status: "completed" } });
    }
    spawnChild();
  } },
  "many-changes-approval": { method: "item/fileChange/requestApproval", before: () => {
    const change = (id, path, type) => notify("item/started", { item: { type: "fileChange", id, status: "inProgress", changes: [{ path, kind: { type }, diff: "" }] } });
    for (let index = 0; index < 256; index += 1) change(`change-${index}`, `src/${index}.ts`, "update");
    change("command", "src/old.ts", "delete");
  } },
  "stranger-approval": { method: "item/commandExecution/requestApproval", child: "stranger", command: "ls" },
};
createInterface({ input: process.stdin }).on("line", (line) => {
  const message = JSON.parse(line);
  const { id, method, params = {} } = message;
  if (method === "initialize") {
    experimental = params.capabilities?.experimentalApi === true;
    if (scenario === "hang") return;
    if (scenario === "malformed") { process.stdout.write("not json\n"); return; }
    reply(id, { userAgent: "fixture" });
  } else if (method === "initialized") initialized = true;
  else if (!initialized) send({ id, error: { code: -32000, message: "Not initialized" } });
  else if (method === "model/list") reply(id, { data: [
    { id: "model-one", model: "model-one", displayName: "One", isDefault: true, defaultReasoningEffort: "medium", supportedReasoningEfforts: [{ reasoningEffort: "medium", description: "Balanced" }, { reasoningEffort: "high", description: "More reasoning" }], ...(scenario.startsWith("speeds") ? { serviceTiers: [{ id: "priority", name: "Fast", description: "2x speed, increased usage" }] } : {}) },
    { id: "model-two", model: "model-two", displayName: "Two", defaultReasoningEffort: "low", supportedReasoningEfforts: [{ reasoningEffort: "low", description: "Fast" }] },
  ], nextCursor: null });
  else if (method === "thread/start" || method === "thread/resume") {
    if (scenario === "discovery") throw new Error("Model discovery must not create a thread");
    if (params.sandbox !== "read-only" || params.approvalPolicy !== "untrusted" || params.approvalsReviewer !== "user") throw new Error("Unsafe policy");
    if (method === "thread/resume" && params.threadId !== "native-thread") { send({ id, error: { code: -32000, message: "Session not found" } }); return; }
    if (method === "thread/resume" && existsSync(path.join(params.cwd, "held-elsewhere"))) { send({ id, error: { code: -32600, message: "thread native-thread already has an active writer" } }); return; }
    if (method === "thread/resume" && archived) { send({ id, error: { code: -32000, message: "session native-thread is archived; run codex unarchive" } }); return; }
    if (scenario === "wrong-id") threadId = "different-thread";
    startedWith = params.config;
    model = params.model ?? (scenario === "configured" ? "model-two" : model);
    if (scenario === "strict-params" && "excludeTurns" in params) { send({ id, error: { code: -32600, message: "Invalid request: unknown field `excludeTurns`" } }); return; }
    notify("item/agentMessage/delta", { itemId: "history", delta: "Old history must not replay" });
    if (method === "thread/resume" && scenario === "long-history" && params.excludeTurns !== true) { reply(id, { thread: { id: threadId, turns: [{ id: "old", status: "completed", items: ["x".repeat(40 * 1024 * 1024)] }] } }); return; }
    reply(id, { thread: { id: threadId, ephemeral: scenario === "ephemeral", status: { type: scenario === "active" ? "active" : "idle" } }, model, ...(scenario === "speeds-on" ? { serviceTier: "priority" } : scenario === "speeds-other" ? { serviceTier: "flex" } : {}), cwd: scenario === "wrong-folder" ? "/other" : params.cwd });
    // Loading a conversation with an active goal starts a turn nobody sent.
    if (scenario === "goal-active") setTimeout(() => { turnId = "unasked"; notify("turn/started", { turn: { id: turnId, status: "inProgress" } }); }, 10);
  } else if (method === "config/read") {
    if (scenario !== "own-servers") { send({ id, error: { code: -32601, message: "Method not found" } }); return; }
    reply(id, { config: { mcp_servers: { tracker: { command: "tracker-mcp" }, docs: { command: "docs-mcp" } } } });
  } else if (method === "thread/backgroundTerminals/list" && scenario.startsWith("commands")) {
    if (!experimental) { send({ id, error: { code: -32600, message: "thread/backgroundTerminals/list requires experimentalApi capability" } }); return; }
    const rows = [...terminals].filter(([, row]) => row.threadId === params.threadId).map(([processId, row]) => ({ processId, itemId: processId, cwd: "/fixture", command: row.command }));
    const from = Number(params.cursor ?? 0);
    reply(id, { data: rows.slice(from, from + 1), nextCursor: from + 1 < rows.length ? String(from + 1) : null });
  } else if (method === "thread/backgroundTerminals/terminate" && scenario.startsWith("commands")) {
    if (scenario !== "commands-stuck") terminals.delete(params.processId);
    reply(id, { terminated: scenario !== "commands-stuck" });
  } else if (method?.startsWith("thread/backgroundTerminals/")) {
    send({ id, error: { code: -32600, message: `Invalid request: unknown variant \`${method}\`` } });
  } else if (method === "thread/unarchive") {
    if (!archived || params.threadId !== "native-thread") throw new Error("Unexpected unarchive");
    if (scenario === "archived-denied") { send({ id, error: { code: -32000, message: "Unarchive denied" } }); return; }
    archived = scenario === "archived-still";
    reply(id, {});
  } else if (method === "thread/goal/get") {
    if (scenario === "no-goals") send({ id, error: { code: -32601, message: "Method not found" } });
    else reply(id, { goal: goal ? goalReply() : null });
  } else if (method === "thread/goal/clear") {
    if (scenario === "no-goals") { send({ id, error: { code: -32601, message: "Method not found" } }); return; }
    reply(id, { cleared: Boolean(goal) }); if (goal) send({ method: "thread/goal/cleared", params: { threadId } }); goal = undefined;
  } else if (method === "thread/goal/set") {
    if (params.origin !== "user") throw new Error("A goal the user set must say so");
    goal = { ...goal, ...(params.objective ? { objective: params.objective } : {}), status: params.status };
    reply(id, { goal: goalReply() }); goalChanged();
    if (goal.status === "active" && steps === 1 && scenario !== "goal-idle" && scenario !== "goal-wait") setTimeout(step, 20);
  } else if (method === "thread/compact/start") {
    if (scenario === "no-compact") { send({ id, error: { code: -32601, message: "Method not found" } }); return; }
    reply(id, {});
    if (scenario === "compact-silent") return;
    // Codex answers first, and names the turn only once it begins.
    setTimeout(() => {
      turnId = `turn-${++counter}`;
      notify("turn/started", { turn: { id: turnId, status: "inProgress" } });
      notify("item/started", { item: { type: "contextCompaction", id: "compact" } });
      if (scenario === "wait") return;
      notify("item/completed", { item: { type: "contextCompaction", id: "compact" } });
      finish();
    }, 20);
  } else if (method === "turn/start") {
    turnSettings = { model: params.model, effort: params.effort, serviceTier: params.serviceTier, approvalPolicy: params.approvalPolicy, sandboxPolicy: params.sandboxPolicy };
    turnId = `turn-${++counter}`;
    model = params.model ?? model;
    if (scenario === "goal-active" && !goal?.interrupted) throw new Error("The unasked turn was left running");
    if (goal && scenario !== "goal-active") {
      if (goal.status !== "paused") throw new Error("The goal was active before its first turn");
      steps = 0; counter -= 1; reply(id, { turn: { id: `turn-${counter + 1}`, status: "inProgress" } }); step(); return;
    }
    const acknowledge = () => reply(id, { turn: { id: turnId, status: "inProgress" } });
    const late = scenario === "early" || ASKS[scenario]?.early;
    if (!late) acknowledge();
    notify("turn/started", { turn: { id: turnId, status: "inProgress" } });
    if (scenario === "exit") { process.exit(1); return; }
    if (scenario === "reply-lost") { notify("item/agentMessage/delta", { itemId: "lost", delta: "Hel" }); BESIDE.retry(); finish("failed", "Codex could not reconnect"); return; }
    if (scenario === "fail") { finish("failed", "Model unavailable for this account"); return; }
    if (scenario.startsWith("steer")) { notify("item/agentMessage/delta", { itemId: "first", delta: "Without te" }); return; }
    if (scenario.startsWith("commands")) {
      terminals.set(`p${counter}`, { threadId, command: `/bin/zsh -lc 'pnpm dev --port ${counter}'` });
      if (counter === 1 && scenario === "commands") { spawnChild(); childSays("item/started", { item: { type: "commandExecution", id: "watch", command: "pnpm watch", status: "inProgress" } }); childSays("turn/completed", { turn: { id: "child-turn", status: "completed" } }); terminals.set("c1", { threadId: "child-thread", command: "pnpm watch" }); }
      if (scenario === "commands-end") setTimeout(() => terminals.clear(), 300);
      if (counter === 2) return;
    }
    // A command that goes on after the reply and ends by itself, with and without a list to read it from.
    if (scenario === "commands-outlive" || scenario === "outlive-unlisted") {
      const item = { type: "commandExecution", id: "server", command: "pnpm dev" }, turn = turnId;
      notify("item/started", { turnId: turn, item: { ...item, status: "inProgress" } });
      setTimeout(() => { terminals.clear(); notify("item/completed", { turnId: turn, item: { ...item, status: "completed", exitCode: 0 } }); }, 400);
    }
    // Each turn ends the command the turn before it left running. The first two leave one of their own.
    if (scenario === "outlive-later") {
      const command = { type: "commandExecution", command: "pnpm dev" };
      if (counter > 1) notify("item/completed", { turnId: `turn-${counter - 1}`, item: { ...command, id: `server-${counter - 1}`, status: "completed", exitCode: 0 } });
      if (counter < 3) notify("item/started", { turnId, item: { ...command, id: `server-${counter}`, status: "inProgress" } });
    }
    if (["wait", "slow-interrupt", "missing-interrupt"].includes(scenario)) return;
    if (scenario === "image" && !params.input.some((block) => block.type === "image" && block.url === "data:image/png;base64,aW1hZ2U=")) throw new Error("Missing image");
    if (scenario === "question") {
      approvalId = 900 + counter;
      send({ id: approvalId, method: "item/tool/requestUserInput", params: { threadId, turnId, itemId: "ask", isBlocking: true, questions: [
        { id: "db", header: "Database", question: "Which database?", options: [{ label: "SQLite", description: "Local file" }, { label: "Postgres", description: "Server" }] },
        { id: "token", header: "Token", question: "Paste the API token", isSecret: true, options: null },
      ] } });
      return;
    }
    if (ASKS[scenario]) {
      const { method: asked, child, before, early, ...rest } = ASKS[scenario];
      before?.();
      approvalId = 900 + counter;
      send({ id: approvalId, method: asked, params: { threadId: child ?? threadId, turnId: child ? "child-turn" : turnId, itemId: "command", ...rest } });
      if (early) setTimeout(acknowledge, 30);
      return;
    }
    if (scenario === "compaction") {
      notify("item/started", { item: { type: "contextCompaction", id: "compact" } });
      notify("item/completed", { item: { type: "contextCompaction", id: "compact" } });
    }
    if (scenario === "file-change-approval") {
      notify("item/started", { item: { type: "fileChange", id: "command", status: "inProgress", changes: [{ path: "src/a.ts", kind: { type: "update", move_path: "src/b.ts" }, diff: "" }, { path: "src/old.ts", kind: { type: "delete" }, diff: "" }] } });
      approvalId = 900 + counter;
      send({ id: approvalId, method: "item/fileChange/requestApproval", params: { threadId, turnId, itemId: "command" } });
      return;
    }
    if (scenario === "beyond-approval") {
      approvalId = 900 + counter;
      send({ id: approvalId, method: "item/commandExecution/requestApproval", params: { threadId, turnId, itemId: "command", command: "pwd", networkApprovalContext: { host: "example.com" }, additionalPermissions: { fileSystem: { write: ["/tmp/cache"] } } } });
      return;
    }
    if (scenario === "approval" || scenario === "file-approval") {
      approvalId = 900 + counter;
      send({ id: approvalId, method: scenario === "file-approval" ? "item/fileChange/requestApproval" : "item/commandExecution/requestApproval", params: { threadId, turnId, itemId: "command", command: "pwd", reason: "Inspect the working folder", availableDecisions: ["accept", "decline", "cancel"] } });
      return;
    }
    if (scenario === "helper-activity") {
      for (const method of ["item/started", "item/completed"]) notify(method, { item: { type: "subAgentActivity", id: "activity", agentThreadId: "child-thread", agentPath: "/root/look_around" } });
      finish(); return;
    }
    if (scenario.startsWith("automation")) {
      const automation = (title, more) => ({ id: `Automation_${title.length}`, title, prompt: "Private brief", schedule: "BEGIN:VEVENT\nDTSTART:20270104T090000Z\nRRULE:FREQ=HOURLY\nEND:VEVENT", is_enabled: true, next_run_time: "2027-01-04T09:00:00Z", ...more });
      const call = (tool, args, result) => notify("item/completed", { item: { type: "mcpToolCall", id: `call-${++counter}`, server: "codex_apps", tool: `automations.${tool}`, arguments: args, status: "completed", result: { content: [{ type: "text", text: "Action completed." }], structuredContent: { meta: null, content: [], structuredContent: result, isError: false } } } });
      const marker = (payload) => `\ue200genui\ue202${JSON.stringify(payload)}\ue201`;
      const say = (text) => { for (const part of text.match(/[^]{1,7}/gu)) notify("item/agentMessage/delta", { itemId: "answer", delta: part }); notify("item/completed", { item: { id: "answer", type: "agentMessage", text } }); };
      if (scenario === "automation-list") {
        call("peek", {}, { message: "Found 2 automations.", automations: [automation("Morning news report"), automation("Weekly tidy up")] });
        call("update", {}, { success: true, message: "Automation updated.", automation: automation("Weekly tidy up", { is_enabled: false }) });
        say(`Here they are.\n\n${marker({ list_automations: {} })}`);
      } else {
        if (scenario !== "automation-unknown") call("create", {}, { success: true, message: "Automation created.", automation: automation("Benchmark watch") });
        say(`It is set up.\n\n${marker({ display_automation: { automation_id: "Automation_15" } })}\n\nThat is all.`);
      }
      finish(); return;
    }
    if (scenario === "own-servers") { notify("item/agentMessage/delta", { itemId: "answer", delta: JSON.stringify(Object.keys(startedWith)) }); finish(); return; }
    BESIDE[scenario]?.();
    if (scenario === "helpers-ask-late") setTimeout(() => send({ id: 900, method: "item/commandExecution/requestApproval", params: { threadId: "child-thread", turnId: "child-turn", itemId: "late", command: "ls" } }), 60);
    if (scenario === "helpers" || scenario === "helpers-fail") setTimeout(() => childSays("turn/completed", { turn: scenario === "helpers-fail" ? { id: "child-turn", status: "failed", error: { message: "The model is overloaded." } } : { id: "child-turn", status: "completed" } }), 60);
    if (scenario === "long-output" || scenario === "oversized-output") {
      const aggregatedOutput = "x".repeat((scenario === "long-output" ? 6 : 33) * 1024 * 1024);
      notify("item/completed", { item: { type: "commandExecution", id: "long", command: "cat log", status: "completed", exitCode: 0, aggregatedOutput } });
    }
    respond();
    if (scenario === "early") acknowledge();
  } else if (method === "turn/steer") {
    if (params.expectedTurnId !== turnId || !["wait", "steer-mid-answer", "steer-unread", "steer-read"].includes(scenario)) throw new Error("The message named another turn");
    if (scenario.startsWith("steer")) {
      reply(id, { turnId });
      if (scenario === "steer-unread") return;
      notify("item/completed", { item: { id: "sent", type: "userMessage", clientId: params.clientUserMessageId, content: params.input } });
      if (scenario === "steer-read") return;
      // Read while an answer was streaming: that answer never completes, and the next one has another id.
      notify("item/agentMessage/delta", { itemId: "second", delta: "With tests." });
      notify("item/completed", { item: { id: "second", type: "agentMessage", text: "With tests." } });
      finish(); return;
    }
    reply(id, { turnId }); notify("item/agentMessage/delta", { itemId: "answer", delta: `Read: ${params.input[0].text}` }); finish("completed");
  } else if (method === "turn/interrupt" && params.threadId === "child-thread") {
    if (params.turnId !== "child-turn") throw new Error("Stopped a turn the subagent is not in");
    reply(id, {}); childSays("turn/completed", { turn: { id: "child-turn", status: "interrupted" } });
  } else if (method === "turn/interrupt") {
    reply(id, {});
    if (scenario === "goal-active") goal.interrupted = params.turnId;
    if (goal?.status === "active") throw new Error("Interrupted a step while its goal would start another");
    if (scenario === "missing-interrupt") return;
    if (scenario === "slow-interrupt") setTimeout(() => finish("interrupted"), 150);
    else finish("interrupted");
  }
  else if (id === approvalId && ASKS[scenario]) {
    // What the client answered is what this turn says.
    notify("item/agentMessage/delta", { itemId: "answer", delta: JSON.stringify(message.result ?? message.error) });
    finish("completed");
  }
  else if (id === approvalId && scenario === "question") {
    const answers = message.result?.answers ?? {};
    notify("item/agentMessage/delta", { itemId: "answer", delta: `Using ${answers.db?.answers?.[0] ?? "nothing"} with ${answers.token?.answers?.length ?? 0} token` });
    finish("completed");
  }
  else if (id === approvalId) {
    const decision = message.result?.decision;
    notify("serverRequest/resolved", { requestId: id });
    if (decision === "accept") respond();
    else if (decision === "decline" || decision === "cancel") finish("interrupted");
    else throw new Error("Approval widened beyond one command");
  }
});
