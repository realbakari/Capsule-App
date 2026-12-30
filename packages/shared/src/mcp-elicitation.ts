import type { AgentQuestion, AgentQuestionAnswers } from "./agent-question.js";
import { sanitizeUntrusted } from "./untrusted.js";
import { record } from "./values.js";

/*
 * What an MCP server asks the person through the agent that runs it, or an
 * agent asks for itself: a plain yes or no, a form with a few fields, or a
 * page to open. Every agent passes on the same request, so it is read once here.
 */
export interface McpElicitation {
  server: string;
  message: string;
  /** The tool the agent wants to run, when the request is about one. */
  tool?: string;
  /** What that tool was given, as the person should see it. */
  toolInput?: unknown;
  /** The form as questions. Empty when a yes or no is all it needs. */
  questions: AgentQuestion[];
  /** The form filled in, or nothing when an answer does not fit its field. */
  content(answers?: AgentQuestionAnswers): Record<string, unknown> | undefined;
}

const LEAVE_BLANK = "Leave blank";
const MAX_FIELDS = 8;
const MAX_CHOICES = 11;
const line = (value: unknown, maxChars: number) => typeof value === "string" ? sanitizeUntrusted(value, { maxChars, singleLine: true }).trim() : "";

/** `read` gives what to send back for the field: nothing for one left blank, undefined for an answer that does not fit. */
interface Field { question: AgentQuestion; read(values: readonly string[]): Record<string, unknown> | undefined }

function readChoices(field: Record<string, unknown>): Array<{ value: string; label: string; description?: string }> | undefined {
  const named = Array.isArray(field.oneOf) ? field.oneOf : Array.isArray(field.anyOf) ? field.anyOf : undefined;
  const names = Array.isArray(field.enumNames) ? field.enumNames : [];
  const rows = named ? named.map((item) => ({ value: record(item).const, label: record(item).title, description: line(record(item).description, 300) }))
    : Array.isArray(field.enum) ? field.enum.map((value, index) => ({ value, label: names[index] as unknown, description: "" })) : undefined;
  if (!rows) return undefined;
  const choices = rows.flatMap(({ value, label, description }) => typeof value === "string" ? [{ value, label: line(label, 200) || line(value, 200), ...(description ? { description } : {}) }] : []);
  // One that cannot be shown whole, or told apart, is not shown in part.
  return choices.length === rows.length && choices.every((choice) => choice.label) && new Set(choices.map((choice) => choice.label)).size === choices.length ? choices : [];
}

/** `asker` is the server, or nothing when the agent asks for itself. `written` is the field for an answer in the person's own words. */
function readField(id: string, value: unknown, { required, asker, written }: { required: boolean; asker?: string; written?: string }): Field | undefined {
  const field = record(value);
  const many = field.type === "array";
  const choices: ReturnType<typeof readChoices> = field.type === "boolean" ? [{ value: "true", label: "Yes" }, { value: "false", label: "No" }] : readChoices(many ? record(field.items) : field);
  if (choices && (!choices.length || choices.length > MAX_CHOICES)) return undefined;
  if (!choices && !["string", "number", "integer"].includes(String(field.type))) return undefined;
  const title = line(field.title, 200) || line(id, 200);
  const description = line(field.description, 600);
  if (!title) return undefined;
  const one = (label: string) => {
    if (choices) {
      const choice = choices.find((item) => item.label === label)?.value;
      return field.type === "boolean" ? choice === undefined ? undefined : choice === "true" : choice;
    }
    if (field.type === "string") return label;
    const number = Number(label);
    return label.trim() && Number.isFinite(number) && (field.type !== "integer" || Number.isInteger(number)) ? number : undefined;
  };
  return {
    question: { id, header: (asker ?? title).slice(0, 40), question: `${asker || !description ? title : description}${asker && description && description !== title ? `: ${description}` : ""}${!choices && field.type !== "string" ? " (a number)" : ""}`,
      options: [...(choices ?? []).map(({ label, description }) => ({ label, ...(description ? { description } : {}) })), ...(required || written ? [] : [{ label: LEAVE_BLANK }])],
      multiSelect: many, allowOther: !choices || Boolean(written), secret: false },
    read: (values) => {
      if (!required && (!values.length || values.includes(LEAVE_BLANK))) return {};
      const own = written && choices ? values.filter((label) => !choices.some((choice) => choice.label === label)) : [];
      const read = values.filter((label) => !own.includes(label)).map(one);
      if (read.some((item) => item === undefined) || (!own.length && !read.length)) return undefined;
      return { ...(read.length && (many || !own.length) ? { [id]: many ? read : read[0] } : {}), ...(own.length ? { [written!]: own.join("\n") } : {}) };
    },
  };
}

/** The request, or nothing when it is a page to open or a form Capsule cannot show whole. */
export function readMcpElicitation(value: unknown, agent?: string): McpElicitation | undefined {
  const request = record(value);
  if (request.mode === "url" || request.url !== undefined) return undefined;
  const asker = line(request.serverName, 128) || undefined;
  const server = asker ?? agent;
  const message = typeof request.message === "string" ? sanitizeUntrusted(request.message, { maxChars: 4_000 }).trim() : "";
  const schema = record(request.requestedSchema);
  const all = record(schema.properties);
  // A choice may come with a second field for an answer that is not on its list. The two are one question.
  const written = (id: string) => { const field = record(all[`${id}_custom`]); return field.type === "string" && !field.enum && !field.oneOf ? `${id}_custom` : undefined; };
  const chooses = (id: string) => { const field = record(all[id]); return field.type === "array" || Boolean(field.oneOf ?? field.enum); };
  const properties = Object.entries(all).filter(([id]) => !id.endsWith("_custom") || !chooses(id.slice(0, -7)));
  const required = Array.isArray(schema.required) ? schema.required : [];
  if (!server || !message || properties.length > MAX_FIELDS || required.some((key) => !properties.some(([id]) => id === key))) return undefined;
  const fields = properties.map(([id, field]) => readField(id, field, { required: required.includes(id), asker, written: chooses(id) ? written(id) : undefined }));
  if (!fields.every((field): field is Field => Boolean(field))) return undefined;
  // Its own questions say all there is to say. A server's need what it wrote above them.
  if (fields[0] && (asker || !properties.every(([, field]) => record(field).description))) fields[0].question.question = `${message}\n${fields[0].question.question}`;
  const meta = record(request._meta);
  const tool = meta.codex_approval_kind === "mcp_tool_call" && typeof meta.tool_name === "string" && /^[\w-]{1,128}$/u.test(meta.tool_name) ? meta.tool_name : undefined;
  return {
    server, message, ...(tool ? { tool, toolInput: meta.tool_params } : {}), questions: fields.map((field) => field.question),
    content: (answers = {}) => {
      const content: Record<string, unknown> = {};
      for (const { question, read } of fields) {
        const filled = read(answers[question.id] ?? []);
        if (filled === undefined) return undefined;
        Object.assign(content, filled);
      }
      return content;
    },
  };
}

/** Why a request from an MCP server could not be shown. */
export function mcpElicitationRefusal(value: unknown, agent = "An MCP server"): string {
  const request = record(value);
  const server = line(request.serverName, 128) || agent;
  if (request.mode === "url" || request.url !== undefined) {
    let host = "";
    try { host = new URL(String(request.url)).host; } catch { /* Named without its address. */ }
    return `${server} asked you to open a page${host ? ` (${line(host, 200)})` : ""}. Capsule can't do that yet, so it was declined.`;
  }
  return `${server} asked for something Capsule can't show, so it was declined.`;
}
