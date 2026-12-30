import { isAgentCommand, trimMessage } from "./message-text.js";

/**
 * Parts of a reply quoted at the head of a message.
 *
 * They stay in the message as Markdown, so an agent reads them on any route and
 * a draft, a queue or a phone needs nothing new. Capsule shows each as a block
 * above the words the person typed.
 */
export interface QuotedPart {
  text: string;
  /** What the person said about this part. */
  comment?: string;
  /** Exactly how it stands in the message. */
  raw: string;
}

const PART = /^((?:>[^\n]*\n)+)\n(?:Comment: ([^\n]+)\n\n)?/;

/** One part, ready to go in front of a message. */
export function quotePart(text: string, comment?: string): string {
  const lines = text.replace(/\r\n?/g, "\n").trimEnd().split("\n");
  return `${lines.map((line) => (line.trim() ? `> ${line}` : ">")).join("\n")}\n\n${comment ? `Comment: ${comment}\n\n` : ""}`;
}

/** The quoted parts a message opens with, and the rest. `head` and `text` together are the message. */
export function splitQuotes(message: string): { quotes: QuotedPart[]; head: string; text: string } {
  const quotes: QuotedPart[] = [];
  let text = message;
  for (let part = PART.exec(text); part; part = PART.exec(text)) {
    quotes.push({ raw: part[0], text: part[1]!.replace(/^> ?/gm, "").trimEnd(), ...(part[2] ? { comment: part[2] } : {}) });
    text = text.slice(part[0].length);
  }
  return { quotes, head: message.slice(0, message.length - text.length), text };
}

/**
 * A sent message's parts. Sending trims it, so one that ends in a quote lost the
 * blank line after it, and puts a command ahead of what was quoted.
 */
export function readQuotes(content: string): { quotes: QuotedPart[]; text: string } {
  const { quotes, text } = splitQuotes(`${content}\n\n`);
  if (quotes.length) return { quotes, text: text.trimEnd() };
  const after = isAgentCommand(content) ? content.indexOf("\n\n>") : -1;
  const quoted = after < 0 ? undefined : splitQuotes(`${content.slice(after + 2)}\n\n`);
  return quoted?.quotes.length && !quoted.text.trim() ? { quotes: quoted.quotes, text: content.slice(0, after) } : { quotes, text: content };
}

/** A sent message, back as the draft it was. */
export function asDraft(content: string): string {
  const { quotes, text } = readQuotes(content);
  return quotes.map((quote) => quote.raw).join("") + text;
}

/** Another draft joined to this one: its quotes after those already there, once each, and its words after the words. */
export function joinDrafts(draft: string, added: string): string {
  const now = splitQuotes(draft), more = splitQuotes(added);
  const head = now.head + more.quotes.filter((quote) => !now.quotes.some((held) => held.raw === quote.raw)).map((quote) => quote.raw).join("");
  if (!more.text.trim()) return head + now.text;
  return head + (now.text.trim() ? `${now.text.trimEnd()}\n\n` : "") + more.text;
}

/** What the person wrote, for a title or a one-line preview. With nothing written, what they quoted. */
export function ownWords(content: string): string {
  const { quotes, text } = readQuotes(content);
  return text || quotes.find((quote) => quote.comment)?.comment || quotes[0]?.text || content;
}

/** A draft as it is sent. A command has to open its message, so what was quoted follows it. */
export function outgoing(message: string): string {
  const { head, text } = splitQuotes(message);
  return head && isAgentCommand(text) ? `${text.trim()}\n\n${head.trimEnd()}` : trimMessage(message);
}
