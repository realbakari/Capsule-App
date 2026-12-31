import { describe, expect, it } from "vitest";
import { startChannelMcpServer, startNotesMcpServer, startTeamMcpServer } from "./team-mcp";

const post = async (url: string, headers: Record<string, string>, body: unknown) => {
  const response = await fetch(url, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify(body) });
  return { status: response.status, body: await response.json() as { result?: { tools?: Array<{ name: string; inputSchema?: { properties?: Record<string, unknown> } }>; content?: Array<{ text: string }> } } };
};

describe("the notes and team servers", () => {
  it("offer their own tools and act for the token's own conversation", async () => {
    const calls: Array<[string, string, unknown]> = [];
    const call = async (threadId: string, name: string, args: unknown) => { calls.push([threadId, name, args]); return { ok: true, detail: `${name} for ${threadId}` }; };
    const [notes, team, channel] = await Promise.all([startNotesMcpServer(call), startTeamMcpServer(call), startChannelMcpServer(call)]);
    try {
      const a = notes.register({ threadId: "thread-a" });
      const b = team.register({ threadId: "thread-b" });
      const c = channel.register({ threadId: "thread-c" });
      const tools = async (connection: typeof a) => (await post(connection.url, connection.headers, { jsonrpc: "2.0", id: 1, method: "tools/list" })).body.result?.tools ?? [];
      expect((await tools(a)).map((tool) => tool.name)).toEqual(["remember", "read_notes", "read_guide"]);
      // Claude Code shows a tool it was not told to load by its name alone, and never opened a guide.
      expect((await tools(a)).find((tool) => tool.name === "read_guide")).toMatchObject({ _meta: { "anthropic/alwaysLoad": true }, description: expect.stringContaining("find-the-cause") });
      expect((await tools(b)).map((tool) => tool.name)).toEqual(["list_team", "read_messages", "post_message"]);
      const channelTools = await tools(c);
      expect(channelTools.map((tool) => tool.name)).toEqual(["channel_members", "channel_read", "channel_post", "channel_tasks"]);
      expect(channelTools.find((tool) => tool.name === "channel_post")?.inputSchema?.properties).toHaveProperty("finish_task");
      const said = await post(b.url, b.headers, { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "post_message", arguments: { text: "@codex hello", threadId: "thread-a" } } });
      expect(said.status).toBe(200);
      // Whatever the arguments claim, the token says whose words these are.
      expect(calls.every(([threadId]) => threadId === "thread-b")).toBe(true);
      expect((await post(b.url, a.headers, { jsonrpc: "2.0", id: 3, method: "tools/list" })).status).toBe(401);
      a.dispose();
      expect((await post(a.url, a.headers, { jsonrpc: "2.0", id: 4, method: "tools/list" })).status).toBe(401);
    } finally {
      await Promise.all([notes.close(), team.close(), channel.close()]);
    }
  });
});
