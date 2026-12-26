import { NOTE_TEXT_LIMIT, TEAM_MESSAGE_LIMIT } from "@capsule/shared";
import { startLocalMcpServer, toolSchema, type LocalMcpServer, type LocalToolResult } from "./local-mcp";
import type { TaskTarget } from "./tasks-mcp";

type Call = (threadId: string, name: string, args: Record<string, unknown>) => Promise<LocalToolResult>;
type Admit = (operation: () => Promise<Record<string, unknown> | undefined>) => Promise<Record<string, unknown> | undefined>;

/** `capsule-notes`: what this project's agents should know, shared by all of them. Offered to every conversation. */
export const NOTE_TOOLS = [
  {
    name: "remember",
    description: "Suggest one short note for every later agent in this project: a command that works, a convention, a trap that cost time. Only what the code and AGENTS.md do not already say, and never a password or key. The person decides whether it is kept.",
    inputSchema: toolSchema({ note: { type: "string", maxLength: NOTE_TEXT_LIMIT } }, ["note"]),
  },
  {
    name: "read_notes",
    description: "Read the notes the person has kept about this project. They also come with a conversation's first message.",
    inputSchema: toolSchema(),
  },
] as const;

/** `capsule-team`: the shared board. Offered only to a conversation that is on a team. */
export const TEAM_TOOLS = [
  {
    name: "list_team",
    description: "Who is on your team, what each looks after, and who is working now.",
    inputSchema: toolSchema(),
  },
  {
    name: "read_messages",
    description: "Read what is new on the team board since you last looked.",
    inputSchema: toolSchema(),
  },
  {
    name: "post_message",
    description: "Post on the team board. Name a teammate with @ to start a turn for them, @all for everyone, @you to ask the person. A message that names nobody starts nothing.",
    inputSchema: toolSchema({ text: { type: "string", maxLength: TEAM_MESSAGE_LIMIT } }, ["text"]),
  },
] as const;

const start = (name: string, tools: typeof NOTE_TOOLS | typeof TEAM_TOOLS, call: Call, admit?: Admit): Promise<LocalMcpServer<TaskTarget>> =>
  startLocalMcpServer<TaskTarget>({ name, version: "1", tools, call: (target, tool, args) => call(target.threadId, tool, args), ...(admit ? { admit } : {}) });

export const startNotesMcpServer = (call: Call, admit?: Admit) => start("capsule-notes", NOTE_TOOLS, call, admit);
export const startTeamMcpServer = (call: Call, admit?: Admit) => start("capsule-team", TEAM_TOOLS, call, admit);
