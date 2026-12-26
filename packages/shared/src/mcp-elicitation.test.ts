import { expect, it } from "vitest";
import { mcpElicitationRefusal, readMcpElicitation } from "./mcp-elicitation.js";

const form = (properties: object, required: string[] = [], extra: object = {}) => readMcpElicitation({ serverName: "tracker", message: "Pick", mode: "form", requestedSchema: { type: "object", properties, required }, ...extra });

it("reads each kind of field, and turns the answers back into the server's own values", () => {
  const read = form({
    name: { type: "string", title: "Name", description: "As shown to others" },
    kind: { type: "string", oneOf: [{ const: "b", title: "Bug" }, { const: "t", title: "Task" }] },
    labels: { type: "array", items: { type: "string", enum: ["ui", "api"] } },
    size: { type: "integer" }, urgent: { type: "boolean" },
  }, ["name", "kind", "labels", "size"])!;
  expect(read.questions.map((item) => item.question)).toEqual(["Pick\nName: As shown to others", "kind", "labels", "size (a number)", "urgent"]);
  expect(read.questions.map((item) => [item.allowOther, item.multiSelect])).toEqual([[true, false], [false, false], [false, true], [true, false], [false, false]]);
  const answers = { name: ["Broken link"], kind: ["Bug"], labels: ["ui", "api"], size: ["3"], urgent: ["Leave blank"] };
  expect(read.content(answers)).toEqual({ name: "Broken link", kind: "b", labels: ["ui", "api"], size: 3 });
  // An answer that does not fit is not sent as something else.
  expect(read.content({ ...answers, size: ["large"] })).toBeUndefined();
  expect(read.content({ ...answers, size: ["3.5"] })).toBeUndefined();
});

it("needs only a yes or no when there is no form, and names the tool only from the agent's own record", () => {
  expect(form({})).toMatchObject({ server: "tracker", questions: [] });
  expect(form({})?.content()).toEqual({});
  expect(form({})?.tool).toBeUndefined();
  expect(form({}, [], { _meta: { codex_approval_kind: "mcp_tool_call", tool_name: "create_issue", tool_params: { a: 1 } } })).toMatchObject({ tool: "create_issue", toolInput: { a: 1 } });
  expect(form({}, [], { _meta: { codex_approval_kind: "mcp_tool_call", tool_name: "x: *)" } })?.tool).toBeUndefined();
});

it("shows nothing rather than part of a form", () => {
  expect(form({ nested: { type: "object" } })).toBeUndefined();
  expect(form({ pick: { type: "string", enum: Array.from({ length: 20 }, (_, index) => `c${index}`) } })).toBeUndefined();
  expect(form({ pick: { type: "string", enum: ["a", "b"], enumNames: ["Same", "Same"] } })).toBeUndefined();
  expect(form({}, ["missing"])).toBeUndefined();
  expect(readMcpElicitation({ serverName: "tracker", message: "Open", mode: "url", url: "https://example.com/a" })).toBeUndefined();
  expect(mcpElicitationRefusal({ serverName: "tracker", mode: "url", url: "https://example.com/a?token=secret" })).toBe("tracker asked you to open a page (example.com). Capsule can't do that yet, so it was declined.");
  expect(mcpElicitationRefusal({ mode: "form" })).toBe("An MCP server asked for something Capsule can't show, so it was declined.");
});
