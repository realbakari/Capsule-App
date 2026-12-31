import { createRoot } from "react-dom/client";
import { InlineActivity } from "../features/conversation/InlineActivity";
import { StartupScreen, useAppClosing } from "../features/shell/StartupScreen";
import type { Run } from "@capsule/shared";
import type { ToolObservation } from "../lib/turn-timeline";
import { assert, settle, until } from "./control-harness";

function StartupFixture({ error, retry }: { error?: string; retry: () => void }) {
  return <StartupScreen error={error} closing={useAppClosing(error)} retry={retry} />;
}

export async function runActivityRegressions(host: HTMLElement) {
  const root = createRoot(host);
  const previousApi = window.capsule;
  const previousWidth = host.style.width;
  let closingListener: ((payload: unknown) => void) | undefined;
  let disposed = false;
  window.capsule = { ...previousApi, on: (_name, listener) => {
    closingListener = listener;
    return (() => { disposed = true; }) as ReturnType<typeof previousApi.on>;
  } };
  try {
    let retries = 0;
    root.render(<StartupFixture error="Workspace read failed" retry={() => retries++} />);
    // A busy machine can take more than two frames to draw or to subscribe.
    (await until(() => host.querySelector<HTMLButtonElement>("button"), "Recoverable startup drew no Retry")).click();
    assert(retries === 1, "Recoverable startup lost Retry");
    (await until(() => closingListener, "Startup did not listen for Quit"))({ command: "app-shutting-down" });
    await until(() => host.textContent?.includes("Closing Capsule") && !host.querySelector("button"), "Quit displayed a retryable workspace failure");
    root.render(<div key="missed-event" data-missed-event><StartupFixture error="Error invoking remote method 'capsule:listProjects': Error: Capsule is shutting down." retry={() => retries++} /></div>);
    // This screen reads the same as the last one, so it is marked to know when it has replaced it.
    await until(() => host.querySelector("[data-missed-event]"), "Startup did not open again");
    assert(!host.querySelector("button") && host.querySelector('[role="status"]'), "Missed shutdown event produced Retry");

    let opened = "";
    const tool: ToolObservation = { id: "call", timestamp: "2026-01-01", title: "Run checks", command: true, kind: "execute", status: "running",
      details: { input: "echo 'checking'", output: "<script>example</script>\n" + "long-output ".repeat(120), locations: ["src/example.ts"], truncated: true } };
    const renderTool = (value: ToolObservation) => root.render(<InlineActivity tools={[value]} run={{ id: "run", status: "running" } as Run} onOpenFile={(path) => { opened = path; }} />);
    host.style.width = "320px";
    renderTool(tool);
    (await until(() => host.querySelector<HTMLButtonElement>(".activity-step-toggle"), "A step on its own was not drawn as itself")).click();
    assert(!host.querySelector("pre") && !host.querySelector(".inline-activity-toggle"), "A step on its own was counted, or mounted its output unopened");
    const output = await until(() => host.querySelector<HTMLElement>('[data-part="output"] pre'), "Tool output did not open");
    assert(host.querySelector('[data-part="command"] pre .tok-str')?.textContent === "'checking'", "Shell input lost syntax highlighting");
    assert(output.textContent?.includes("<script>example</script>") && !host.querySelector("script"), "Tool output was interpreted as markup");
    assert(host.scrollWidth <= host.clientWidth + 1, "Expanded activity overflowed the narrow transcript");
    const scrolls = () => Array.from(host.querySelectorAll<HTMLElement>(".activity-step-body, .activity-step-body *")).some((item) => /auto|scroll/.test(getComputedStyle(item).overflowY));
    assert(!scrolls(), "A step's output scrolls inside the conversation");
    host.querySelector<HTMLButtonElement>(".activity-file")!.click();
    assert(opened === "src/example.ts", "Reported file did not open through the workspace handler");
    renderTool({ ...tool, status: "completed", details: { ...tool.details, output: "Finished" } });
    await until(() => host.querySelector('[data-part="output"] pre')?.textContent === "Finished", "Finished output was not shown");
    assert(host.querySelector('[data-part="output"] pre') === output && output.textContent === "Finished", "Tool completion remounted or collapsed the open output");
    // A long output shows one end of itself: the end of one that failed. The rest opens in place, with what was not kept said between.
    const lines = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => `line ${from + index}`).join("\n");
    const seen = () => { const box = host.querySelector(".activity-part-text[data-cut]")!.getBoundingClientRect(); return Array.from(host.querySelectorAll('[data-part="output"] pre')).map((pre) => { const { top, bottom } = pre.getBoundingClientRect(); return bottom > box.top && top < box.bottom; }); };
    const long = { ...tool.details, output: lines(1, 12), outputTail: lines(400, 439), omittedLines: 387, truncated: true };
    renderTool({ ...tool, status: "completed", details: long });
    const more = await until(() => host.querySelector<HTMLButtonElement>(".activity-part-more"), "A long output could not be opened");
    assert(more.textContent === "Show all 52 lines" && seen()[0] && more.getAttribute("aria-expanded") === "false", `A long output did not start at its start: ${more.textContent}`);
    renderTool({ ...tool, status: "failed", details: { ...long, exitCode: 1 } });
    await until(() => host.querySelector('[data-cut="start"]'), "A failed step hid its reason");
    assert(!seen()[0] && seen()[1], "A failed step did not show the end of its output");
    host.querySelector<HTMLButtonElement>(".activity-part-more")!.click();
    await until(() => !host.querySelector("[data-cut]"), "Show all left the output cut");
    assert(host.querySelector(".activity-tool-gap")?.textContent === "387 lines not kept" && !scrolls(), "The gap in the output was not named");
    renderTool({ ...tool, status: "completed", details: { input: "true" } });
    await until(() => host.querySelector(".activity-part-empty")?.textContent === "No output", "A command that printed nothing did not say so");
    host.querySelector<HTMLButtonElement>(".activity-step-toggle")!.click();
    await until(() => !host.querySelector("pre"), "Collapsing a tool retained its output DOM");
    const both = (current?: string) => root.render(<InlineActivity tools={[{ ...tool, id: "first", status: "completed" }, { ...tool, id: "second", status: "completed" }, tool]} current={current} run={{ id: "run", status: "running" } as Run} />);
    both("call");
    const fold = await until(() => host.querySelector<HTMLButtonElement>(".inline-activity-toggle"), "Several steps were not gathered");
    assert(fold.textContent?.includes("2 commands"), "The step the live line tells was counted here too");
    fold.click(); await until(() => host.querySelectorAll(".inline-activity-tools li").length === 2, "Opening the group did not list its steps");
    host.querySelector<HTMLButtonElement>(".inline-activity-toggle")!.click();
    await until(() => !host.querySelector(".inline-activity-tools"), "Folding the group kept its tools");
    // A step with a thought before it is one line that says the step, and lists both when it is opened.
    const thought = { at: 0, note: { kind: "reasoning" as const, id: "t", timestamp: "2026-01-01", text: "Check it first." } };
    root.render(null); await settle();
    root.render(<InlineActivity key="thought" tools={[{ ...tool, status: "completed" }]} thoughts={[thought]} run={{ id: "run", status: "running" } as Run} />);
    const line = await until(() => host.querySelector<HTMLButtonElement>(".inline-activity-toggle"), "A thought and its step were not one line");
    assert(line.textContent === "echo 'checking'" || line.textContent === "Run checks", `One step was counted and not named: ${line.textContent}`);
    assert(!host.querySelector(".work-note"), "A thought was shown before anyone opened the work");
    line.click(); await until(() => host.querySelectorAll(".inline-activity-tools > li").length === 2 && host.querySelector("li:first-child .work-note"), "The thought was not listed before its step");
    // What the person opened stays open while more arrives.
    root.render(<InlineActivity key="thought" tools={[{ ...tool, status: "completed" }, { ...tool, id: "next", status: "completed" }]} thoughts={[thought]} run={{ id: "run", status: "running" } as Run} />);
    await until(() => host.querySelectorAll(".inline-activity-tools > li").length === 3, "A new step closed what was open");
    root.render(null); await settle();
    root.render(<InlineActivity key="members" tools={[{ ...tool, id: "members", title: "channel_members", command: false, kind: "channel", status: "completed", details: { output: 'You are @codex in #launch.\n\n[{"name":"mira","agent":"claude","state":"idle"}]' } }]} run={{ id: "run", status: "running" } as Run} />);
    (await until(() => host.querySelector<HTMLButtonElement>(".activity-step-toggle"), "A channel step was not drawn")).click();
const person = await until(() => host.querySelector(".channel-answer-row"), "A channel's answer was shown as JSON");
    assert(person.textContent === "miraIdle" && person.querySelector(".agent-mark") && !host.querySelector('[data-part="output"]'), `An agent in the channel is not drawn as one: ${person.textContent}`);
    renderTool({ ...tool, id: "stopped", status: "denied", details: { input: "rm -rf /var/data", output: "Permission denied", blocked: "It deletes files outside this project." } });
    const reason = await until(() => host.querySelector('[data-part="reason"]'), "A blocked command hid its reason");
    assert(host.querySelector(".inline-activity-state")?.textContent === "Blocked" && !host.querySelector('[data-part="output"]'), "A blocked command was not told as blocked, once");
    assert(host.querySelector('[data-part="command"] pre')?.textContent === "$ rm -rf /var/data" && host.querySelector('[aria-label="Copy command"]') && reason.querySelector('[aria-label="Copy reason"]'), "A blocked command or its reason cannot be read and copied");
    renderTool({ ...tool, title: "Run checks again", details: undefined });
    await until(() => host.querySelector(".activity-step-static")?.textContent?.includes("Run checks again") && !host.querySelector(".activity-step button"), "Empty tool details still offered an expansion");
    renderTool(tool);
    (await until(() => host.querySelector<HTMLButtonElement>(".activity-step button"), "A later tool result offered no expansion")).click();
    await until(() => host.querySelector('[data-part="output"] pre'), "A later tool result could not be expanded");
  } finally {
    root.unmount();
    window.capsule = previousApi;
    host.style.width = previousWidth;
  }
  assert(disposed, "Shutdown subscription survived unmount");
}

export async function renderActivityPreview(previewRoot: ReturnType<typeof createRoot>, host: HTMLElement, closing: boolean) {
  previewRoot.render(null);
  await settle();
  previewRoot.render(closing ? <StartupScreen closing retry={() => {}} /> : <div className="thread" style={{ padding: "2rem", maxWidth: "44rem", margin: "auto" }}>
    <p>Checking the changed files and running the project tests.</p>
    <InlineActivity run={{ id: "preview", status: "completed" } as Run} tools={[
      { id: "read", title: "Read project configuration", timestamp: "2026-01-01", status: "completed", kind: "read", command: false, details: { locations: ["package.json"] } },
      { id: "test", title: "Run project checks", timestamp: "2026-01-01", status: "completed", kind: "execute", command: true, details: { input: "pnpm test", output: "✓ Configuration\n✓ Message rendering\n\n12 tests passed" } },
    ]} />
    <p>The project checks passed. The changed files are ready for review.</p>
  </div>);
  await settle();
  if (!closing) {
    host.querySelector<HTMLButtonElement>(".inline-activity-toggle")?.click(); await settle();
    host.querySelectorAll<HTMLButtonElement>(".activity-step-toggle")[1]?.click(); await settle();
  }
}
