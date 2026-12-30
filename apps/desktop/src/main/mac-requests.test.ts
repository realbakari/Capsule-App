import { expect, it, vi } from "vitest";
import type { AttentionSummary } from "@capsule/shared";
import { answerMac, loadMacAddon, type MacHost } from "./mac-requests";

const waiting: AttentionSummary = {
  items: [
    { sessionId: "a", title: "Weekly totals", state: "needs-input", at: "" }, { sessionId: "b", title: "Refunds", state: "blocked", at: "" },
    { sessionId: "c", title: "Docs", state: "ready", at: "" },
  ],
  counts: { "needs-input": 1, blocked: 1, ready: 1, running: 0 },
};
const host = (summary = waiting) => ({
  ready: vi.fn(async () => undefined), projects: () => [{ id: "p", name: "Orders" }], waiting: () => summary,
  start: vi.fn(async () => ({ agent: "Claude", project: "Orders" })), send: vi.fn(async () => undefined),
}) satisfies MacHost;

it("starts a task and says who has it", async () => {
  const mac = host();
  expect(await answerMac({ kind: "start", projectId: "p", text: "Fix the rounding" }, mac)).toEqual({ said: "Claude started in Orders." });
  expect(mac.start).toHaveBeenCalledWith("p", "Fix the rounding");
  await expect(answerMac({ kind: "start", projectId: "p", text: "  " }, mac)).rejects.toThrow();
  await expect(answerMac({ kind: "approve", id: 1 }, mac)).rejects.toThrow("does not know");
  expect(mac.start).toHaveBeenCalledTimes(1);
});

it("names what waits for the person, and leaves out what only finished", async () => {
  expect(await answerMac({ kind: "waiting" }, host())).toEqual({ titles: ["Weekly totals", "Refunds"], said: "2 conversations need you: Weekly totals, Refunds." });
  expect(await answerMac({ kind: "waiting" }, host({ ...waiting, items: waiting.items.slice(2) }))).toEqual({ titles: [], said: "Nothing needs you." });
});

it("passes on only words and paths from another app", async () => {
  const mac = host();
  await answerMac({ kind: "send", text: 4, files: ["/a.md", 2] }, mac);
  expect(mac.send).toHaveBeenCalledWith({ text: "", files: ["/a.md"] });
});

it("lets Capsule start without the add-on", () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  expect(loadMacAddon("/nowhere/capsule-mac.node", host())).toBeUndefined();
  expect(warn).toHaveBeenCalled();
});
