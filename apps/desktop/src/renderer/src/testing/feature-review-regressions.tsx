import { createRoot } from "react-dom/client";
import { useEffect } from "react";
import { DEFAULT_CAPSULE_SETTINGS, type ApprovalRequest, type AutomationCreateInput, type AutomationUpdateInput, type AutomationView, type Project, type Session } from "@capsule/shared";
import { ApprovalCards } from "../features/conversation/ApprovalCards";
import { AutomationsSettings } from "../features/automations/AutomationsSettings";
import { ImportSessionsProvider, useImportSessions } from "../features/import/ImportSessions";
import { ShelfNote } from "../features/triage/ShelfNote";
import { ToastProvider } from "../lib/toasts";

function assert(value: unknown, message: string): asserts value { if (!value) throw new Error(message); }
async function until(check: () => unknown, detail: string) {
  const deadline = performance.now() + 3000;
  while (!check()) {
    if (performance.now() > deadline) throw new Error(`Feature review regression timed out: ${detail}\n${document.body.textContent?.slice(0, 2000)}`);
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
/* A card ignores input for a moment after it appears, so a double click cannot answer the next one. */
const answerable = () => new Promise<void>((resolve) => setTimeout(resolve, 700));
const button = (scope: ParentNode, label: string) => Array.from(scope.querySelectorAll<HTMLButtonElement>("button")).find((node) => node.textContent?.trim() === label);
const options = (scope: ParentNode) => scope.querySelector<HTMLButtonElement>('[aria-label="More options"]');
const choice = (label: string) => Array.from(document.querySelectorAll<HTMLButtonElement>('.action-menu [role="menuitem"]')).find((node) => node.textContent?.startsWith(label));
function setValue(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement, value: string) {
  const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
  element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
}

const at = "2026-11-01T00:00:00Z";
const projects = [{ id: "p", name: "Shop", workingDirectory: "/tmp/shop" }, { id: "q", name: "Docs", workingDirectory: "/tmp/docs" }] as Project[];
const sessions = [
  { id: "s1", title: "Fix checkout", projectId: "p", state: "active", createdAt: at, updatedAt: at },
  { id: "s2", title: "Update guide", projectId: "q", state: "active", createdAt: at, updatedAt: at },
] as Session[];
const approval = (id: string, sessionId: string): ApprovalRequest => ({
  id, sessionId, runId: `r-${id}`, agentName: "claude", action: "run a command", target: `npm test ${id}`, reason: "", status: "pending", createdAt: at,
} as ApprovalRequest);

/** The approval card, the shelf note, New automation and the import error: what a person sees and can do in each. */
export async function runFeatureReviewRegressions(host: HTMLElement) {
  const previous = window.testWorkspace;
  const container = host.appendChild(document.createElement("div"));
  const root = createRoot(container);
  const calls: string[] = [];
  let confirming: { onConfirm: () => void } | undefined;
  const base = {
    api: {
      isDesktop: true,
      on: () => () => undefined,
      resolveApproval: async (id: string, decision: string) => { calls.push(`${decision}:${id}`); },
      triageSession: async (id: string, action: { kind: string }) => { calls.push(`${action.kind}:${id}`); return sessions[0]; },
      automationsCreate: async (input: AutomationCreateInput) => { calls.push(`create:${JSON.stringify(input)}`); return "/settings.json"; },
      automationsUpdate: async (input: AutomationUpdateInput) => { calls.push(`update:${JSON.stringify(input)}`); },
      automationsRemove: async (input: { key: string }) => { calls.push(`remove:${input.key}`); },
      configOpenFile: async () => undefined,
      listImportableSessions: async () => { calls.push("list"); if (calls.filter((call) => call === "list").length === 1) throw new Error("Permission denied reading ~/.codex"); return { sessions: [], sources: [] }; },
    },
    approvals: [approval("a1", "s1"), approval("a2", "s2"), approval("a3", "s1")],
    sessions, projects, harnesses: [], projectRuns: [], settings: DEFAULT_CAPSULE_SETTINGS,
    sessionId: undefined, view: "chat",
    project: projects[0], projectId: "p", git: { isRepo: true },
    config: { automations: [], safeMode: false }, configDiagnostics: undefined,
    setProjectId: (project: string, session?: string) => { calls.push(`open:${project}:${session}`); },
    setView: (view: string) => { calls.push(`view:${view}`); },
    setConfirm: (ask?: { title: string; onConfirm: () => void }) => { confirming = ask; if (ask) calls.push(`ask:${ask.title}`); },
    setNotice: (text?: string) => { if (text) calls.push(`notice:${text}`); },
    refresh: async () => undefined,
  };
  try {
    window.testWorkspace = base as never;
    root.render(<ApprovalCards requests={[approval("a2", "s2")]} session={sessions[1]} readOnly={false} />);
    await frame();
    await answerable();
    options(container)!.click();
    await frame();
    choice("Deny and reply")!.click();
    await until(() => calls.includes("denied:a2"), "Deny and reply did not decline the request");

    window.testWorkspace = { ...base, api: { ...base.api, isDesktop: false, remoteMode: "read" } } as never;
    root.render(<ApprovalCards key="viewer" requests={[approval("a1", "s1")]} session={sessions[0]} readOnly />);
    await frame();
    assert(!button(container, "Approve once") && container.textContent?.includes("This device can only read"), "A read-only device is offered Approve");

    // A direct agent may supply the operation only in its preview. Keep
    // controls out of the preview and never turn a disabled once into a grant.
    const command: ApprovalRequest = { ...approval("a4", "s1"), target: "Target not reported by the agent",
      action: "Allow this command?", details: { kind: "execute", preview: "pnpm test\u202e" + "x".repeat(400), locations: [], truncated: true, canApproveOnce: false } };
    const direct = { ...sessions[0]!, openclawSessionKey: "direct:fixture" };
    const styles = document.querySelector<HTMLStyleElement>("#composer-test-styles")!;
    const priorMedia = styles.media;
    styles.media = "all";
    container.style.width = "320px";
    window.testWorkspace = { ...base, sessions: [direct], approvals: [command] } as never;
    root.render(<ApprovalCards key="direct" requests={[command]} session={direct} readOnly={false} />);
    await frame();
    await answerable();
    const target = container.querySelector<HTMLElement>(".conversation-approval-target")!;
    assert(target.textContent?.includes("pnpm testU+202E") && !container.textContent?.includes("Target not reported"), "Hidden command or bidi override");
    assert(target.scrollWidth <= target.clientWidth + 1 && target.clientWidth > 0, "Long command overflows a narrow panel");
    assert(button(container, "Approve once")!.disabled && !button(container, "Deny")!.disabled && container.textContent?.includes("Preview shortened"), "Missing preview warning or incorrect restrictions");
    options(container)!.click();
    await frame();
    assert(choice("Deny and reply") && !choice("Allow for this conversation"), "Direct agent offered a session grant");
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await frame();
    container.style.width = "";
    styles.media = priorMedia;

    // All choices share one in-flight lock, including scoped permissions.
    let rejectRequest!: (failure: Error) => void;
    let attempts = 0;
    window.testWorkspace = { ...base, approvals: [approval("a5", "s1")], api: { ...base.api, resolveApproval: () => {
      attempts++;
      return new Promise<void>((_, reject) => { rejectRequest = reject; });
    } } } as never;
    root.render(<ApprovalCards key="retry" requests={[approval("a5", "s1")]} session={sessions[0]} readOnly={false} />);
    await frame();
    await answerable();
    const more = options(container)!;
    more.click();
    await frame();
    choice("Allow for this conversation")!.click();
    button(container, "Deny")!.click();
    await frame();
    assert(attempts === 1 && button(container, "Approve once")?.matches(":disabled"), "Approval sent twice");
    rejectRequest(new Error("Try that answer again"));
    await until(() => container.querySelector('[role="alert"]')?.textContent?.includes("Try that answer again"), "No recovery message");
    assert(!button(container, "Deny")!.matches(":disabled"), "Failed decision stayed locked");
    more.focus(); more.click();
    await frame();
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await frame();
    assert(!choice("Deny and reply") && document.activeElement === more, "Escape did not return to More options");

    calls.length = 0;
    window.testWorkspace = base as never;
    root.render(<ToastProvider><ShelfNote session={{ ...sessions[0]!, settledAt: at }} /></ToastProvider>);
    await frame();
    assert(container.textContent?.includes("Settled"), "A settled thread does not say so under its last turn");
    button(container, "Return to active")!.click();
    await until(() => calls.includes("unsettle:s1"), "Return to active did not unsettle");
    root.render(<ToastProvider><ShelfNote session={{ ...sessions[0]!, snoozedUntil: "2099-01-01T09:00:00Z" }} /></ToastProvider>);
    await frame();
    assert(container.textContent?.includes("Snoozed until") && button(container, "Wake now"), "A snoozed thread does not say until when, or how to wake it");
    root.render(<ToastProvider><ShelfNote session={sessions[0]!} /></ToastProvider>);
    await frame();
    assert(!container.querySelector(".shelf-note"), "An active thread shows a shelf note");

    calls.length = 0;
    root.render(<AutomationsSettings />);
    await frame();
    assert(container.textContent?.includes("No automations yet."), "Automations has no empty state");
    button(container, "New automation")!.click();
    await frame();
    const form = container.querySelector<HTMLFormElement>(".automation-form")!;
    assert(form && document.activeElement === form.querySelector("input"), "New automation does not open a form with the name focused");
    button(form, "Create")!.click();
    await frame();
    assert(form.textContent?.includes("Give it a name.") && !calls.some((call) => call.startsWith("create")), "An empty form was written");
    setValue(form.querySelector<HTMLInputElement>("input[type=text]")!, "Nightly tests");
    setValue(form.querySelector("textarea")!, "/flaky-tests");
    setValue(form.querySelector<HTMLSelectElement>("select")!, "weekly");
    await frame();
    setValue(form.querySelectorAll<HTMLSelectElement>("select")[1]!, "FR");
    setValue(form.querySelector<HTMLInputElement>("input[type=time]")!, "17:30");
    form.querySelector<HTMLInputElement>("input[type=checkbox]")!.click();
    await frame();
    assert(form.textContent?.includes("Every Friday at 17:30") && form.textContent?.includes("First run"), `The form does not read the schedule back: ${form.querySelector(".automation-form-preview")?.textContent}`);
    button(form, "Create")!.click();
    await until(() => !container.querySelector(".automation-form"), "Create did not close the form");
    const created = JSON.parse(calls.find((call) => call.startsWith("create:"))!.slice(7)) as AutomationCreateInput;
    assert(created.scope === "local" && created.projectId === "p" && created.draft.schedule === "RRULE:FREQ=WEEKLY;BYDAY=FR;BYHOUR=17;BYMINUTE=30" && created.draft.workspace === "worktree" && created.draft.prompt === "/flaky-tests",
      `New automation wrote ${JSON.stringify(created)}`);

    calls.length = 0;
    const saved = (over: Partial<AutomationView>): AutomationView => ({ key: "user:triage", id: "triage", name: "Triage", schedule: "RRULE:FREQ=DAILY;BYHOUR=9;BYMINUTE=0", scheduleText: "Every day at 9:00",
      command: "triage", enabled: true, running: false, source: { scope: "user", path: "/settings.json" } as AutomationView["source"], ...over });
    window.testWorkspace = { ...base, config: { safeMode: false, automations: [saved({}), saved({ key: "p:monthly", id: "monthly", name: "Monthly", projectId: "p", schedule: "RRULE:FREQ=MONTHLY;BYMONTHDAY=1", scheduleText: "On the 1st", source: { scope: "project", path: "/p/settings.json" } as AutomationView["source"] })] } } as never;
    root.render(<AutomationsSettings key="saved" />);
    await frame();
    container.querySelector<HTMLButtonElement>("[aria-label='Edit Triage']")!.click();
    await frame();
    let edited = container.querySelector<HTMLFormElement>(".automation-form")!;
    assert(edited.querySelector("textarea")!.value === "/triage" && edited.querySelector<HTMLInputElement>("input[type=time]")!.value === "09:00" && button(edited, "Save")!.disabled, "Edit does not open with what is saved");
    setValue(edited.querySelector<HTMLInputElement>("input[type=time]")!, "10:00");
    await frame();
    edited.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
    await frame();
    assert(calls.includes("ask:Discard your changes?") && container.querySelector(".automation-form"), "Escape dropped a changed automation without asking");
    button(edited, "Save")!.click();
    await until(() => !container.querySelector(".automation-form"), "Save did not close the form");
    const updated = JSON.parse(calls.find((call) => call.startsWith("update:"))!.slice(7)) as AutomationUpdateInput;
    assert(updated.key === "user:triage" && updated.draft.schedule === "RRULE:FREQ=DAILY;BYHOUR=10;BYMINUTE=0" && updated.draft.prompt === "/triage", `Edit wrote ${JSON.stringify(updated)}`);
    container.querySelector<HTMLButtonElement>("[aria-label='Edit Monthly']")!.click();
    await frame();
    edited = container.querySelector<HTMLFormElement>(".automation-form")!;
    assert(edited.querySelector("select")!.value === "written" && edited.textContent?.includes("On the 1st") && !button(edited, "Remove"), "A shared automation with its own schedule is not kept as written, or can be removed");
    button(edited, "Cancel")!.click();
    await frame();
    container.querySelector<HTMLButtonElement>("[aria-label='Edit Triage']")!.click();
    await frame();
    button(container.querySelector(".automation-form")!, "Remove")!.click();
    assert(!calls.some((call) => call.startsWith("remove:")), "Remove did not ask first");
    confirming!.onConfirm();
    await until(() => calls.includes("remove:user:triage"), "Remove did not take the automation out");

    // One that waits for trust says so in place of the empty state, and can be trusted from here.
    const folder = "/p";
    window.testWorkspace = { ...base, api: { ...(base as { api: object }).api, configTrust: async (id: string) => { calls.push(`trust:${id}`); } },
      config: { safeMode: false, automations: [], project: { projectId: "p", root: folder, trusted: false } },
      configDiagnostics: { trust: { root: folder, pending: [{ kind: "automation", detail: "Morning check", path: "/p/s.json" }, { kind: "hook", detail: "lint", path: "/p/s.json" }] } } } as never;
    root.render(<AutomationsSettings key="untrusted" />);
    await frame();
    assert(!container.textContent?.includes("No automations yet.") && container.textContent?.includes("1 automation waits until you trust"), "A waiting automation reads as none");
    button(container, "Trust this project")!.click();
    assert(!calls.some((call) => call.startsWith("trust:")), "Trust did not ask first");
    assert(/automation “Morning check”; hook “lint”/u.test(String((confirming as { detail?: string } | undefined)?.detail)), "Trust does not name everything it lets run");
    confirming!.onConfirm();
    await until(() => calls.includes("trust:p"), "Trust did nothing");
    window.testWorkspace = base as never;

    calls.length = 0;
    function OpenOnMount() { const { openImport } = useImportSessions(); useEffect(() => openImport("p"), [openImport]); return null; }
    root.render(<ImportSessionsProvider><OpenOnMount /></ImportSessionsProvider>);
    await until(() => document.querySelector(".import-dialog")?.textContent?.includes("Could not read agent history: Permission denied"), "An import listing error reads as an empty history");
    button(document.querySelector(".import-dialog")!, "Retry")!.click();
    await until(() => document.querySelector(".import-dialog")?.textContent?.includes("No Claude Code or Codex sessions ran in this folder."), "Retry does not read the history again");
    console.log("Feature review regressions passed");
  } finally {
    root.unmount();
    container.remove();
    window.testWorkspace = previous;
  }
}
