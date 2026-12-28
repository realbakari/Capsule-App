import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { RunTask } from "@capsule/shared";
import { planWindow, TurnPlan } from "./TurnPlan";

const plan = (total: number, done: number): RunTask[] => Array.from({ length: total }, (_, index) => ({
  id: String(index), content: `Step ${index + 1}`, status: index < done ? "completed" : index === done ? "inProgress" : "pending",
}));
const draw = (tasks: RunTask[], live: boolean) => renderToStaticMarkup(createElement(TurnPlan, { tasks, live }));

describe("a turn's plan", () => {
  it("lists every step and marks the one under way only while the turn works", () => {
    const working = draw(plan(3, 1), true);
    expect(working).toContain("1 of 3 done");
    for (const step of ["Step 1", "Step 2", "Step 3"]) expect(working).toContain(step);
    expect(working).toContain('aria-current="step"');
    expect(working).not.toContain("stopped before it finished");
    const ended = draw(plan(3, 1), false);
    expect(ended).toContain("stopped before it finished");
    expect(ended).not.toContain("is-live");
    expect(draw(plan(3, 3), true)).toContain("Step 3");
    const carriedOut = draw(plan(3, 3), false);
    expect(carriedOut).toContain("3 of 3 done");
    expect(carriedOut).not.toContain("Step 3");
    expect(draw([], true)).toBe("");
  });

  it("follows the work in a long plan and still says how long it is", () => {
    expect(planWindow(plan(8, 7))).toEqual({ from: 0, to: 8 });
    expect(planWindow(plan(20, 0))).toEqual({ from: 0, to: 8 });
    expect(planWindow(plan(20, 9))).toEqual({ from: 8, to: 16 });
    expect(planWindow(plan(20, 19))).toEqual({ from: 12, to: 20 });
    const long = draw(plan(20, 9), true);
    expect(long).toContain("Show all 20 steps");
    expect(long).toContain('start="9"');
    expect(long).toContain("Step 10");
    expect(long).not.toContain("Step 17");
  });
});
