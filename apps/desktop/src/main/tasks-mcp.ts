import { AGENT_TASK_PROMPT_LIMIT, AGENT_TASK_TITLE_LIMIT, BOARD_DEPENDENCY_LIMIT } from "@capsule/shared";
import { READS, startLocalMcpServer, toolSchema, type LocalMcpOptions, type LocalMcpServer, type LocalMcpTool, type LocalToolResult } from "./local-mcp";

/**
 * `capsule-tasks`: lets an agent put follow-up work on the board of the
 * project its thread belongs to. A token resolves only its thread, and the
 * engine scopes every call to that thread's project.
 */

export interface TaskTarget {
  threadId: string;
}

export const TASK_TOOLS = [
  {
    name: "create_task",
    description: "Put a new task on this project's board as its own thread, for work the person should see as a card, not for your own list of steps. It is a draft the person reviews and starts, unless they let agents start tasks in this project. Returns the task id. You are not told when it ends: check list_tasks.",
    inputSchema: toolSchema({
      title: { type: "string", maxLength: AGENT_TASK_TITLE_LIMIT, description: "Short title for the board card." },
      prompt: { type: "string", maxLength: AGENT_TASK_PROMPT_LIMIT, description: "The full prompt the new thread starts with. It does not see this conversation, so include what it needs." },
      agent: { type: "string", maxLength: 64, description: "Agent id to run it, such as \"claude\" or \"codex\". Defaults to the project's agent." },
      workspace: { type: "string", enum: ["local", "worktree"], description: "Share the project checkout, or work in its own git worktree." },
      depends_on: { type: "array", items: { type: "string" }, maxItems: BOARD_DEPENDENCY_LIMIT, description: "Ids of tasks that must be marked done before this one starts." },
    }, ["title", "prompt"]),
  },
  {
    name: "start_task",
    description: "Start a draft task you created, now. Refused when the person keeps agent tasks as drafts in this project.",
    inputSchema: toolSchema({ id: { type: "string", maxLength: 256 } }, ["id"]),
  },
  {
    name: "list_tasks",
    ...READS,
    description: "List tasks on this project's board: drafts and tasks created by agents, with their state and whether you created them.",
    inputSchema: toolSchema(),
  },
] as const;

type Call = (threadId: string, name: string, args: Record<string, unknown>) => Promise<LocalToolResult>;

/** A server whose calls are answered for the thread its token belongs to. */
export const startThreadMcpServer = (name: string, tools: readonly LocalMcpTool[], instructions: string) => (call: Call, admit?: LocalMcpOptions<TaskTarget>["admit"]): Promise<LocalMcpServer<TaskTarget>> =>
  startLocalMcpServer<TaskTarget>({ name, version: "1", tools, instructions, call: (target, tool, args) => call(target.threadId, tool, args), ...(admit ? { admit } : {}) });

export const startTasksMcpServer = startThreadMcpServer("capsule-tasks", TASK_TOOLS,
  "The board of this project, which the person works from. Search here to add a card for separate or later work, or to check on cards you made.");
