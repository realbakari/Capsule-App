import { createRoot } from "react-dom/client";
import { Composer } from "../features/conversation/Composer";
import { appearanceCssVars, DEFAULT_DARK_PALETTE, DEFAULT_LIGHT_PALETTE, PRESET_HARNESSES } from "@capsule/shared";
import { openComposerControl } from "../lib/composer-controls";
import { isMac } from "../lib/keybindings";
import { settle, until } from "./control-harness";

function assert(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

/** Exercise the actual dock, including container queries and scaled text. */
export async function runComposerLayoutRegressions(host: HTMLElement, base: Record<string, unknown>) {
  const previous = window.testWorkspace;
  const savedApi = window.capsule;
  window.capsule = base.api as typeof window.capsule;
  const savedStyle = host.style.cssText;
  const savedFont = document.documentElement.style.fontSize;
  const savedRootStyle = document.documentElement.style.cssText;
  const savedTheme = document.documentElement.dataset.theme;
  const root = createRoot(host);
  try {
    for (const theme of ["dark", "light"]) {
      document.documentElement.dataset.theme = theme;
      for (const [name, value] of Object.entries(appearanceCssVars(theme === "light" ? DEFAULT_LIGHT_PALETTE : DEFAULT_DARK_PALETTE))) {
        document.documentElement.style.setProperty(name, value);
      }
      for (const fontSize of [16, 20]) {
        document.documentElement.style.fontSize = `${fontSize}px`;
        for (const width of [320, 360, 640, 900]) {
          host.style.cssText = `width:${width}px;max-width:100%;padding:0`;
          for (const scenario of ["empty", "long", "multiline", "attachment", "menu", "running", "queue", "stopping", "full", "resting", "dictating"]) {
            const label = `${theme}/${fontSize}/${width}/${scenario}`;
            const activeRun = ["running", "queue", "stopping"].includes(scenario) ? { id: "layout-run", status: "running" } : undefined;
            let emitDictation: ((payload: unknown) => void) | undefined;
            const baseApi = base.api as { on?: (event: string, handler: (payload: unknown) => void) => () => void };
            const api = scenario === "dictating" ? { ...baseApi, isDesktop: true, platform: "darwin",
              startDictation: () => new Promise(() => {}), finishDictation: async () => {}, cancelDictation: async () => {},
              on: (event: string, handler: (payload: unknown) => void) => { if (event === "dictation") { emitDictation = handler; return () => {}; } return baseApi.on?.(event, handler) ?? (() => {}); },
            } : base.api;
            window.testWorkspace = { ...base, api, busy: false, sendBlockReason: undefined,
              session: undefined, sessionId: undefined, skillId: undefined, events: [],
              contextUsage: { used: scenario === "full" ? 95_000 : 3_000, limit: 100_000, fraction: scenario === "full" ? 0.95 : 0.03 },
              draft: scenario === "multiline" ? "First line\nSecond line" : scenario === "long" ? "A long draft ".repeat(30) : scenario === "queue" ? "One more thing" : "",
              attachments: scenario === "attachment" ? [{ path: "/fixture/example.txt", name: "example.txt", size: 12 }] : [],
              queue: scenario === "resting" ? [{ id: "q", content: "Then write the release notes for this version", attachments: [], createdAt: "2026-01-01T00:00:00Z" }] : [],
              activeRun, stoppingRunIds: scenario === "stopping" ? ["layout-run"] : [],
              git: { isRepo: true, branch: "feature/a-long-branch-name", branches: ["main"], dirty: true },
            };
            root.render(<Composer key={label} awayFromLatest={scenario === "resting"} />);
            await settle();
            if (scenario === "dictating") {
              host.querySelector<HTMLButtonElement>(".dictation-btn")!.click(); await settle();
              emitDictation?.({ phase: "listening", limitMs: 120_000 });
              emitDictation?.({ phase: "partial", text: "A spoken request that keeps going for a while" });
              await settle();
              const status = host.querySelector<HTMLElement>(".dictation-row");
              assert(status?.textContent?.includes("Listening"), `${label}: no recording state`);
              const statusRect = status!.getBoundingClientRect();
              assert(statusRect.right <= host.querySelector<HTMLElement>(".composer-glass")!.getBoundingClientRect().right + 1, `${label}: dictation status escaped the glass`);
            }
            const glass = host.querySelector<HTMLElement>(".composer-glass")!.getBoundingClientRect();
            const field = host.querySelector<HTMLTextAreaElement>("textarea")!;
            const controls = host.querySelector<HTMLElement>(".composer-controls")!.getBoundingClientRect();
            const actions = host.querySelector<HTMLElement>(".composer-prompt-actions")!.getBoundingClientRect();
            assert(glass.right <= host.getBoundingClientRect().right + 1, `${label}: glass escaped the host`);
            assert(actions.right <= glass.right + 1, `${label}: actions escaped the glass`);
            if (scenario === "dictating") {
              assert(controls.width === 0, `${label}: the controls stayed beside the voice`);
              assert(host.querySelector<HTMLElement>(".voice-trace")!.clientWidth > 60, `${label}: no room to show the voice`);
              const row = host.querySelector<HTMLElement>(".composer-row")!.getBoundingClientRect();
              const done = host.querySelector<HTMLElement>('[aria-label="Finish dictation"]')!.getBoundingClientRect();
              assert(Math.abs(row.right - done.right) < 1, `${label}: finishing is not where Send was`);
            } else if (scenario === "resting") {
              assert(controls.width === 0, `${label}: secondary controls stayed visible`);
              assert(field.getBoundingClientRect().height <= fontSize * 2.4, `${label}: resting field does not scale with text`);
              const queued = host.querySelector(".queued-prompt")!.getBoundingClientRect(), notes = host.querySelector(".composer-notes")!.getBoundingClientRect();
              assert(actions.top >= queued.bottom, `${label}: the buttons cover the queued message`);
              assert(notes.left >= glass.left && notes.right <= glass.right, `${label}: the line under the queue leaves the box`);
              const checkout = host.querySelector('[aria-label="Conversation workspace"]')!.getBoundingClientRect();
              assert(checkout.top >= glass.bottom, `${label}: checkout is covered by glass`);
              field.focus(); await settle();
              assert(host.querySelector(".composer--resting"), `${label}: focus expanded the resting dock`);
            } else {
              assert(controls.right <= actions.left + 1, `${label}: controls overlap actions`);
              assert(Math.abs(controls.top + controls.height / 2 - actions.top - actions.height / 2) < 2, `${label}: controls and actions are misaligned`);
            }
            const name = host.querySelector<HTMLElement>(".agent-model-trigger > span");
            assert(!name || name.scrollHeight <= name.clientHeight, `${label}: the agent's name is cut off below`);
            const buttons = Array.from(host.querySelectorAll<HTMLButtonElement>(".composer-row button"))
              .map((button) => button.getBoundingClientRect()).filter((rect) => rect.width > 0 && rect.height > 0);
            for (let i = 0; i < buttons.length; i++) {
              for (const other of buttons.slice(i + 1)) {
                const rect = buttons[i]!;
                assert(!(rect.left < other.right && rect.right > other.left && rect.top < other.bottom && rect.bottom > other.top), `${label}: action targets overlap`);
              }
            }
            assert(document.documentElement.scrollWidth <= innerWidth + 1, `${label}: document overflows horizontally`);
            assert(!host.querySelector(".turn-mode-chip.is-plan"), `${label}: Act mode is drawn as the active Plan chip`);
            const contextRow = getComputedStyle(host.querySelector(".composer-context")!);
            assert(contextRow.borderTopWidth === "0px" && contextRow.borderBottomWidth === "0px" && contextRow.backgroundColor === "rgba(0, 0, 0, 0)", `${label}: workspace row is drawn as a tray`);
            const ring = host.querySelector<HTMLElement>(".context-meter-ring");
            assert(["resting", "dictating"].includes(scenario) || (ring && ring.getBoundingClientRect().width > 0), `${label}: the context ring is missing while the agent reports usage`);
            if (!["running", "queue", "stopping", "resting", "dictating"].includes(scenario)) {
              assert(field.placeholder.startsWith("Describe the work") || field.placeholder === "What’s next?", `${label}: idle placeholder is "${field.placeholder}"`);
            }
            if (scenario === "running") {
              assert(host.querySelector('[aria-label="Stop"]') && !host.querySelector('[aria-label="Send message"]'), `${label}: an empty draft during a turn does not offer Stop`);
              assert(field.placeholder === "What should happen after this?", `${label}: running placeholder is "${field.placeholder}"`);
            }
            if (scenario === "queue") {
              assert(host.querySelector('[aria-label="Queue follow-up"]') && !host.querySelector('[aria-label="Stop"]'), `${label}: a draft during a turn does not keep Send`);
            }
            if (scenario === "menu") {
              host.querySelector<HTMLButtonElement>('[aria-label="Agent and model"]')!.click(); await settle();
              const picker = document.querySelector<HTMLElement>(".agent-model-picker")!;
              const rect = picker.getBoundingClientRect();
              assert(rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth + 1 && rect.bottom <= innerHeight + 1, `${label}: picker escaped viewport`);
              const rail = picker.querySelector<HTMLElement>(".agent-model-rail")!.getBoundingClientRect();
              const list = picker.querySelector<HTMLElement>(".agent-model-list")!.getBoundingClientRect();
              // This agent reports no models, so there is nothing to search or compare: the agents, and one line saying why.
              assert(rail.right <= list.left + 1 && list.right <= rect.right + 1, `${label}: the agents and the reason are not side by side`);
              assert(!picker.querySelector(".agent-model-reasoning") && picker.querySelector(".agent-model-empty")?.textContent && picker.querySelector(".agent-model-reasoning-note")?.textContent, `${label}: an agent with no models does not say why`);
              assert(!picker.querySelector(".agent-model-search")?.getClientRects().length && picker.contains(document.activeElement), `${label}: an empty picker offers a search or loses the keyboard`);
              const footer = picker.querySelector<HTMLElement>(".agent-model-picker-footer");
              assert(!footer || footer.getBoundingClientRect().top >= list.bottom - 1, `${label}: the footer does not run under the columns`);
              assert(!footer || (footer.querySelectorAll("button").length === 1 && footer.querySelector('[data-setting="Permissions"]')), `${label}: the footer holds more than Permissions`);
              const choices = document.querySelectorAll('.composer-context [data-setting="Permissions"], .agent-model-picker-footer [data-setting="Permissions"]').length;
              assert(choices <= 1, `${label}: Permissions is offered in two places`);
              const attach = host.querySelector<HTMLElement>('[aria-label="Attach files"]')!.getBoundingClientRect();
              const trigger = host.querySelector<HTMLElement>('[aria-label="Agent and model"]')!.getBoundingClientRect();
              assert(attach.right <= trigger.left && trigger.right <= actions.left + 1, `${label}: attach is not left of the model, or the model is not beside send`);
              picker.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await settle();
              assert(!document.querySelector(".agent-model-picker"), `${label}: picker did not close`);
              assert(document.activeElement?.getAttribute("aria-label") === "Agent and model", `${label}: picker lost trigger focus`);
            }
            if (scenario === "stopping") assert(host.querySelector<HTMLButtonElement>('[aria-label="Stopping"]')?.disabled, `${label}: stop is not pending`);
          }
        }
      }
    }
  } finally {
    root.unmount();
    window.testWorkspace = previous;
    window.capsule = savedApi;
    host.style.cssText = savedStyle;
    document.documentElement.style.cssText = savedRootStyle;
    document.documentElement.style.fontSize = savedFont;
    if (savedTheme === undefined) delete document.documentElement.dataset.theme;
    else document.documentElement.dataset.theme = savedTheme;
  }
}

/** The model picker inside the real composer: columns, reasoning, permissions, jump keys and the read-only viewer. */
export async function runModelPickerRegressions(host: HTMLElement, base: Record<string, unknown>) {
  const previous = window.testWorkspace;
  const savedApi = window.capsule;
  window.capsule = base.api as typeof window.capsule;
  const root = createRoot(host);
  const writes: unknown[][] = [];
  const options: string[] = [];
  const approvals: string[] = [];
  const models = { currentModelId: "model-one", availableModels: [{ modelId: "model-one", name: "Reasoning model" }, { modelId: "model-two", name: "Fast model" }] };
  let speed: string | undefined;
  const live = (key: string) => {
    const session = { id: "picker-thread", projectId: "app", harnessId: "codex", harnessState: "running", openclawSessionKey: key };
    return { session, sessionId: session.id, harnessStatuses: { [session.id]: { session, parsed: { models, reported: { configOptions: [
      { id: "model", category: "model", name: "Model", currentValue: "model-one", choices: [{ value: "model-one", name: "Reasoning model" }, { value: "model-two", name: "Fast model" }] },
      { id: "reasoning_effort", category: "thought_level", name: "Reasoning effort", currentValue: "high", choices: [{ value: "low", name: "low" }, { value: "high", name: "high" }] },
      ...(speed ? [{ id: "speed", category: "speed", name: "Speed", currentValue: speed, description: "Fast: 2x speed, increased usage.", choices: [{ value: "default", name: "Standard" }, { value: "priority", name: "Fast" }] }] : []),
    ] } } } } };
  };
  const render = (key: string, api: Record<string, unknown> = {}, started = true) => {
    const messages = started ? [{ id: "earlier", sessionId: "picker-thread", role: "user", content: "Earlier", createdAt: "2026-09-01T10:00:00Z" }] : [];
    window.testWorkspace = { ...base, ...live(key), agentId: "codex", messages, activeRun: undefined, busy: false,
      api: { ...(base.api as object), isDesktop: true, setHarnessConfig: async (...args: unknown[]) => { writes.push(args); }, ...api },
      agents: [{ id: "codex", name: "Codex" }],
      harnesses: PRESET_HARNESSES.map((item) => ({ ...item, runtimeRoute: "direct", readiness: item.id === "codex" ? "ready" : "missing_cli", detail: "Setup required", liveSessionIds: [], dedicatedProjectIds: [], acpxEnabled: false })),
      setHarnessOption: async (name: string, value: string) => { options.push(`${name}=${value}`); },
      setPermissionProfile: async (id: string) => { approvals.push(id); },
      refreshHarnessStatus: async () => {}, loadHarnessStatus: async () => {},
    };
    root.render(<Composer key={`${key}-${String(api.isDesktop)}-${started}`} />);
  };
  const trigger = () => host.querySelector<HTMLButtonElement>('[aria-label="Agent and model"]')!;
  const picker = () => document.querySelector<HTMLElement>(".agent-model-picker");
  const effort = (name: string) => Array.from(picker()?.querySelectorAll<HTMLButtonElement>('.agent-model-reasoning [role="radio"]') ?? []).find((row) => row.textContent === name)!;
  const key = (target: Element, init: KeyboardEventInit) => target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));
  try {
    host.style.cssText = "width:900px;padding:0";
    render("direct:codex:codex:picker"); await settle();
    assert(trigger().textContent === "Reasoning modelHigh", `Trigger reads "${trigger().textContent}", not the model then its effort`);
    trigger().click(); await settle();
    assert(picker()?.querySelector(".agent-model-reasoning header")?.textContent === "ReasoningReasoning model", "The Reasoning column does not name the current model");
    assert(effort("High")?.getAttribute("aria-checked") === "true" && effort("Low")?.getAttribute("aria-checked") === "false", "Effort rows do not check the current level");
    const rows = Array.from(picker()!.querySelectorAll(".agent-model-row"));
    const [railBox, listBox, reasoningBox] = [".agent-model-rail", ".agent-model-list", ".agent-model-reasoning"].map((name) => picker()!.querySelector<HTMLElement>(name)!.getBoundingClientRect());
    assert(railBox!.right <= listBox!.left + 1 && listBox!.right <= reasoningBox!.left + 1, "Rail, models and Reasoning are not three columns");
    assert(rows[0]?.querySelector(".agent-model-jump")?.textContent === `${isMac() ? "⌘" : "Ctrl+"}1` && rows[1]?.querySelector(".agent-model-jump")?.textContent === `${isMac() ? "⌘" : "Ctrl+"}2`, "Model rows lack their jump keys");
    effort("Low").click(); await settle();
    assert(JSON.stringify(writes[0]) === JSON.stringify(["picker-thread", "reasoning_effort", "low"]), "Effort row did not write the reported option");
    key(picker()!, isMac() ? { key: "2", metaKey: true } : { key: "2", ctrlKey: true }); await settle();
    assert(options.includes("model=model-two") && !picker(), "⌘2 did not pick the second model and close");
    await until(() => document.activeElement === trigger(), "Jump key lost the trigger focus");

    /* A model with a faster speed offers it under the effort, says what it costs, and shows it only while it is on. */
    speed = "default"; render("direct:codex:codex:picker"); await settle();
    assert(trigger().textContent === "Reasoning modelHigh", `The standard speed is named on the closed picker: "${trigger().textContent}"`);
    trigger().click(); await settle();
    const pace = picker()!.querySelector<HTMLElement>(".agent-model-speed")!;
    assert(pace.textContent?.includes("increased usage"), "Speed does not say what it costs");
    assert(pace.getBoundingClientRect().right <= picker()!.getBoundingClientRect().right + 1 && pace.scrollWidth <= pace.clientWidth + 1, "Speed does not fit the picker");
    assert(effort("Standard").getAttribute("aria-checked") === "true", "Speed does not check the current one");
    effort("Fast").click(); await settle();
    assert(JSON.stringify(writes.at(-1)) === JSON.stringify(["picker-thread", "speed", "priority"]), "Speed did not write the reported option");
    key(picker()!, { key: "Escape" }); await until(() => !picker(), "Escape did not close the picker");
    speed = "priority"; render("direct:codex:codex:picker"); await settle();
    assert(trigger().textContent === "Reasoning modelHigh · Fast", `The closed picker does not say the faster speed is on: "${trigger().textContent}"`);
    speed = undefined; render("direct:codex:codex:picker"); await settle();

    /* One Permissions control, in the row under the composer, once the conversation has started as before it. */
    const permissionControls = () => Array.from(document.querySelectorAll<HTMLButtonElement>('[data-setting="Permissions"]'));
    const permissions = permissionControls()[0]!;
    assert(permissionControls().length === 1 && permissions.closest(".composer-context"), "A started conversation offers Permissions twice, or away from the row under the composer");
    assert(permissions.getAttribute("aria-label") === "Permissions: Auto", "Permissions does not name the approval mode");
    permissions.click(); await settle();
    const pop = document.querySelector<HTMLElement>(".permissions-pop")!;
    const segments = Array.from(pop.querySelectorAll<HTMLButtonElement>('[aria-label="Approvals"] [role="radio"]'));
    assert(segments.map((item) => item.getAttribute("aria-label")).join("|") === "Ask|Auto|Full" && segments.every((item) => item.querySelector("svg") && item.textContent === item.getAttribute("aria-label")), "Approvals are not a toggle that names each mode");
    const shownLabel = () => pop.querySelector<HTMLElement>(".permissions-shown [data-shown]")?.dataset.preset;
    await until(() => document.activeElement === segments[1] && shownLabel() === "Auto", "Permissions popover does not focus and describe the current mode");
    assert(segments.every((item) => item.title === item.getAttribute("aria-label")), "Segments are not titled with their mode");
    for (const item of segments) {
      const inside = document.createRange(); inside.selectNodeContents(item);
      const words = inside.getBoundingClientRect(), box = item.getBoundingClientRect();
      assert(Math.abs(words.left + words.width / 2 - box.left - box.width / 2) < 1.5, `${item.getAttribute("aria-label")} is not centred in its segment`);
    }
    const filled = segments.filter((item) => getComputedStyle(item).backgroundColor !== "rgba(0, 0, 0, 0)");
    assert(filled.length === 1 && filled[0] === segments[1], "A segment other than the selected one is filled");
    const resting = JSON.stringify(pop.getBoundingClientRect());
    for (const item of segments) {
      item.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" })); await settle();
      assert(shownLabel() === item.getAttribute("aria-label"), "Hovering a segment does not preview its mode");
      assert(JSON.stringify(pop.getBoundingClientRect()) === resting, "Previewing a mode moved or resized the Permissions popover");
      item.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse" })); await settle();
    }
    assert(shownLabel() === "Auto", "Leaving the toggle did not return to the selected mode");
    key(segments[1]!, { key: "ArrowRight" }); await settle();
    await until(() => document.activeElement === segments[2] && shownLabel() === "Full", "Arrow keys do not move along the toggle and preview the mode");
    segments[2]!.click(); await settle();
    assert(approvals[0] === "approve-all" && !document.querySelector(".permissions-pop") && document.activeElement === permissions, "Picking a mode did not save it, close the popover and keep focus");
    permissions.click(); await settle();
    key(document.querySelector(".permissions-pop")!, { key: "Escape" }); await settle();
    assert(!document.querySelector(".permissions-pop") && document.activeElement === permissions, "Escape in Permissions lost focus");
    trigger().click(); await settle();
    assert(permissionControls().length === 1, "The model picker brings a second Permissions control");
    key(picker()!, { key: "Escape" }); await settle();
    assert(!picker() && document.activeElement === trigger(), "Escape did not close the picker back to its trigger");

    assert(!openComposerControl("effort"), "⇧⌘E refused to open effort"); await settle(); await settle();
    await until(() => document.activeElement === effort("High"), "⇧⌘E did not land on the current effort level");
    key(document.activeElement!, { key: "ArrowLeft" });
    assert(document.activeElement?.closest(".agent-model-row") === picker()!.querySelector(".agent-model-row"), "Left from Reasoning did not return to the current model");
    key(picker()!, { key: "Escape" }); await settle();

    /* The search box: each word counts on its own, Enter takes the first result, and it opens fresh the next time. */
    trigger().click(); await settle();
    const find = () => picker()!.querySelector<HTMLInputElement>('[aria-label="Search models"]')!;
    const type = (text: string) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(find(), text); find().dispatchEvent(new Event("input", { bubbles: true })); };
    type("two fast"); await settle();
    assert(picker()!.querySelectorAll("[data-model-choice]").length === 1, "Words in another order did not find the model");
    const pickedBefore = options.length;
    key(find(), { key: "Enter", isComposing: true }); await settle();
    assert(options.length === pickedBefore && picker(), "Enter that confirms a composed word picked a model");
    key(find(), { key: "Enter" }); await settle();
    assert(options.at(-1) === "model=model-two" && options.length === pickedBefore + 1 && !picker(), "Enter in the search box did not pick the first result");
    trigger().click(); await settle();
    picker()!.querySelector<HTMLButtonElement>('[aria-label="All agents"]')!.click(); await settle();
    key(picker()!, { key: "Escape" }); await settle();
    trigger().click(); await settle();
    assert(find() && picker()!.querySelectorAll("[data-model-choice]").length === 2, "The picker reopened on the agent list");
    key(picker()!, { key: "Escape" }); await settle();

    /* The same place before the first message. */
    render("direct:codex:codex:picker", {}, false); await settle();
    trigger().click(); await settle();
    assert(picker() && !picker()!.querySelector('[data-setting="Permissions"]') && host.querySelector('.composer-context [data-setting="Permissions"]'), "A new conversation offers Permissions twice, or not at all");
    key(picker()!, { key: "Escape" }); await settle();
    for (const control of Array.from(host.querySelectorAll<HTMLElement>(".composer-context button"))) {
      const box = control.getBoundingClientRect();
      if (!box.width) continue;
      for (const part of [0.25, 0.5, 0.8]) {
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height * part);
        assert(hit && control.contains(hit), `${control.getAttribute("aria-label") ?? control.textContent} is covered by ${hit?.className} where a person clicks`);
      }
    }
    assert(!openComposerControl("mode"), "⇧⌘M refused to open Permissions"); await settle();
    assert(document.querySelector(".permissions-pop") && host.querySelector('.composer-context [data-setting="Permissions"]')?.getAttribute("aria-expanded") === "true", "⇧⌘M did not open Permissions from the row under a new conversation");
    key(document.querySelector(".permissions-pop")!, { key: "Escape" }); await settle();

    render("agent:codex:acp:picker"); await settle();
    trigger().click(); await settle();
    assert(picker()?.querySelector(".agent-model-reasoning-note")?.textContent === "Effort isn’t adjustable on the Gateway route.", "Gateway route hides why there is no effort");
    assert(host.querySelector('.composer-context [data-setting="Permissions"]'), "Gateway route lost Permissions");
    key(picker()!, { key: "Escape" }); await settle();

    /* Nearly full, with the agent not started: the card opens over the notice, and both can compact the saved session. */
    host.style.cssText = "width:700px;padding:420px 0 0";
    const saved = (harnessId: string) => ({ id: "picker-thread", projectId: "app", harnessId, harnessState: "closed", directSession: { harnessId, sessionId: "native" } });
    const commands: string[] = [];
    const nearlyFull = async (session: ReturnType<typeof saved>, agentId: string, isDesktop = true) => {
      render("direct:codex:codex:picker", { isDesktop });
      window.testWorkspace = { ...window.testWorkspace, session, agentId, harnessStatuses: {}, contextUsage: { used: 95_000, limit: 100_000, fraction: 0.95 },
        runAgentCommand: async (name: string) => { commands.push(name); return true; } };
      root.render(<Composer key={`full-${session.harnessId}-${agentId}-${isDesktop}`} />); await settle();
      host.querySelector<HTMLButtonElement>(".context-meter-ring")!.click(); await settle();
      return { card: host.querySelector<HTMLElement>(".context-card")!, notice: Array.from(host.querySelectorAll<HTMLElement>(".composer-preflight")).find((item) => item.textContent?.includes("95% full")),
        compact: Array.from(host.querySelectorAll<HTMLButtonElement>(".context-card-actions button")).find((item) => item.textContent === "Compact conversation")! };
    };
    const full = await nearlyFull(saved("codex"), "codex");
    assert(full.notice, "A nearly full conversation said nothing");
    const [cardBox, noticeBox] = [full.card.getBoundingClientRect(), full.notice!.getBoundingClientRect()];
    assert(cardBox.bottom > noticeBox.top && cardBox.right > noticeBox.left, "The card and the notice no longer meet, so this checks nothing");
    for (const x of [0.1, 0.5, 0.9]) {
      const hit = document.elementFromPoint(cardBox.left + cardBox.width * x, Math.min(cardBox.bottom, noticeBox.bottom) - 6);
      assert(hit && full.card.contains(hit), `The context card is covered by ${hit?.className}`);
    }
    assert(!full.compact.disabled, "A saved Codex conversation cannot be compacted before Codex runs");
    full.compact.click();
    Array.from(full.notice!.querySelectorAll("button")).find((item) => item.textContent === "Compact")!.click(); await settle();
    assert(commands.join() === "compact,compact", `Compact sent ${commands.join() || "nothing"}`);
    assert(!(await nearlyFull(saved("claude"), "claude")).compact.disabled, "A saved Claude conversation cannot be compacted before Claude runs");
    assert((await nearlyFull(saved("grok"), "grok")).compact.disabled, "An agent whose commands are unknown offered to compact");
    assert((await nearlyFull(saved("claude"), "codex")).compact.disabled, "Compact was offered to an agent that has none of the conversation");
    assert((await nearlyFull(saved("codex"), "codex", false)).compact.disabled, "A read-only viewer was offered Compact");
    host.style.cssText = "width:900px;padding:0";

    let statusReads = 0;
    const mismatched = live("direct:codex:codex:picker");
    for (let pass = 0; pass < 6; pass++) {
      window.testWorkspace = { ...window.testWorkspace, ...mismatched,
        harnessStatuses: { "picker-thread": { ...mismatched.harnessStatuses["picker-thread"], session: { ...mismatched.session, openclawSessionKey: "direct:codex:codex:other" } } },
        loadHarnessStatus: async () => { statusReads++; } };
      root.render(<Composer key="status-mismatch" />); await settle();
    }
    assert(statusReads === 1, `A status under another session key was re-read ${statusReads} times instead of once`);

    // The open context card covers what is above the row of controls: the notice that says the same, and attached files.
    for (const width of [360, 900]) {
      host.style.width = `${width}px`;
      render("direct:codex:codex:picker");
      window.testWorkspace = { ...window.testWorkspace, contextUsage: { used: 95_000, limit: 100_000, fraction: 0.95 }, attachments: [{ path: "/fixture/example.txt", name: "example.txt", size: 12 }] };
      root.render(<div style={{ paddingTop: 400 }}><Composer key={`card-${width}`} /></div>); await settle();
      assert(host.querySelector(".composer-preflight") && host.querySelector(".composer-attachments"), `${width}: nothing is above the context ring`);
      const boxed = Array.from(host.querySelectorAll<HTMLElement>(".composer-glass :is(.composer-note, .composer-attachment:not(.composer-attachment--image), .queued-prompt)"))
        .find((line) => { const style = getComputedStyle(line); return style.backgroundColor !== "rgba(0, 0, 0, 0)" || style.borderTopWidth !== "0px"; });
      assert(!boxed, `${width}: the message box holds a box of its own: ${boxed?.className}`);
      host.querySelector<HTMLButtonElement>(".context-meter-ring")!.click(); await settle();
      const card = host.querySelector<HTMLElement>(".context-card")!, box = card.getBoundingClientRect();
      const under: string[] = [];
      for (let y = box.top + 4; y < box.bottom - 2; y += 6) for (let x = box.left + 4; x < box.right - 2; x += 20) {
        const top = document.elementFromPoint(x, y);
        if (top && !card.contains(top)) under.push(top.className);
      }
      assert(!under.length, `${width}: the context card is drawn under ${[...new Set(under)].join(", ")}`);
      assert(box.left >= 0 && box.right <= innerWidth, `${width}: the context card leaves the window`);
    }
    host.style.width = "900px";

    const before = writes.length;
    render("direct:codex:codex:picker", { isDesktop: false }); await settle();
    trigger().click(); await settle();
    effort("Low").click();
    assert(writes.length === before && effort("Low").getAttribute("aria-disabled") === "true", "A read-only viewer changed effort");
    assert(Array.from(picker()!.querySelectorAll<HTMLButtonElement>("[data-model-choice]")).every((row) => row.disabled), "A read-only viewer can pick a model");
    key(picker()!, { key: "Escape" }); await settle();
    host.querySelector<HTMLButtonElement>('.composer-context [data-setting="Permissions"]')!.click(); await settle();
    const viewerSegments = Array.from(document.querySelectorAll<HTMLButtonElement>('.permissions-pop [role="radio"]'));
    viewerSegments[0]!.click(); await settle();
    assert(viewerSegments.every((item) => item.getAttribute("aria-disabled") === "true") && approvals.length === 1, "A read-only viewer changed approvals");
  } finally {
    root.unmount();
    window.testWorkspace = previous;
    window.capsule = savedApi;
  }
}
