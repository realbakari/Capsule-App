import { NOTE_TEXT_LIMIT, TEAM_MESSAGE_LIMIT } from "@capsule/shared";
import { toolSchema } from "./local-mcp";
import { startThreadMcpServer } from "./tasks-mcp";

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

/** `capsule-channel`: offered only to a conversation that is in a channel. */
export const CHANNEL_TOOLS = [
  {
    name: "channel_members",
    description: "Who is in your channel, which project each works in, and who is working now.",
    inputSchema: toolSchema(),
  },
  {
    name: "channel_read",
    description: "Read the channel's latest messages, or one whole thread. Each message has a number.",
    inputSchema: toolSchema({ thread: { type: "integer", minimum: 1, description: "The number of any message in the thread." } }),
  },
  {
    name: "channel_post",
    description: "Post in the channel. Name an agent with @ to start a turn for it, @all for everyone, @you to ask the person. A message that names nobody starts nothing.",
    inputSchema: toolSchema({
      text: { type: "string", maxLength: TEAM_MESSAGE_LIMIT },
      reply_to: { type: "integer", minimum: 1, description: "The number of the message you are answering. Leave it out to begin a new thread." },
      task: { type: "boolean", description: "True when this asks for a piece of work. The first agent you name has it." },
    }, ["text"]),
  },
  {
    name: "channel_tasks",
    description: "List the channel's tasks: the open ones, then the latest finished with their results.",
    inputSchema: toolSchema(),
  },
  {
    name: "channel_finish_task",
    description: "Mark a task you were given as done. The result is posted in its thread, and an agent that asked for it is told.",
    inputSchema: toolSchema({
      task: { type: "integer", minimum: 1, description: "The task's number." },
      result: { type: "string", maxLength: TEAM_MESSAGE_LIMIT, description: "What you did, and how you checked it." },
    }, ["task", "result"]),
  },
] as const;

export const startNotesMcpServer = startThreadMcpServer("capsule-notes", NOTE_TOOLS);
export const startTeamMcpServer = startThreadMcpServer("capsule-team", TEAM_TOOLS);
export const startChannelMcpServer = startThreadMcpServer("capsule-channel", CHANNEL_TOOLS);
