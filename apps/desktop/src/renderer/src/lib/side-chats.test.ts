import type { Run, RunEvent, Session } from "@capsule/shared";
import { describe, expect, it } from "vitest";
import type { CapsuleApi } from "../../../preload/index";
import { SideChats } from "./side-chats";

const side = { id: "side" } as Session;
const run = (id: string): Run => ({ id, sessionId: "side", status: "running", prompt: "", createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z" }) as unknown as Run;
const event = (id: string, runId: string): RunEvent => ({ id, runId, type: "tool.started", message: id, timestamp: "2026-01-01T00:00:01Z" });

function store(api: Record<string, unknown>) {
  return new SideChats({
    getSideChat: async () => side, startSideChat: async () => side, listMessages: async () => [],
    listRunPage: async () => ({ runs: [], hasMore: false }), listRunEventPage: async () => ({ events: [], hasMore: false }), ...api,
  } as unknown as CapsuleApi);
}

describe("reading a side chat again", () => {
  it.each([["with a side chat", side], ["with none", undefined]])("takes back a failed read once one succeeds, %s", async (_name, found) => {
    let offline = true;
    const chats = store({ getSideChat: async () => { if (offline) throw new Error("Not connected."); return found; } });
    await chats.load("a");
    expect(chats.get("a").error).toContain("Not connected.");
    offline = false;
    await chats.load("a");
    expect(chats.get("a").error).toBeUndefined();
  });

  it("keeps what a failed question said, whatever was read before or since", async () => {
    let offline = true;
    const chats = store({
      getSideChat: async () => { if (offline) throw new Error("Not connected."); return side; },
      sendMessage: async () => { throw new Error("The agent is signed out."); },
    });
    await chats.load("a");
    offline = false;
    await chats.ask("a", "why?");
    await chats.load("a");
    expect(chats.get("a").error).toContain("signed out");
  });

  it("sends a command ahead of what is quoted with it", async () => {
    const sent: string[] = [];
    const chats = store({ sendMessage: async ({ content }: { content: string }) => { sent.push(content); throw new Error("Not connected."); } });
    await chats.ask("a", "> Round last\n\n/review src");
    expect(sent).toEqual(["/review src\n\n> Round last"]);
    expect(chats.get("a").draft).toBe("> Round last\n\n/review src");
  });

  it("keeps the steps of a turn that started while it was being read", async () => {
    let finish!: () => void;
    const reading = new Promise<void>((resolve) => { finish = resolve; });
    let slow = false;
    const chats = store({
      listRunPage: async () => ({ runs: [run("old")], hasMore: false }),
      listRunEventPage: async () => { if (slow) await reading; return { events: [event("e1", "old")], hasMore: false }; },
    });
    await chats.load("a");
    slow = true;
    const again = chats.load("a");
    chats.onRun(run("new"));
    chats.onRun(event("e2", "new"));
    finish();
    await again;
    expect(Object.entries(chats.get("a").events).map(([id, events]) => [id, events.map((item) => item.id)])).toEqual([["old", ["e1"]], ["new", ["e2"]]]);
  });
});
