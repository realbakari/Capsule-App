import { isAcpCancelNotice, isAcpStatusNotice, type ChatMessage } from "@capsule/shared";

/*
 * A turn is one exchange: a user message plus everything that answered it,
 * up to the next user message. Grouping the flat message list this way is what
 * lets old exchanges fold: folding by turn rather than by message collapses an
 * expensive turn to one row instead of a dozen.
 */
export interface Turn {
  /** Stable across renders: the first message's id anchors the turn. */
  id: string;
  /** The prompt that opened the turn, when the turn started with one. */
  prompt?: ChatMessage;
  messages: ChatMessage[];
}

export function turnsFromMessages(messages: readonly ChatMessage[]): Turn[] {
  const turns: Turn[] = [];
  for (const message of messages) {
    // Hide historical acknowledgements without deleting the stored history.
    if (message.role === "assistant" && (isAcpCancelNotice(message.content) || isAcpStatusNotice(message.content))) continue;
    const startsTurn = message.role === "user" && message.kind !== "steer";
    const open = turns.at(-1);
    if (startsTurn || !open) {
      turns.push({
        id: message.id,
        ...(message.role === "user" ? { prompt: message } : {}),
        messages: [message],
      });
      continue;
    }
    open.messages.push(message);
  }
  return turns;
}

/** "4m 15s" — coarse on purpose; nobody needs a turn timed to the millisecond. */
export function formatDuration(ms: number): string {
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  if (minutes < 60) return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`;
  const hours = Math.floor(minutes / 60);
  const restMinutes = minutes % 60;
  return restMinutes === 0 ? `${hours}h` : `${hours}h ${restMinutes}m`;
}

/**
 * Hands back the turn objects from the previous render wherever the new ones
 * hold the same messages, and the previous array itself when nothing moved.
 *
 * `turnsFromMessages` builds fresh objects every call, and it is called on
 * every streamed frame. Without this, each frame hands every row a new `turn`
 * prop, so a memoized row re-renders the whole thread to append one message.
 */
export function reconcileTurns(previous: readonly Turn[], next: readonly Turn[]): Turn[] {
  let changed = previous.length !== next.length;
  const merged = next.map((turn, index) => {
    const before = previous[index];
    if (before && sameTurn(before, turn)) return before;
    changed = true;
    return turn;
  });
  return changed ? merged : (previous as Turn[]);
}

function sameTurn(a: Turn, b: Turn): boolean {
  if (a.id !== b.id || a.prompt !== b.prompt || a.messages.length !== b.messages.length) return false;
  return a.messages.every((message, index) => message === b.messages[index]);
}
