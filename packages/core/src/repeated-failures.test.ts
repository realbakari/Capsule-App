import { describe, expect, it } from "vitest";
import { RepeatedFailures } from "./repeated-failures.js";

describe("RepeatedFailures", () => {
  const fail = (watch: RepeatedFailures, ids: string[], call = "pnpm test") => ids.map((id) => { watch.began("run", id, call); return watch.ended("run", id, true); });

  it("speaks up once, at the fifth failure of the same call", () => {
    expect(fail(new RepeatedFailures(), ["1", "2", "3", "4", "5", "6"])).toEqual([false, false, false, false, true, false]);
  });

  it("counts a step told twice once, and starts over after a success, another call or a new run", () => {
    const watch = new RepeatedFailures();
    expect(fail(watch, ["1", "1", "2", "3", "4"])).not.toContain(true);
    watch.began("run", "5", "pnpm test");
    watch.ended("run", "5", false);
    expect(fail(watch, ["6", "7", "8", "9"])).not.toContain(true);
    fail(watch, ["10"], "ls missing");
    expect(fail(watch, ["11", "12", "13", "14"])).not.toContain(true);
    watch.finishRun("run");
    expect(fail(watch, ["15"])).toEqual([false]);
  });

  it("does not take steps for the same one when the agent never said what they were", () => {
    const watch = new RepeatedFailures();
    expect(["1", "2", "3", "4", "5"].map((id) => watch.ended("run", id, true))).not.toContain(true);
  });
});
