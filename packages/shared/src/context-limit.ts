/** Each agent's and provider's own words for a conversation that no longer fits its model. */
const TOO_LONG = /prompt is too long|context[ _]length[ _]exceeded|maximum context length|(?:exceeds?|exceeded) (?:the |your )?(?:model(?:'s|’s)? )?(?:maximum )?context|out of room in the model(?:'s|’s) context|context ?overflow|context window (?:is full|(?:was |has been )?exceeded)|input token count .{0,60}exceeds/i;

/** Whether a turn failed because the conversation is too long. Sending the same again fails the same way. */
export function conversationTooLong(error: string | undefined): boolean {
  return TOO_LONG.test(error ?? "");
}
