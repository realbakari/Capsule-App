import { describe, expect, it, vi } from "vitest";
import { ReplyProgressStore } from "./reply-progress";

const text = (value: string, sessionId = "s", runId = "r") => ({ sessionId, runId, text: value });

describe("a reply in progress", () => {
  it("keeps the text until the finished message replaces it, and starts again with the next one", () => {
    const store = new ReplyProgressStore();
    const heard = vi.fn();
    store.subscribe(heard);
    store.receive(text("Half a"));
    store.finished({ id: "steer", sessionId: "s", role: "user" });
    expect(store.get("s")).toEqual(text("Half a"));
    store.finished({ id: "m1", sessionId: "s", role: "assistant" });
    expect(store.get("s")).toEqual({ ...text("Half a"), finishedBy: "m1" });
    store.receive(text("The next"));
    expect(store.get("s")).toEqual(text("The next"));
    expect(heard).toHaveBeenCalledTimes(3);
    expect(store.heardAt("s")).toBeGreaterThan(0);
  });

  it("drops it when the turn ends, for that turn only", () => {
    const store = new ReplyProgressStore();
    store.receive(text("One", "a", "ra"));
    store.receive(text("Two", "b", "rb"));
    store.ended("ra");
    expect(store.get("a")).toBeUndefined();
    expect(store.get("b")?.text).toBe("Two");
  });

  it("keeps a bounded number of conversations", () => {
    const store = new ReplyProgressStore();
    for (let index = 0; index < 40; index += 1) store.receive(text("x", `s${index}`));
    expect(store.get("s0")).toBeUndefined();
    expect(store.get("s39")).toBeDefined();
  });
});
