import MarkdownIt, { type Token } from "markdown-it";
import { markdownMath } from "./markdown-math";
import { alignNumbers } from "./numeric-columns";

// HTML is tokenized, never rendered as HTML. The React renderer explicitly
// converts supported presentation tags and ignores every untrusted attribute.
const MAX_NESTING = 24;
const parser = new MarkdownIt({ html: true, linkify: true, maxNesting: MAX_NESTING });
const plainParser = new MarkdownIt({ html: false, linkify: true, maxNesting: MAX_NESTING });

/** How much of the text after `file:` is an address on this computer. A sentence's punctuation is not part of it. */
function fileAddressLength(text: string, from: number): number {
  let address = /^\/\/(?:localhost)?\/[^\s<>"'`|*]+/i.exec(text.slice(from))?.[0] ?? "";
  for (;;) {
    const last = address.at(-1) ?? "";
    const opens = last === ")" ? "(" : last === "]" ? "[" : undefined;
    const spare = opens ? address.split(opens).length < address.split(last).length : /[.,;:!]/.test(last);
    if (!spare) return address.length;
    address = address.slice(0, -1);
  }
}

/*
 * Chinese and Japanese put no space around bold words, and the rule that tells
 * an opening ** from a closing one counts on spaces. Next to such a letter, any
 * side that touches a character will do.
 */
const { prototype: inline } = parser.inline.State;
const scanDelims = inline.scanDelims;
inline.scanDelims = function scan(start, canSplitWord) {
  const found = scanDelims.call(this, start, canSplitWord), before = this.src[start - 1] ?? " ", after = this.src[start + found.length] ?? " ";
  if (this.src[start] !== "*" || !/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(before + after)) return found;
  return { ...found, can_open: found.can_open || /\S/.test(after), can_close: found.can_close || /\S/.test(before) };
};

for (const selected of [parser, plainParser]) {
  selected.use(markdownMath);
  selected.use(alignNumbers);
  const parseDestination = selected.helpers.parseLinkDestination;
  // The normal Markdown unescaper treats Windows path separators before dot
  // directories as punctuation escapes. Preserve only explicit drive paths.
  selected.helpers = { ...selected.helpers, parseLinkDestination(text, start, max) {
    const result = parseDestination(text, start, max);
    if (!result.ok) return result;
    const raw = text[start] === "<" ? text.slice(start + 1, result.pos - 1) : text.slice(start, result.pos);
    return /^[a-z]:\\/i.test(raw) ? { ...result, str: raw } : result;
  } };
  const validateLink = selected.validateLink;
  selected.linkify.add("file:", { validate: fileAddressLength });
  selected.validateLink = (href) => /^file:/i.test(href) ? markdownFilePath(href) !== undefined : validateLink(href);
}

export interface MarkdownTokens {
  tokens: Token[];
  literal?: string;
}

/** The parser drops over-nested blocks; fall back to readable source instead. */
export function parseMarkdown(content: string, inline = false, allowHtml = true): MarkdownTokens {
  const selected = allowHtml ? parser : plainParser;
  try {
    const tokens = inline ? selected.parseInline(content, {}) : selected.parse(content, {});
    if (tokens.some((token) => token.level >= MAX_NESTING - 1)) return { tokens: [], literal: content };
    return { tokens };
  } catch {
    // A malformed reply must not take the entire conversation out of service.
    return { tokens: [], literal: content };
  }
}

/** Only web destinations are activated; relative review links use their host. */
export function markdownHref(href: string, baseUrl?: string): string | undefined {
  try {
    const url = new URL(href, baseUrl);
    return /^https?:$/.test(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/** Which heading a `#section` link names, by the address each gets on GitHub: a repeated one is numbered. */
export function sectionIndex(headings: readonly string[], href: string): number {
  let wanted: string;
  try { wanted = decodeURIComponent(href.slice(1)).toLowerCase(); } catch { return -1; }
  const seen = new Map<string, number>();
  return headings.findIndex((heading) => {
    const name = heading.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, "").replaceAll(" ", "-");
    const count = seen.get(name) ?? 0;
    seen.set(name, count + 1);
    return (count ? `${name}-${count}` : name) === wanted;
  });
}

/** A display link requests an inspector read, never a shell or external opener. */
export function markdownFilePath(href: string, baseUrl?: string): string | undefined {
  if (baseUrl || !href || href.startsWith("#")) return undefined;
  let path: string;
  try {
    if (/^file:/i.test(href)) {
      const url = new URL(href);
      if (url.search || (url.hostname && url.hostname !== "localhost")) return undefined;
      path = decodeURIComponent(url.pathname) + url.hash;
      if (/^\/[a-z]:\//i.test(path)) path = path.slice(1);
    } else {
      path = decodeURIComponent(href);
      if (!/^[a-z]:[\\/]/i.test(path) && /^[a-z][a-z\d+.-]*:/i.test(path)) return undefined;
    }
  } catch { return undefined; }
  // Do not turn remote shares, invisible controls, or query strings into reads.
  /* eslint-disable-next-line no-control-regex -- Reject identities with invisible controls. */
  if (path.length > 2048 || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069?]/u.test(path) || /^[\\/]{2}/.test(path)) return undefined;
  return /[\\/]|\.[a-z\d]+(?:[:#]|$)/i.test(path) ? path.replace(/#L(\d+)(?:C(\d+))?$/, (_, line: string, column?: string) => `:${line}${column ? `:${column}` : ""}`) : undefined;
}
