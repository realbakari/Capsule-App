import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Run } from "@capsule/shared";
import { changeAsDiff, InlineActivity } from "./InlineActivity";
import { setDisplayPrefs } from "../../lib/display-prefs";
import type { ToolObservation } from "../../lib/turn-timeline";

const run = { id: "run", status: "completed" } as Run;
const tool = (kind: ToolObservation["kind"], title: string): ToolObservation => ({
  id: title, timestamp: "2026-09-15T00:00:00Z", title, command: kind === "execute", kind, status: "completed",
});

describe("inline activity icons", () => {
  it("shows one icon per row, for the kind of work there was most of, instead of one wrench", () => {
    const draw = (...tools: ToolObservation[]) => renderToStaticMarkup(createElement(InlineActivity, { tools, run }));
    const icons = (html: string) => html.match(/data-kind="[^"]+"/g);
    const reading = draw(tool("read", "Read README.md"), tool("execute", "git status"));
    expect(icons(reading)).toEqual(['data-kind="read"']);
    expect(reading).toContain("Read 1 file, ran 1 command");
    expect(icons(draw(tool("read", "Read README.md"), tool("execute", "git status"), tool("execute", "git diff")))).toEqual(['data-kind="execute"']);
  });

  it("folds a run of calls into one row that names failures", () => {
    const html = renderToStaticMarkup(createElement(InlineActivity, {
      tools: [tool("read", "Read a"), tool("read", "Read b"), tool("execute", "pnpm test"), { ...tool("execute", "pnpm lint"), status: "failed" }],
      run,
    }));
    expect(html.match(/inline-activity-toggle/g)).toHaveLength(1);
    expect(html).toContain("Read 2 files, ran 2 commands (1 failed)");
    expect(html).not.toContain("pnpm test");
    expect(html).toContain('data-state="Completed"');
    expect(html).not.toContain('class="inline-activity-state"');
  });

  it("calls the whole row failed only when every call in it failed", () => {
    const html = renderToStaticMarkup(createElement(InlineActivity, {
      tools: [{ ...tool("execute", "pnpm test"), status: "failed" }, { ...tool("execute", "pnpm lint"), status: "failed" }],
      run,
    }));
    expect(html).toContain('data-state="Failed"');
  });

  it("leaves the step under way to the live line, and says a group is running when nothing else tells it", () => {
    const tools: ToolObservation[] = [tool("read", "Read files"), tool("search", "Search files"), { ...tool("edit", "Patch files"), status: "failed" },
        { ...tool("move", "Move module"), status: "running" }];
    const draw = (current?: string) => renderToStaticMarkup(createElement(InlineActivity, { tools, current, run: { ...run, status: "running" } }));
    const told = draw("Move module");
    expect(told).toContain('data-state="Completed"');
    expect(told).not.toContain('data-kind="move"');
    const html = draw();
    expect(html).toContain('data-state="Running"');
    expect(html.match(/data-kind=/g)).toHaveLength(1);
    expect(html).toContain("1 failed");
    expect(html).toContain("moved 1 file");
    expect(told).not.toContain("moved 1 file");
  });

  it("does not display a live tool after cancellation", () => {
    const html = renderToStaticMarkup(createElement(InlineActivity, {
      tools: [{ ...tool("switch_mode", "Change mode"), status: "running" }],
      run: { ...run, status: "cancelled" },
    }));
    expect(html).toContain('data-state="Stopped"');
    expect(html).toContain('data-kind="switch_mode"');
    expect(html).toContain("Change mode");
  });

  it("counts the lines a group changed, leaving out an edit that failed", () => {
    const change = (added: number, removed: number) => ({ changes: [{ path: "/work/a.ts", added, removed }] });
    const html = renderToStaticMarkup(createElement(InlineActivity, { run, tools: [
      { ...tool("edit", "Edit"), id: "1", details: change(20, 1) }, { ...tool("edit", "Edit"), id: "2", details: change(5, 0) }, { ...tool("edit", "Edit"), id: "3", status: "failed", details: change(9, 9) }] }));
    expect(html).toContain("25 added, 1 removed");
    expect(changeAsDiff({ path: "/work/src/a.ts", added: 1, removed: 0, patch: ["@@ -0,0 +1,1 @@\n+", "one"] }, "/work/")).toMatchObject({ path: "src/a.ts", hunks: [{ lines: [{ text: "one" }] }] });
  });

  it("names a non-zero exit on a command row, and stays quiet about a zero", () => {
    setDisplayPrefs({ toolCallDisplay: "expanded" });
    try {
      const html = renderToStaticMarkup(createElement(InlineActivity, {
        tools: [{ ...tool("execute", "pnpm build"), status: "failed", details: { exitCode: 2 } }, { ...tool("execute", "pnpm lint"), details: { exitCode: 0 } }],
        run,
      }));
      expect(html.match(/activity-step-exit/g)).toHaveLength(1);
      expect(html).toContain("exit 2");
    } finally { setDisplayPrefs({ toolCallDisplay: "compact" }); }
  });
});
