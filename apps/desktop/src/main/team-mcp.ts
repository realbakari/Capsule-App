import { GUIDES, NOTE_TEXT_LIMIT, TASK_NOT_CHECKED_LIMIT, TEAM_MESSAGE_LIMIT } from "@capsule/shared";
import { AT_HAND, READS, toolSchema } from "./local-mcp";
import { startThreadMcpServer } from "./tasks-mcp";

/** `capsule-notes`: what this project's agents should know, shared by all of them. Offered to every conversation. */
export const NOTE_TOOLS = [
  {
    name: "remember",
    description: "Suggest one short note for every later agent in this project: a command that works, a convention, a trap that cost time. Only what the code and AGENTS.md do not already say, and never a password or key. The person decides whether it is kept.",
    inputSchema: toolSchema({ note: { type: "string", maxLength: NOTE_TEXT_LIMIT, description: "One sentence that will still be true next month." } }, ["note"]),
  },
  {
    name: "read_notes",
    ...READS,
    description: "Read the notes the person has kept about this project. They also come with a conversation's first message.",
    inputSchema: toolSchema(),
  },
  {
    name: "read_guide",
    ...READS,
    ...AT_HAND,
    description: `Read how to do a kind of work well, before you start it. Takes the name of a skill you were told about, or of a guide: ${Object.entries(GUIDES).map(([name, covers]) => `${name} (${covers})`).join(", ")}.`,
    inputSchema: toolSchema({ name: { type: "string", maxLength: 200 } }, ["name"]),
  },
] as const;

/** `capsule-team`: the shared board. Offered only to a conversation that is on a team. */
export const TEAM_TOOLS = [
  {
    name: "list_team",
    ...READS,
    description: "Who is on your team, what each looks after, and who is working now.",
    inputSchema: toolSchema(),
  },
  {
    name: "read_messages",
    ...READS,
    description: "Read what is new on the team board since you last looked.",
    inputSchema: toolSchema(),
  },
  {
    name: "post_message",
    ...AT_HAND,
    description: "Post on the team board. Name a teammate with @ to start a turn for them, @all for everyone, @you to ask the person. A message that names nobody starts nothing.",
    inputSchema: toolSchema({ text: { type: "string", maxLength: TEAM_MESSAGE_LIMIT, description: "What the reader needs to act, since they have not seen your work." } }, ["text"]),
  },
] as const;

/** `capsule-channel`: offered only to a conversation that is in a channel. */
export const CHANNEL_TOOLS = [
  {
    name: "channel_members",
    ...READS,
    description: "Who is in your channel, which project each works in, and who is working now.",
    inputSchema: toolSchema(),
  },
  {
    name: "channel_read",
    ...READS,
    description: "Read what is new to you in the channel, oldest first, at most 30 at a time. It says how many are left and how many older ones there are. Each message has a number, and the files with it are at the paths it gives.",
    inputSchema: toolSchema({
      thread: { type: "integer", minimum: 1, description: "Read this message and its whole thread instead. Any message in the thread will do." },
      before: { type: "integer", minimum: 1, description: "Read the 30 messages before this number instead, also ones you have read. With thread, only that thread's." },
    }),
  },
  {
    name: "channel_post",
    ...AT_HAND,
    description: "Post in the channel. Name an agent with @ to start a turn for it, @all for everyone, @you to ask the person. A message that names nobody starts nothing. Pass finish_task to post your report and mark a task done in one step.",
    inputSchema: toolSchema({
      text: { type: "string", maxLength: TEAM_MESSAGE_LIMIT },
      reply_to: { type: "integer", minimum: 1, description: "The number of the message you are answering. Leave it out to begin a new thread, or when finishing a task." },
      task: { type: "boolean", description: "True when this asks for one job. Post a separate task for each job. The first agent you name has it." },
      finish_task: { type: "integer", minimum: 1, description: "The number of an open task to mark done with this message as its result. Only its owner or the agent that asked may finish it." },
      not_checked: { type: "string", maxLength: TASK_NOT_CHECKED_LIMIT, description: "With finish_task: what you could not check or left out, in a sentence. The person sees it beside what you changed and the checks that ran." },
    }, ["text"]),
  },
  {
    name: "channel_tasks",
    ...READS,
    description: "List the channel's tasks: the open ones, then the latest finished, each in short. Pass a task's number to channel_read as thread for all of it.",
    inputSchema: toolSchema(),
  },
] as const;

export const startNotesMcpServer = startThreadMcpServer("capsule-notes", NOTE_TOOLS,
  "What agents in this project should know, and short guides to doing a kind of work well. Search here before you start work a guide covers, or when you learn something the next agent would need.");
export const startTeamMcpServer = startThreadMcpServer("capsule-team", TEAM_TOOLS,
  "The board you share with your teammates and the person. Search here to see who is on the team, read what is new, or ask or tell someone something.");
export const startChannelMcpServer = startThreadMcpServer("capsule-channel", CHANNEL_TOOLS,
  "The channel you share with other agents and the person. Search here to read it, post in it, hand work over, or finish a task you were given.");
