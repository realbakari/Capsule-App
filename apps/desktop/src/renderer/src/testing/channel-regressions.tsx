import { createRoot, type Root } from "react-dom/client";
import { channelRecipients, type ApprovalRequest, type ChannelOp, type ChannelPage, type ChannelPost, type ChannelView, type CreateChannelInput, type HarnessId, type Run, type RunEvent, type Session, type TaskReport, type TeamMemberState, type TeamMessage } from "@capsule/shared";
import { likelyMember } from "../features/channels/ChannelComposer";
import { ChannelsProvider } from "../features/channels/Channels";
import { ChannelsView } from "../features/channels/ChannelsView";
import { setDisplayPrefs } from "../lib/display-prefs";
import { setProfilePicture } from "../lib/profile-picture";
import { assert, fill, settle, spills, until } from "./control-harness";

const minutes = (ago: number) => new Date(Date.now() - ago * 60_000).toISOString();
/** The same, but never before today: a new day starts a new block, so just after midnight the feed would read differently. */
const today = (ago: number) => new Date(Math.max(Date.now() - ago * 60_000, new Date().setHours(0, 0, 0, 0))).toISOString();
const shortProjects = [{ id: "web", name: "Tidebook web", workingDirectory: "/work/web" }, { id: "api", name: "Tidebook API", workingDirectory: "/work/api" }];
const shortPeople = [
  { sessionId: "s-claude", name: "claude", harnessId: "claude" as HarnessId, projectId: "web", role: "Interface", readTo: 0 },
  { sessionId: "s-codex", name: "codex", harnessId: "codex" as HarnessId, projectId: "api", role: "Service and tests", readTo: 0 },
  { sessionId: "s-cursor", name: "cursor", harnessId: "cursor" as HarnessId, projectId: "web", role: "Docs", readTo: 0 },
];

const longProjects = [{ ...shortProjects[0]!, name: "Tidebook web application and design system" }, { ...shortProjects[1]!, name: "Tidebook API and background workers" }];
const longPeople = shortPeople.map((person, index) => ({ ...person, name: ["claude", "release-notes-writer-12", "antigravity-service-reviewer"][index]!, role: "Everything about how alerts are stored, sent and retried" }));
const LONG_WORD = "aVeryLongIdentifierThatNothingCanBreakBecauseItHasNoSpaces".repeat(3);

/** A channel that keeps what is written in it, with three agents in two projects. */
function fixture(more: { empty?: boolean; none?: boolean; /** How many requests wait. */ asking?: number; busy?: boolean; paused?: boolean; /** One agent’s last turn failed. */ stalled?: boolean; /** Messages the person pinned. */ pins?: number[]; /** Every check passed, and nothing was left unchecked. */ proven?: boolean; /** Names, commands, files and words as long as they come. */ long?: boolean } = {}) {
  const people = more.long ? longPeople : shortPeople, projects = more.long ? longProjects : shortProjects;
  let seq = 0;
  const say = (from: string, text: string, ago: number, extra: Partial<TeamMessage> = {}): TeamMessage => ({ seq: ++seq, teamId: "launch", from, text, mentions: [], createdAt: today(ago), ...extra });
  const messages: TeamMessage[] = more.empty ? [] : [
    say("you", "Tide alerts ship on Friday. @codex add the alerts endpoint, and keep the old one working.", 1_500, { task: { state: "done", owner: "codex", result: "Done", ...(more.proven ? {} : { notChecked: "How it behaves with more than a thousand harbors." }) } }),
    say("codex", "Added `POST /alerts`. The old route still answers, and all 48 tests pass.", 1_470, { thread: 1, runId: "run-endpoint" }),
    say("you", "@claude build the settings page on top of it.", 42, { files: [{ name: "settings-page.png", path: "/work/shots/settings-page.png", size: 48_200, mimeType: "image/png" }, { name: "alert-copy.md", path: "/work/shots/alert-copy.md", size: 1_900, mimeType: "text/markdown" }], task: { state: "open", owner: "claude" } }),
    say("claude", "@codex does an alert keep its time zone, or do I send one?", 38, { thread: 3 }),
    say("codex", "Send one. I store it as given:\n\n```ts\n{ harbor: \"north\", before: 30, zone: \"Europe/Oslo\" }\n```", 35, { thread: 3, runId: "run-zone" }),
    say("claude", "The page is up behind the `alerts` flag. Three states are left:\n\n- empty\n- saving\n- refused", 12, { runId: "run-page" }),
    say("claude", "@you should a refused alert keep what was typed? I would keep it.", 11, { runId: "run-page" }),
    say("cursor", "I’m drafting the guide. It needs two pictures once the page is final, with the time zone as in #5.", 4, { refs: [{ seq: 5, root: 3, from: "codex", text: "Send one. I store it as given" }] }),
  ];
  if (more.long) {
    for (const message of messages) { if (message.from === "codex") message.from = people[1]!.name; if (message.from === "cursor") message.from = people[2]!.name; if (message.task?.owner === "codex") message.task.owner = people[1]!.name; }
    messages[0]!.task!.notChecked = `How it behaves with more than a thousand harbors, and ${LONG_WORD}`;
    messages[2]!.files = [["Screenshot 2026-12-31 at 14.05.33 of the settings page.png", "image/png"], ["long-page.png", "image/png"], ["banner.png", "image/png"], ["icon.png", "image/png"],
      ["Alert copy for every language, second review with comments.final.md", "text/markdown"], [`${LONG_WORD}.json`, "application/json"], ["a.md", "text/markdown"]].map(([name, mimeType], index) => ({ name: name!, path: `/work/shots/${name}`, size: [48_200, 900, 12_400_000][index % 3]!, mimeType }));
    messages[5]!.text = `The page is up: https://tidebook.example/settings/alerts/${LONG_WORD} and \`${LONG_WORD}\`.\n\n| Harbor | Before | Zone | Note |\n| - | - | - | - |\n| north | 30 | Europe/Oslo | ${LONG_WORD} |`;
  }
  let view: ChannelView = {
    channel: { id: "launch", projectId: "", name: more.long ? "tide-alerts-for-every-harbor-in-the-north-and-the-south" : "tide-alerts", goal: "Ship tide alerts on Friday, without breaking the current app", members: more.empty ? people.slice(0, 2) : people, wakes: 0, seenTo: more.empty ? undefined : 5, pins: more.pins, createdAt: minutes(2_000), ...(more.paused ? { paused: "You stopped everyone. Choose Continue to start that work again, or write what to do instead.", stopped: true as const } : {}) },
    states: { "s-claude": more.asking ? "needs-you" : more.busy ? "working" : "idle", "s-codex": (more.asking ?? 0) > 1 ? "needs-you" : more.busy ? "working" : "idle", "s-cursor": "idle" }, unread: more.empty ? 0 : 3, asked: more.empty ? 0 : 1, stalled: more.stalled ? ["claude"] : [],
    answering: { "s-claude": 3, ...((more.asking ?? 0) > 1 ? { "s-codex": 1 } : {}) }, ...(more.empty ? {} : { last: { from: "cursor", text: "I’m drafting the guide. It needs two pictures once the page is final.", at: minutes(4) } }),
  };
  const quiet: ChannelView = { channel: { id: "design", projectId: "", name: "design-review", goal: "", members: people.slice(0, 1), wakes: 0, createdAt: minutes(9_000) }, states: { "s-claude": "idle" as TeamMemberState }, unread: 0, asked: 0, stalled: [], answering: {}, last: { from: "claude", text: "Both drafts keep the same spacing.", at: minutes(2_900) } };
  let list = more.none ? [] : [view, quiet];
  const ops: ChannelOp[] = [], created: CreateChannelInput[] = [], calls: string[] = [];
  let refuse: string | undefined;
  const heard = new Set<(payload: unknown) => void>();
  const change = () => { for (const handler of heard) handler({ command: "teams-updated" }); };
  const place = (next: ChannelView) => { view = next; list = list.map((item) => item.channel.id === next.channel.id ? next : item); return next; };
  const page = (limit: number): ChannelPage => {
    const posts: ChannelPost[] = messages.filter((message) => !message.thread).map((message) => {
      const below = messages.filter((item) => item.thread === message.seq), last = below.at(-1);
      return { ...message, replies: below.length, ...(last ? { lastReply: { seq: last.seq, at: last.createdAt, from: last.from, text: last.text, runId: last.runId } } : {}) };
    });
    return { posts: posts.slice(-limit), more: posts.length > limit, tasks: messages.filter((message) => message.task).reverse(), pinned: messages.filter((message) => view.channel.pins?.includes(message.seq)) };
  };
  const changed: Record<string, Array<{ path: string; added: number; removed: number }>> = {
    "run-endpoint": [{ path: "src/alerts.ts", added: 84, removed: 3 }, { path: "src/routes.ts", added: 6, removed: 1 }, { path: "test/alerts.test.ts", added: 61, removed: 0 }],
    "run-page": [{ path: "src/settings/Alerts.tsx", added: 132, removed: 8 }, { path: "src/settings/alerts.css", added: 40, removed: 0 }],
  };
  const api = {
    isDesktop: true, homeDir: "/home",
    on: (event: string, handler: (payload: unknown) => void) => { if (event === "state") heard.add(handler); return () => heard.delete(handler); },
    listChannels: async () => list,
    readChannel: async (id: string, limit: number) => id === "launch" ? page(limit) : { posts: [], more: false, tasks: [], pinned: [] },
    readChannelThread: async (_id: string, root: number) => messages.filter((message) => message.seq === root || message.thread === root),
    createChannel: async (input: CreateChannelInput) => { if (refuse) throw new Error(refuse); created.push(input); const next = { ...quiet, channel: { ...quiet.channel, id: "new", name: input.name, goal: input.topic } }; list = [next, ...list]; return next; },
    updateChannel: async (id: string, op: ChannelOp) => {
      ops.push(op);
      if (refuse) throw new Error(refuse);
      const target = list.find((item) => item.channel.id === id)!;
      if (op.type === "post") {
        const thread = op.replyTo;
        messages.push(say("you", op.text, 0, { ...(thread ? { thread } : {}), ...(op.files ? { files: op.files } : {}), ...(op.task ? { task: { state: "open", owner: channelRecipients(op.text, view.channel)[0] } } : {}) }));
      }
      if (op.type === "task") { const at = messages.findIndex((message) => message.seq === op.seq); messages[at] = { ...messages[at]!, task: { ...messages[at]!.task, state: op.state } }; }
      if (op.type === "pin") view = { ...view, channel: { ...view.channel, pins: [...(view.channel.pins ?? []).filter((seq) => seq !== op.seq), ...(op.pinned ? [op.seq] : [])] } };
      if (op.type === "retry") view = { ...view, stalled: [] };
      if (op.type === "edit") { const { type: _type, topic, ...rest } = op; view = { ...view, channel: { ...view.channel, notify: undefined, wakeLimit: undefined, followUps: undefined, ...rest, goal: topic } }; }
      if (op.type === "stop") view = { ...view, states: { "s-claude": "stopped", "s-codex": "stopped", "s-cursor": "idle" }, channel: { ...view.channel, paused: "You stopped everyone. Choose Continue to start that work again, or write what to do instead.", stopped: true } };
      if (op.type === "continue") view = { ...view, channel: { ...view.channel, paused: undefined, stopped: undefined } };
      const next = id === "launch" ? place({ ...view, ...(op.type === "seen" ? { unread: 0, asked: 0 } : {}) }) : target;
      setTimeout(change);
      return next;
    },
    deleteChannel: async (id: string) => { calls.push(`delete:${id}`); list = list.filter((item) => item.channel.id !== id); },
    turnDiff: async (runId: string) => ({ patch: "", files: changed[runId] ?? [], available: Boolean(changed[runId]) }),
    listRunEventPage: async (runId: string) => { const title = runId === "now-claude" ? "Edit src/settings/Alerts.tsx" : "pnpm test alerts"; return { hasMore: false, events: [{ id: runId, runId, type: "tool.started", timestamp: minutes(0), message: title, data: { streamKind: "tool", toolCallId: runId, title, status: "running" } }] as RunEvent[] }; },
    channelPicture: async (_id: string, seq: number, index: number) => { calls.push(`picture:${seq}:${index}`); return more.long ? drawing(...([[640, 400], [300, 4_000], [2_400, 120], [16, 16]] as const)[index]!) : drawing(); },
    readTaskReport: async (): Promise<TaskReport> => ({
      changes: more.long ? people.map((person, index) => ({ member: person.name, sessionId: person.sessionId, projectId: person.projectId, runId: index ? "run-endpoint" : "run-page", turns: 1, files: 1_204, added: 128_400, removed: 96_310, uncommitted: 3, ...(index ? {} : { lost: true as const }) })) : [
        { member: "codex", sessionId: "s-codex", projectId: "api", runId: "run-endpoint", turns: 1, files: 3, added: 151, removed: 4, uncommitted: 3 },
        { member: "claude", sessionId: "s-claude", projectId: "web", runId: "run-page", turns: 2, files: 2, uncommitted: 0 },
      ],
      checks: more.long ? [
        { command: `pnpm --filter @tidebook/service exec playwright test --project=chromium --grep "${LONG_WORD}"`, by: people[1]!.name, result: "failed" },
        { command: "xcodebuild test -project apps/ios/Tidebook.xcodeproj -scheme Tidebook -destination 'platform=iOS Simulator,name=iPhone 17 Pro Max'", by: "claude", result: "passed", stale: true },
        ...Array.from({ length: 10 }, (_, index) => ({ command: `pnpm --filter @tidebook/package-${index} test`, by: "claude", result: "passed" as const })),
      ] : more.proven ? [{ command: "pnpm test", by: "codex", result: "passed" }] : [
        { command: "pnpm lint", by: "codex", result: "passed", stale: true }, { command: "pnpm test alerts", by: "codex", result: "passed" },
        { command: "pnpm typecheck", by: "claude", result: "failed" }, { command: "pnpm --filter @tidebook/service build --mode production", by: "claude", result: "unknown" },
      ],
      readers: more.long ? [people[2]!.name, people[1]!.name] : ["cursor"],
    }),
    getPathForFile: (file: File) => `/files/${file.name}`,
    validateAttachments: async (files: Array<{ name: string; path: string }>) => files.map((file) => {
      if (file.name === "gone.png") throw new Error("gone.png no longer exists.");
      return { ...file, size: 2_048, ...(file.name.endsWith(".png") ? { mimeType: "image/png", thumbnail: drawing() } : { mimeType: "text/plain" }) };
    }),
    approvalReach: async () => undefined,
    resolveApproval: async (id: string, decision: string) => { calls.push(`${decision}:${id}`); },
  };
  const session = (id: string, projectId: string, harnessId: string) => ({ id, title: `#tide-alerts · ${harnessId}`, projectId, harnessId, agentId: harnessId, createdAt: minutes(2_000), updatedAt: minutes(1) }) as Session;
  const run = (id: string, sessionId: string) => ({ id, sessionId, projectId: "web", agentId: "a", prompt: "", status: "running", createdAt: minutes(1), updatedAt: minutes(1) }) as Run;
  const approval = { id: "ask", runId: "now-claude", sessionId: "s-claude", agentId: "claude", agentName: "claude", action: "pnpm add @tidebook/charts", target: "pnpm add @tidebook/charts", reason: "The page draws the tide curve with it.", status: "pending", createdAt: minutes(0), details: { kind: "execute", command: "pnpm add @tidebook/charts", locations: [], truncated: false, canApproveOnce: true, subject: { kind: "execute", title: "pnpm add @tidebook/charts", command: "pnpm add @tidebook/charts", paths: [] } } } as unknown as ApprovalRequest;
  const harness = (id: string, name: string) => ({ id, name, installed: true, readiness: "ready", runtimeRoute: "direct", detail: "" });
  const workspace = {
    api, projects, projectId: "web", sessions: [session("s-claude", "web", "claude"), session("s-codex", "api", "codex"), session("s-cursor", "web", "cursor")],
    projectRuns: more.busy || more.asking ? [run("now-claude", "s-claude"), run("now-codex", "s-codex")] : [], approvals: Array.from({ length: more.asking ?? 0 }, (_, index) => index ? { ...approval, id: `ask-${index}`, createdAt: minutes(index), ...(index % 2 ? { runId: "now-codex", sessionId: "s-codex", agentId: "codex", agentName: "codex", action: "pnpm publish --dry-run", reason: "Checks what the package would contain.", target: "pnpm publish --dry-run", details: { kind: "execute", command: "pnpm publish --dry-run", locations: [], truncated: false, canApproveOnce: true, subject: { kind: "execute", title: "pnpm publish --dry-run", command: "pnpm publish --dry-run", paths: [] } } } : {}) } : approval), harnesses: [harness("claude", "Claude Code"), harness("codex", "Codex"), harness("cursor", "Cursor"), harness("grok", "Grok Build")],
    status: { kind: "gateway" }, refresh: async () => undefined, setNotice: (text: string) => calls.push(`notice:${text}`), openFile: () => undefined, openPath: async (path: string) => { calls.push(`file:${path}`); },
    setView: (view: string) => calls.push(`view:${view}`), setProjectId: (_project: string, id: string) => calls.push(`open:${id}`), openInspector: (tab: string) => calls.push(`inspect:${tab}`),
    setConfirm: (confirm?: { title: string; onConfirm: () => void }) => { if (confirm) { calls.push(`confirm:${confirm.title}`); confirm.onConfirm(); } },
  };
  return { workspace, ops, created, calls, change, refuse: (why?: string) => { refuse = why; }, hear: (from: string, text: string) => { messages.push(say(from, text, 0)); place({ ...view, unread: view.unread + 1 }); change(); }, view: () => view };
}

const click = (scope: ParentNode, label: string) => {
  const found = Array.from(scope.querySelectorAll<HTMLButtonElement>("button")).find((node) => node.getAttribute("aria-label") === label || node.textContent?.trim().startsWith(label));
  assert(found, `No button: ${label}`);
  found!.click();
};
const key = (target: EventTarget, name: string, more: KeyboardEventInit = {}) => target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true, ...more }));

function mount(root: Root, fixed: ReturnType<typeof fixture>, name: string) {
  window.testWorkspace = fixed.workspace as never;
  root.render(<ChannelsProvider key={name}><div style={{ height: "100vh", display: "flex", minWidth: 0 }}><ChannelsView /></div></ChannelsProvider>);
}

/** A page of an app, as a screenshot of it would be. */
function drawing(width = 640, height = 400): string {
  const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
  const draw = canvas.getContext("2d")!;
  const box = (fill: string, ...at: [number, number, number, number]) => { draw.fillStyle = fill; draw.beginPath(); draw.roundRect(...at, 8); draw.fill(); };
  draw.fillStyle = "#f5f4f1"; draw.fillRect(0, 0, width, height);
  box("#26313b", 40, 36, 190, 20); box("#c9ccce", 40, 72, 320, 10);
  for (const [index, on] of [true, false, true].entries()) { const y = 116 + index * 84; box("#ffffff", 40, y, 560, 68); box("#3c4954", 62, y + 20, 130 + index * 22, 10); box("#c9ccce", 62, y + 40, 220, 8); box(on ? "#3f7d5c" : "#c9ccce", 536, y + 24, 40, 20); }
  return canvas.toDataURL("image/png");
}

/** A drawn portrait, wider than it is tall. */
async function portrait(): Promise<File> {
  const canvas = new OffscreenCanvas(480, 320), draw = canvas.getContext("2d")!;
  const sky = draw.createLinearGradient(0, 0, 0, 320); sky.addColorStop(0, "#f3b58a"); sky.addColorStop(1, "#5f7f95");
  draw.fillStyle = sky; draw.fillRect(0, 0, 480, 320);
  draw.fillStyle = "#26313b"; draw.beginPath(); draw.ellipse(240, 330, 118, 110, 0, 0, 7); draw.fill();
  draw.fillStyle = "#8c5a3c"; draw.beginPath(); draw.arc(240, 150, 66, 0, 7); draw.fill();
  draw.fillStyle = "#1c1512"; draw.beginPath(); draw.ellipse(240, 112, 72, 46, 0, 0, 7); draw.fill();
  return new File([await canvas.convertToBlob({ type: "image/png" })], "me.png", { type: "image/png" });
}

export async function runChannelRegressions(host: HTMLElement) {
  const previous = window.testWorkspace;
  const root = createRoot(host);
  const field = (scope: ParentNode = host.querySelector(".channel-main")!) => scope.querySelector<HTMLTextAreaElement>(".channel-composer textarea")!;
  const starts = () => host.querySelector(".channel-main .channel-starts")?.textContent;
  localStorage.removeItem("capsule.channel"); await setProfilePicture(undefined);
  try {
    const live = fixture({ busy: true });
    mount(root, live, "live");
    await until(() => host.querySelectorAll(".channel-link:not(.channel-create)").length === 2, "No channels");
    assert(host.querySelector(".channel-link em[data-asked]")?.textContent === "3", "The list does not show what is new");
    key(window, "ArrowDown", { altKey: true });
    await until(() => host.querySelector('.channel-link[aria-current="page"]')?.textContent?.startsWith("tide-alerts"), "Alt+Down did not open the first channel");
    await until(() => live.ops.some((op) => op.type === "seen"), "Opening a channel does not mark it read");
    await until(() => host.querySelectorAll(".channel-message").length === 5, "The feed is not shown");
    assert(host.querySelectorAll(".channel-message[data-joined]").length === 1, "One author's messages a minute apart are not one block");
    assert(host.querySelector(".channel-new"), "Nothing marks where the new messages begin");
    assert(host.querySelector('.channel-mention[data-you]')?.textContent === "@you", "A name is not set apart");
    assert(getComputedStyle(host.querySelector(".channel-message .md-list")!).listStyleType === "disc", "A list in a message has lost its bullets");
    await until(() => host.querySelectorAll(".channel-changes").length === 1, "What a turn changed is not shown once, or is told twice for a finished task");
    assert(host.querySelector(".channel-changes")!.textContent?.includes("2 files"), "The changes are not counted");

    // A finished task says what came of it while its changes wait for a commit, and leads to each of them.
    const result = await until(() => host.querySelector<HTMLElement>('[data-seq="1"] .channel-task[data-result]'), "A finished task does not say what came of it");
    const rows = Array.from(result.querySelectorAll("dd > *"), (row) => row.textContent!.replace(/\s+/gu, " "));
    assert(rows[0]!.startsWith("codex 3 files in Tidebook API") && rows[1]!.startsWith("claude 2 files in Tidebook web"), `The card says ${rows.join(" | ")}`);
    assert(rows[2] === "pnpm typecheckFailed" && rows[3] === "pnpm lintOut of date" && rows[4]!.endsWith("No result") && rows[5] === "pnpm test alertsPassed", `The checks say ${rows.join(" | ")}`);
    assert(rows[6] === "cursor" && rows[7]!.startsWith("How it behaves"), `The card ends with ${rows.slice(6).join(" | ")}`);
    assert(!host.querySelector('[data-seq="3"] .channel-task[data-result]'), "An open task has a result");
    click(result, "Review"); assert(live.calls.includes("open:s-codex") && live.calls.includes("inspect:changes"), "Its changes do not open in Review");
    click(result, "What came of it"); await until(() => !result.hasAttribute("data-result"), "The card does not fold"); click(result, "What came of it");
    await until(() => result.hasAttribute("data-result"), "The card does not open again");
    // An agent's step is under the message that asked for it. What no message here asked for is above the box.
    await until(() => host.querySelector('[data-seq="3"] .channel-work')?.textContent?.includes("Alerts.tsx"), "The message does not say what its agent is doing");
    assert(host.querySelector(".channel-now")!.textContent?.includes("claudeWorking") && host.querySelector(".channel-now")!.textContent?.includes("pnpm test alerts"), `The line above the box says ${host.querySelector(".channel-now")!.textContent}`);
    assert(host.querySelector(".channel-link small")?.textContent === "claude and codex working", `The list says ${host.querySelector(".channel-link small")?.textContent}`);
    assert(host.querySelectorAll(".channel-link:not(.channel-create) small")[1]?.textContent === "claude: Both drafts keep the same spacing.", "The list does not say what was said last");

    // Who a message starts is said before it is sent.
    fill(field(), "The service tests are slow"); await settle();
    assert(starts() === "Starts no one", `Naming nobody says ${starts()}`);
    click(host, "Ask codex"); await settle();
    assert(field().value === "@codex The service tests are slow" && starts() === "Starts codex", `Asking codex says ${starts()}`);
    assert(likelyMember("the interface of the service", shortPeople, () => undefined) === undefined, "A guess was made between two equal matches");
    fill(field(), "@c"); field().setSelectionRange(2, 2); field().dispatchEvent(new Event("select", { bubbles: true }));
    await until(() => host.querySelectorAll('.channel-names [role="option"]').length === 3, "No agents are offered after @");
    key(field(), "ArrowDown"); await settle(); key(field(), "Enter"); await settle();
    assert(field().value === "@codex " && !live.ops.some((op) => op.type === "post"), `Choosing a name wrote ${field().value}`);
    fill(field(), "@codex speed them up"); host.querySelector<HTMLButtonElement>(".channel-main .channel-as-task")!.click(); await settle();
    live.refuse("The disk is full."); key(field(), "Enter");
    await until(() => live.calls.includes("notice:The disk is full."), "A refusal says nothing");
    assert(field().value === "@codex speed them up", "A refused message was lost");
    live.refuse(); await settle(); key(field(), "Enter");
    await until(() => host.querySelectorAll(".channel-message").length === 6 && !field().value, "The message was not sent");
    assert(JSON.stringify(live.ops.filter((op) => op.type === "post").at(-1)) === JSON.stringify({ type: "post", text: "@codex speed them up", task: true }), "The message was not sent as a task");
    assert(!host.querySelector(".channel-new"), "Writing left the mark for new messages");

    // A thread answers whoever spoke there last, and gives the focus back.
    const asked = host.querySelector<HTMLButtonElement>('[data-seq="3"] .channel-replies')!;
    asked.click();
    const thread = await until(() => host.querySelector<HTMLElement>('.channel-aside[aria-label="Thread"] .channel-composer') && host.querySelector<HTMLElement>(".channel-aside"), "The thread did not open");
    await until(() => document.activeElement === field(thread), "The thread's box is not ready to write in");
    fill(field(thread), "Thanks"); await settle();
    assert(thread.querySelector(".channel-starts")?.textContent === "Starts codex", "A reply does not say whom it starts");
    key(field(thread), "Enter");
    await until(() => live.ops.some((op) => op.type === "post" && op.replyTo === 3), "The reply left its thread");
    key(field(thread), "Escape");
    await until(() => !host.querySelector(".channel-aside") && document.activeElement === asked, "Closing the thread lost the place");

    // Files go with a message, or are one. They wait in the draft, and a refusal leaves them there.
    const paste = (...files: File[]) => { const data = new DataTransfer(); for (const file of files) data.items.add(file); field().dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })); };
    const chips = () => Array.from(host.querySelectorAll(".channel-main .attached-files > span"), (chip) => chip.textContent || chip.querySelector("button")!.title);
    const sendButton = () => host.querySelector<HTMLButtonElement>('.channel-main .channel-composer [type="submit"]')!;
    assert(sendButton().disabled, "An empty message can be sent");
    paste(new File(["x"], "tide-page.png", { type: "image/png" })); await until(() => chips().join() === "Open tide-page.png", `A pasted picture is not attached: ${chips().join()}`);
    assert(!sendButton().disabled && starts() === "Starts no one", "A picture alone cannot be sent");
    paste(new File(["x"], "gone.png", { type: "image/png" })); await until(() => live.calls.includes("notice:gone.png no longer exists."), "A file that cannot be added says nothing");
    const main = host.querySelector(".channel-main")!, dragged = new DataTransfer(); for (let index = 0; index < 8; index += 1) dragged.items.add(new File(["x"], `log-${index}.txt`, { type: "text/plain" }));
    main.dispatchEvent(new DragEvent("dragover", { dataTransfer: dragged, bubbles: true, cancelable: true })); await until(() => host.querySelector(".channel-composer[data-dropping]"), "A file held over the channel is not expected");
    main.dispatchEvent(new DragEvent("drop", { dataTransfer: dragged, bubbles: true, cancelable: true })); await until(() => live.calls.includes("notice:A message can carry up to 8 files."), "Too many files say nothing");
    assert(chips().length === 1 && !host.querySelector(".channel-composer[data-dropping]"), "A drop that was refused left something");
    live.refuse("The disk is full."); fill(field(), "@claude this looks wrong"); await settle(); key(field(), "Enter"); await until(() => live.calls.filter((call) => call === "notice:The disk is full.").length === 2, "The refusal says nothing");
    assert(chips().length === 1 && localStorage.getItem("capsule.channelDraftFiles")?.includes("tide-page.png"), "A refused message lost its picture"); live.refuse(); await settle();
    key(field(), "Enter"); await until(() => !chips().length && !field().value, "The picture was not sent");
    const sentFiles = live.ops.filter((op) => op.type === "post").at(-1)!;
    assert(sentFiles.type === "post" && sentFiles.files?.length === 1 && sentFiles.files[0]!.path === "/files/tide-page.png" && !sentFiles.files[0]!.thumbnail, `What was sent is ${JSON.stringify(sentFiles)}`);
    await until(() => Array.from(host.querySelectorAll(".channel-main .channel-message")).at(-1)?.querySelector('[aria-label="Open attachment tide-page.png"]'), "The message does not show its picture");
    const picture = host.querySelector<HTMLElement>('.channel-main [data-seq="3"] .message-attachment-image')!; picture.scrollIntoView();
    const image = await until(() => picture.querySelector("img"), "The picture does not load"); await image.decode();
    const shown = image.getBoundingClientRect(), frame = picture.getBoundingClientRect();
    assert(Math.abs(shown.width - frame.width) < 1 && Math.abs(shown.height - frame.height) < 1 && Math.abs(shown.width / shown.height - image.naturalWidth / image.naturalHeight) < 0.02, "A picture is cut, or has a frame around it");
    click(host.querySelector('[data-seq="3"]')!, "Open attachment alert-copy.md"); assert(live.calls.includes("file:/work/shots/alert-copy.md"), "A file does not open");

    // Sending a task back opens it again, with its owner named in its thread.
    click(host.querySelector('[data-seq="1"] .channel-task')!, "Send back");
    const back = await until(() => host.querySelector<HTMLElement>(".channel-aside .channel-composer"), "Sending back does not open the thread");
    await until(() => field(back).value === "@codex `pnpm typecheck` failed." && document.activeElement === field(back), `Sending back wrote ${field(back).value}`);
    await until(() => live.ops.some((op) => op.type === "task" && op.seq === 1 && op.state === "open") && !host.querySelector('[data-seq="1"] [data-result]'), "The task was not opened again");
    fill(field(back), ""); await settle(); click(host.querySelector('.channel-main [data-seq="1"]')!, "Mark as done"); await until(() => host.querySelector('.channel-main [data-seq="1"] [data-result]'), "Finishing it again shows nothing");
    click(host, "Close thread"); await until(() => !host.querySelector(".channel-aside"), "The thread did not close");

    // Reading back lets go of the end, and one press returns to it.
    const feed = host.querySelector<HTMLElement>(".channel-feed")!;
    // The box can shrink before the feed is told that what is in it got shorter, which moved it up.
    const content = feed.firstElementChild as HTMLElement;
    feed.style.maxHeight = "20rem"; content.style.paddingBottom = "20rem"; await settle();
    feed.scrollTop = feed.scrollHeight; await settle();
    content.style.paddingBottom = "";
    await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
    feed.style.maxHeight = "12rem"; await until(() => feed.scrollHeight - feed.scrollTop - feed.clientHeight < 2, "The feed did not keep its end in view");
    assert(!host.querySelector(".channel-latest"), "The end is offered to someone who is there");
    feed.scrollTop = 0; await until(() => host.querySelector(".channel-latest")?.textContent === "Latest", "There is no way back to the end");
    const told = () => live.ops.filter((op) => op.type === "seen").length, heard = told();
    live.hear("codex", "Down to 11 seconds."); await until(() => host.querySelector(".channel-latest")?.textContent === "1 new", "What came meanwhile is not counted");
    assert(feed.scrollTop === 0, "A message moved what was being read");
    await settle(); assert(told() === heard, "A message below what is on screen was marked read");
    click(host, "1 new"); await until(() => !host.querySelector(".channel-latest") && feed.scrollHeight - feed.scrollTop - feed.clientHeight < 2, "The end was not reached");
    await until(() => told() > heard, "Going to the end did not mark the message read");
    feed.style.maxHeight = "";

    // A number leads to the message it names, in its thread.
    host.querySelector<HTMLButtonElement>('[data-seq="8"] .channel-ref')!.click();
    const found = await until(() => host.querySelector<HTMLElement>(".channel-aside [data-found]"), "A message's number leads nowhere");
    assert(found.dataset.seq === "5", `The number led to message ${found.dataset.seq}`);

    // What is pinned stays at hand, and leads back.
    assert(!Array.from(host.querySelectorAll(".channel-tab")).some((tab) => tab.textContent?.startsWith("Pinned")), "Pinned is offered while nothing is");
    click(host.querySelector('.channel-main [data-seq="6"]')!, "Pin"); await until(() => host.querySelector('.channel-main [data-seq="6"] .channel-pinned'), "A message cannot be pinned");
    (await until(() => Array.from(host.querySelectorAll<HTMLButtonElement>(".channel-tab")).find((tab) => tab.textContent === "Pinned1"), "What is pinned is not counted")).click(); const pinned = await until(() => host.querySelector<HTMLElement>('.channel-aside[aria-label="Pinned"]'), "What is pinned is not listed");
    assert(pinned.querySelectorAll("li").length === 1 && pinned.textContent?.includes("behind the alerts flag"), `Pinned shows ${pinned.textContent}`);
    click(pinned, "Unpin"); await until(() => pinned.textContent?.includes("Nothing is pinned"), "A message cannot be unpinned"); click(pinned, "Close pinned");

    // An agent named who is not here can be added from where it was named.
    fill(field(), "@grok check the tides"); await until(() => starts() === "grok isn’t here yet", `Naming an agent from elsewhere says ${starts()}`);
    click(host, "Add grok"); await until(() => live.ops.some((op) => op.type === "add" && op.member.harnessId === "grok" && op.member.projectId === "web"), "It cannot be added");

    // What was written stays, and is shown in the list from another channel.
    fill(field(), "Half a thought"); await settle();
    click(host.querySelector(".channel-list")!, "design-review"); await until(() => host.querySelector(".channel-link small")?.textContent === "claude and codex working" && !field().value, "The other channel did not open");
    assert(localStorage.getItem("capsule.channelDrafts")?.includes("Half a thought"), "A draft is not kept for the next start");
    click(host.querySelector(".channel-list")!, "tide-alerts"); await until(() => field()?.value === "Half a thought", "The draft is gone"); fill(field(), "");

    // Its own settings, which start as everywhere else.
    const setting = async (label: string, option: string) => { click(document.querySelector(".channel-dialog")!, label); const row = await until(() => Array.from(document.querySelectorAll<HTMLElement>('[role="option"], [role="menuitemradio"]')).find((node) => node.textContent?.startsWith(option)), `${label} does not offer ${option}`); row.click(); await settle(); };
    click(host, "Channel options"); (await until(() => Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((item) => item.textContent?.includes("Settings")), "The channel has no settings")).click();
    await until(() => document.querySelector(".channel-dialog-settings"), "The settings did not open");
    await setting("Notifications", "Messages that name you"); await setting("Turns before agents wait for you", "50");
    document.querySelector<HTMLFormElement>(".channel-dialog")!.requestSubmit(); await until(() => !document.querySelector(".channel-dialog"), "The settings were not saved");
    const saved = live.ops.filter((op) => op.type === "edit").at(-1);
    assert(saved?.type === "edit" && saved.notify === "asks" && saved.wakeLimit === 50 && saved.followUps === undefined, `The settings saved were ${JSON.stringify(saved)}`);

    // The person's picture: the middle square, beside what they wrote, until it is removed.
    host.querySelector<HTMLButtonElement>(".channel-own")!.click();
    const you = await until(() => host.querySelector<HTMLElement>(".channel-you"), "One's own mark does not lead to the picture");
    const choose = (file: File) => { const files = new DataTransfer(); files.items.add(file); const input = you.querySelector<HTMLInputElement>('input[type="file"]')!; input.files = files.files; input.dispatchEvent(new Event("change", { bubbles: true })); };
    choose(new File(["not a picture"], "notes.png", { type: "image/png" }));
    await until(() => live.calls.some((call) => call.startsWith("notice:That picture couldn’t be read")), "A file that is no picture says nothing");
    choose(await portrait());
    const mine = await until(() => host.querySelector<HTMLImageElement>('[data-seq="1"] .channel-face img'), "The picture is not beside the person's messages");
    await mine.decode(); assert(mine.naturalWidth === 128 && mine.naturalHeight === 128, `The picture is kept at ${mine.naturalWidth} by ${mine.naturalHeight}`);
    click(you, "Remove your picture"); await until(() => !host.querySelector(".channel-face[data-you] img") && !localStorage.getItem("capsule.profile-picture"), "The picture cannot be removed");

    // A task, the agents, and Stop.
    click(host, "Tasks"); await until(() => host.querySelectorAll(".channel-tasks li").length === 3, "The tasks are not listed");
    click(host.querySelector(".channel-tasks")!, "Mark as done");
    await until(() => live.ops.some((op) => op.type === "task" && op.state === "done"), "A task cannot be finished");
    click(host.querySelector(".channel-main")!, "3 agents"); await until(() => host.querySelectorAll(".channel-agent").length === 3, "The agents are not listed");
    click(host, "Remove cursor"); await until(() => live.ops.some((op) => op.type === "remove"), "An agent cannot be removed");
    click(host, "codexTidebook API"); assert(live.calls.includes("open:s-codex"), "An agent does not open its conversation");
    click(host, "2 files"); assert(live.calls.includes("open:s-claude"), "The changes do not open in Review");
    click(host, "Stop everyone"); await until(() => host.querySelector(".channel-note")?.textContent?.includes("You stopped everyone") && !host.querySelector(".channel-now"), "Stop did not stop everyone");
    click(host, "Continue"); await until(() => !host.querySelector(".channel-note"), "Continue did not go on");
    live.hear("codex", "The tests take 9 seconds now.");
    await until(() => Array.from(host.querySelectorAll(".channel-message[data-arrived]")).at(-1)?.textContent?.includes("9 seconds"), "A message that came is not shown");
    try {
      for (const [timeFormat, wanted] of [["24h", false], ["12h", true]] as const) {
        setDisplayPrefs({ timeFormat }); mount(root, live, timeFormat);
        // The view drawn before this one is still there until React replaces it.
        await until(() => { const time = host.querySelector('[data-seq="8"] header time')?.textContent; return time && /[ap]m/i.test(time) === wanted; }, `The times are not in the ${timeFormat} clock`);
      }
    } finally { setDisplayPrefs({ timeFormat: "system" }); }

    // What an agent asks is answered here.
    const asking = fixture({ asking: 4 });
    mount(root, asking, "asking");
    await until(() => host.querySelector(".channel-now .conversation-approval"), "A request does not reach the channel");
    assert(host.querySelector(".channel-link small")?.textContent === "claude and codex need you", `While it asks, the list says ${host.querySelector(".channel-link small")?.textContent}`);
    await new Promise((resolve) => setTimeout(resolve, 700));
    const reach = host.querySelector(".channel-now-row .chip")!.getBoundingClientRect(), writing = host.querySelector(".channel-composer")!.getBoundingClientRect();
    assert(host.querySelectorAll(".channel-asks .conversation-approval").length === 4 && reach.height > 0 && reach.bottom <= writing.top, "Several requests hide Stop");
    const askers = Array.from(host.querySelectorAll(".channel-asks .approval-asker"), (line) => line.textContent);
    assert(askers[0]?.startsWith("codex") && askers[0].includes("Tide alerts ship on Friday") && askers[1]?.startsWith("claude") && askers[1].includes("build the settings page") && askers[2]?.startsWith("codex"), `The requests are not one list, oldest first, each with its work: ${askers.join(" | ")}`);
    const name = host.querySelector(".channel-asks .approval-asker bdi")!;
    assert(name.getClientRects().length === 1 && name.getBoundingClientRect().height < 24, "An agent's name is broken over lines");
    click(host, "Approve once"); await until(() => asking.calls.includes("approved_once:ask-3"), "A request cannot be answered in the channel");
    click(host.querySelector(".channel-asks")!, "@claude build the settings page on top of it."); await until(() => host.querySelector(".channel-aside .channel-thread-start")?.textContent?.includes("build the settings page"), "A request does not lead to its work");

    // A turn that failed can be started again from here.
    const stalled = fixture({ stalled: true });
    mount(root, stalled, "stalled");
    await until(() => host.querySelector(".channel-note")?.textContent?.startsWith("claude stopped before finishing"), "An agent that failed is not said");
    click(host, "Try again"); await until(() => stalled.ops.some((op) => op.type === "retry") && !host.querySelector(".channel-note"), "It cannot be started again");

    // Making one: a refusal keeps what was written.
    localStorage.removeItem("capsule.channel");
    const none = fixture({ none: true });
    mount(root, none, "none");
    await until(() => host.querySelector(".channels-empty"), "No first screen");
    none.refuse("There is already a channel named #release-plan."); click(host, "New channel");
    const dialog = await until(() => document.querySelector<HTMLFormElement>(".channel-dialog"), "No form");
    fill(dialog.querySelector("input")!, "Release plan"); click(dialog, "Add agent"); await settle();
    assert(dialog.textContent?.includes("Shown as #release-plan"), "The form does not show the name it will have");
    dialog.requestSubmit(); await until(() => dialog.querySelector('[role="alert"]')?.textContent?.includes("already a channel"), "A refusal says nothing");
    none.refuse(); dialog.requestSubmit(); await until(() => !document.querySelector(".channel-dialog") && none.created.length === 1, "The channel was not made");
    assert(none.created[0]!.name === "release-plan" && none.created[0]!.members.length === 2, `The form sent ${JSON.stringify(none.created[0])}`);

    // Nothing runs out of its box or is cut without saying the rest, however long it is and however narrow the window.
    localStorage.setItem("capsule.channel", "launch");
    const long = fixture({ busy: true, long: true });
    mount(root, long, "long");
    const card = await until(() => host.querySelector<HTMLElement>('[data-seq="1"] [data-result]'), "The long channel has no card");
    assert(card.querySelector(".channel-result-actions button")?.textContent === "Send back", "A failed check does not put sending back first");
    assert(card.querySelector(".channel-result-more")?.textContent === "10 others passedShow" && card.querySelectorAll("dd code").length === 2, `Twelve checks read ${card.querySelectorAll("dd")[1]?.textContent}`);
    click(card, "10 others passed"); await until(() => card.querySelectorAll("dd code").length === 12, "The passed checks cannot be read"); click(card, "10 others passed");
    for (const picture of Array.from(host.querySelectorAll<HTMLElement>('.channel-main [data-seq="3"] .message-attachment-image'))) { picture.scrollIntoView(); await until(() => picture.querySelector("img")?.complete, "A picture does not load"); }
    const before = host.style.width;
    try {
      for (const width of [340, 560, 760, 1_080]) {
        host.style.width = `${width}px`; await settle();
        const faults = spills(host); assert(!faults.length, `At ${width}px: ${faults.slice(0, 6).join("; ")}`);
        const cut = Array.from(host.querySelectorAll<HTMLElement>(".channel-message-main > header strong")).find((name) => name.scrollWidth > name.clientWidth && (name.nextElementSibling as HTMLElement).clientWidth > 24 && name.nextElementSibling!.tagName === "SPAN");
        assert(!cut, `At ${width}px the name ${cut?.textContent} is cut while its project has room`);
        const slivers = Array.from(host.querySelectorAll(".message-attachment-image")).map((picture) => picture.getBoundingClientRect()).filter((box) => Math.min(box.width, box.height) < 40);
        assert(!slivers.length, `At ${width}px a picture is ${slivers[0]?.width} by ${slivers[0]?.height}`);
      }
      host.querySelector<HTMLButtonElement>('[data-seq="3"] .channel-replies')!.click(); await until(() => host.querySelector(".channel-aside .channel-composer"), "The long thread did not open");
      assert(!spills(host).length, `The thread: ${spills(host).slice(0, 6).join("; ")}`);
    } finally { host.style.width = before; }
    click(card, "What came of it"); await until(() => card.textContent?.includes("Done, 1 check failed"), "A folded card hides that a check failed");

    // The next step is first: a look at the changes, unless every check passed and another agent read them.
    const proven = fixture({ proven: true });
    mount(root, proven, "proven");
    await until(() => host.querySelector(".channel-result-actions button")?.textContent === "Commit…", "Proven work does not offer the commit first");

    // A paired device reads.
    localStorage.setItem("capsule.channel", "launch");
    const paired = fixture({ busy: true }); (paired.workspace.api as { isDesktop: boolean }).isDesktop = false;
    mount(root, paired, "paired");
    await until(() => host.querySelectorAll(".channel-message").length === 5, "A paired device cannot read");
    assert(!host.querySelector(".channel-composer, .channel-create, .channel-now .chip, [aria-label='Channel options'], [aria-label='Make this a task']") && !paired.ops.length, "A paired device is offered a change");
    await until(() => host.querySelector('[data-seq="1"] [data-result]') && !Array.from(host.querySelectorAll(".channel-result-actions button")).some((button) => button.textContent !== "Review"), "A paired device cannot read what came of a task, or is offered a change to it");
    const talking = fixture({ busy: true }); Object.assign(talking.workspace.api as object, { isDesktop: false, remoteMode: "control", channelPosts: true });
    mount(root, talking, "talking");
    await until(() => host.querySelector(".channel-composer") && host.querySelector(".channel-now .chip"), "A paired device that may control cannot talk");
    assert(!host.querySelector(".channel-create, [aria-label='Channel options']"), "A paired device is offered the channel's settings");
    fill(host.querySelector<HTMLTextAreaElement>(".channel-composer textarea")!, "@grok check the tides"); await settle();
    assert(!host.querySelector(".channel-ask, .channel-own"), "A paired device is offered an agent to add or this computer's picture");
  } finally {
    root.unmount(); window.testWorkspace = previous; for (const kept of ["channel", "channelDrafts", "channelDraftFiles", "profile-picture"]) localStorage.removeItem(`capsule.${kept}`);
  }
}

export type ChannelPreview = "feed" | "thread" | "tasks" | "agents" | "asking" | "empty" | "first" | "naming" | "create" | "paused" | "pinned" | "stalled" | "settings" | "adding" | "attached" | "long" | "long-card" | "long-files" | "long-thread" | "long-tasks" | "long-agents";
/** One state of the page, for a picture of it. */
export async function renderChannelPreview(root: Root, host: HTMLElement, surface: ChannelPreview) {
  root.render(null); await settle();
  await setProfilePicture(surface === "empty" ? undefined : await portrait());
  document.querySelector<HTMLElement>(":focus")?.blur();
  if (surface === "first") localStorage.removeItem("capsule.channel"); else localStorage.setItem("capsule.channel", "launch");
  mount(root, fixture({ long: surface.startsWith("long"), busy: surface !== "asking" && surface !== "paused" && surface !== "stalled", stalled: surface === "stalled", pins: surface === "pinned" ? [1, 6] : undefined, asking: surface === "asking" ? 2 : 0, empty: surface === "empty", none: surface === "first", paused: surface === "paused" }), `${surface}-${Date.now()}`);
  await until(() => host.querySelector(surface === "first" ? ".channels-empty" : surface === "empty" ? ".channel-first" : ".channel-changes"));
  if (surface === "thread" || surface === "long-thread") { host.querySelector<HTMLButtonElement>('[data-seq="3"] .channel-replies')!.click(); await until(() => host.querySelector(".channel-aside .channel-composer")); }
  if (surface === "tasks" || surface === "long-tasks") click(host, "Tasks");
  if (surface === "agents" || surface === "long-agents") click(host.querySelector(".channel-main")!, "3 agents");
  if (surface === "create" ) { click(host, "New channel"); await until(() => document.querySelector(".channel-dialog")); }
  if (surface === "naming") { const field = host.querySelector<HTMLTextAreaElement>(".channel-composer textarea")!; field.focus(); fill(field, ""); await settle(); fill(field, "Is the service ready? @"); field.setSelectionRange(23, 23); field.dispatchEvent(new Event("select", { bubbles: true })); await until(() => host.querySelector(".channel-names")); }
  if (surface === "pinned") click(host.querySelector(".channel-head")!, "Pinned");
  if (surface === "adding") { const field = host.querySelector<HTMLTextAreaElement>(".channel-composer textarea")!; fill(field, "@grok check the tides"); }
  if (surface === "attached") { const field = host.querySelector<HTMLTextAreaElement>(".channel-composer textarea")!, data = new DataTransfer(); for (const name of ["settings-page.png", "release-notes.md"]) data.items.add(new File(["x"], name)); fill(field, "@claude this looks wrong"); field.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })); await until(() => host.querySelectorAll(".attached-files > span").length === 2); host.querySelector(".channel-feed")!.scrollTop = 0; }
  if (surface === "settings") { click(host, "Channel options"); (await until(() => Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find((item) => item.textContent?.includes("Settings")))).click(); await until(() => document.querySelector(".channel-dialog-settings")); }
  if (surface === "long-card") host.querySelector('[data-seq="1"]')!.scrollIntoView(); if (surface === "long-files") host.querySelector('[data-seq="3"]')!.scrollIntoView();
  await settle();
  assert(host.scrollWidth <= host.clientWidth + 1, `The ${surface} page is wider than its window`);
  const box = Array.from(host.querySelectorAll<HTMLElement>(".channel-composer")).at(-1);
  if (box) assert(box.getBoundingClientRect().bottom <= window.innerHeight + 1, `The message box is below the window (${surface})`);
}
