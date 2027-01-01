/** Whether a message is a command, such as `/compact`. One that starts with a path, such as `/Users/me/app`, is not. */
export function isAgentCommand(text: string): boolean {
  return /^\/[\w:-]+(?=\s|$)/u.test(text.trim());
}

/** At most `limit` characters, with "…" in place of the rest. An emoji is two characters to JavaScript, and is never cut in half. */
export function ellipsis(text: string, limit: number): string {
  return text.length > limit ? `${text.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, "").trimEnd()}…` : text;
}

/** A message without the space around it. The first of several lines keeps its indent, which pasted code needs. */
export function trimMessage(text: string): string {
  const body = text.trimEnd();
  const start = body.search(/\S/u);
  if (start < 0) return "";
  const line = body.slice(body.lastIndexOf("\n", start) + 1);
  return line.includes("\n") ? line : line.trimStart();
}

/** Which of a turn's earlier replies was its answer: a long one, when the last only signs off with a line such as "Done." */
export function answerBeforeSignOff<T extends { content: string }>(earlier: readonly T[], last: T | undefined): T | undefined {
  return last && last.content.length < 200 ? earlier.filter((reply) => reply.content.length > 600).at(-1) : undefined;
}

/** A long file name without its middle. Its ending says what the file is, and often which version. */
export const shortName = (name: string) => name.length > 30 ? `${name.slice(0, 18).trimEnd()}…${name.slice(-10).trimStart()}` : name;
