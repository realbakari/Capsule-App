import { Fragment, createElement, memo, useMemo, type ReactNode } from "react";
import { streamingBlocks } from "../../lib/markdown-blocks";
import type { Token } from "markdown-it";
import { parseMarkdown, markdownHref, markdownFilePath, sectionIndex } from "../../lib/markdown";
import { normalizeGitHubMarkdown, tagIsText } from "../../lib/github-markdown";
import { splitGitHubDetails } from "../../lib/github-details";
import { splitFences } from "../../lib/fences";
import { startsRightToLeft } from "../../lib/text-direction";
import { fenceClosed } from "../../lib/markdown-math";
import { FencedCode } from "./FencedCode";
import { InlineCode } from "./InlineCode";
import { MarkdownImage, type LoadImage } from "./MarkdownImage";
import { MarkdownTable } from "./MarkdownTable";
import { CheckIcon } from "../shell/icons";
import { MathTex } from "./MathTex";
import { openInSystemBrowser } from "./link-actions";

interface MarkdownActions {
  githubBaseUrl?: string;
  onOpenFile?: (path: string) => void;
  onOpenLink?: (href: string) => void;
  /** A web link's context menu, at the pointer. */
  onLinkMenu?: (href: string, point: { x: number; y: number }) => void;
  /** A project file's context menu, at the pointer. */
  onFileMenu?: (path: string, point: { x: number; y: number }) => void;
  renderText?: (text: string) => ReactNode;
  /** Reads a project image; without it a local image stays a file link. */
  loadImage?: LoadImage;
  /** Types a one-line shell fence into a new terminal; absent where there is no terminal. */
  onTypeCommand?: (command: string) => void;
  /** Answers with one of the options an agent offered; absent where nothing can be sent. */
  onChoose?: (name: string) => void;
  /** The person's own words: every tag shows as it was typed. */
  asTyped?: boolean;
  /** Inline code is never a file link: in a document it can start from any folder. */
  plainCode?: boolean;
  inLink?: boolean;
  /** `[x] ` or `[ ] `, for the first line of a task to carry when it is copied. */
  taskText?: string;
}

export interface MarkdownNode {
  token: Token;
  children: MarkdownNode[];
  text?: string;
}

/** HTML that only says how its words are set. Written bare: a tag with attributes is read for its words alone. */
const WORD_TAG = /^<(b|strong|i|em|u|s|del|ins|kbd|sub|sup)>$/i;

/**
 * Pair parser tokens once, without rescanning the rest of a list or quote.
 * A word tag holds what is inside it when it is closed soon after.
 */
export function tokenTree(tokens: Token[]): MarkdownNode[] {
  const roots: MarkdownNode[] = [];
  const stack = [roots];
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]!;
    if (token.nesting === -1) { if (stack.length > 1) stack.pop(); continue; }
    const node = { token, children: token.children ? tokenTree(token.children) : [] };
    stack[stack.length - 1]!.push(node);
    if (token.nesting === 1) stack.push(node.children);
    const tag = token.type === "html_inline" && WORD_TAG.exec(token.content)?.[1];
    if (!tag) continue;
    const end = tokens.slice(index + 1, index + 64).findIndex((next) => next.content.toLowerCase() === `</${tag.toLowerCase()}>`);
    if (end < 0) continue;
    node.children = tokenTree(tokens.slice(index + 1, index + 1 + end));
    index += end + 1;
  }
  return roots;
}

function WebLink({ href, title, children, actions }: {
  href: string; title?: string; children: ReactNode; actions: MarkdownActions;
}) {
  const safeHref = markdownHref(href, actions.githubBaseUrl);
  if (!safeHref) {
    // In a document it leads to a heading further on. A reply has none to name.
    if (actions.plainCode && /^#./.test(href)) return <button type="button" className="md-file-link" title={title || href}
      onClick={(event) => {
        const headings = Array.from(event.currentTarget.closest(".body")?.querySelectorAll<HTMLElement>(".md-h:not(.md-h-bold)") ?? []);
        const heading = headings[sectionIndex(headings.map((item) => item.textContent ?? ""), href)];
        if (!heading) return;
        heading.scrollIntoView({ block: "start" });
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }}>{children}</button>;
    const path = markdownFilePath(href, actions.githubBaseUrl);
    return path && actions.onOpenFile
      ? <button type="button" className="md-file-link" title={path} onClick={() => actions.onOpenFile?.(path)}
        onContextMenu={actions.onFileMenu && ((event) => { event.preventDefault(); actions.onFileMenu?.(path, { x: event.clientX, y: event.clientY }); })}>{children}</button>
      : <>{children}</>;
  }
  const { onOpenLink, onLinkMenu } = actions;
  /* The address shows before the click: a link's words can say anything. */
  return <a href={safeHref} title={title || safeHref}
    onClick={(event) => {
      event.preventDefault();
      // Option-click skips the browser panel for the system browser.
      if (onOpenLink && !event.altKey) onOpenLink(safeHref);
      else openInSystemBrowser(safeHref);
    }}
    onContextMenu={onLinkMenu && ((event) => {
      event.preventDefault();
      onLinkMenu(safeHref, { x: event.clientX, y: event.clientY });
    })}>{children}</a>;
}

function parsedContent(text: string, actions: MarkdownActions, inline = false, allowHtml = true): ReactNode {
  const parsed = parseMarkdown(text, inline, allowHtml);
  return parsed.literal !== undefined
    ? <span className="md-literal">{parsed.literal}</span>
    : renderNodes(tokenTree(parsed.tokens), actions);
}

/** Convert presentation HTML only. Markdown links and code never pass through it. */
function presentationHtml(raw: string, actions: MarkdownActions, inline: boolean): ReactNode {
  return splitFences(raw).map((segment, index) => {
    if (segment.kind === "code") return <FencedCode key={index} code={segment.text} language={segment.language} info={segment.info} closed={segment.closed !== false} onTypeCommand={actions.onTypeCommand} onChoose={actions.onChoose} />;
    const text = normalizeGitHubMarkdown(segment.text, actions.githubBaseUrl ?? "");
    return text ? <Fragment key={index}>{parsedContent(text, actions, inline, false)}</Fragment> : null;
  });
}

/**
 * Sibling nodes as they render: one node at a time, except that an HTML
 * anchor or unsafe container split into inline tokens comes back whole as
 * `html`, so a badge keeps its label and script text is discarded.
 */
export function* markdownRuns(nodes: MarkdownNode[]): Generator<{ index: number; node: MarkdownNode; html?: string }> {
  for (let index = 0; index < nodes.length; index++) {
    const node = nodes[index]!;
    const opening = node.token.type === "html_inline" && /^<(a|script|style|iframe|object)\b/i.exec(node.token.content);
    if (opening) {
      const closing = new RegExp(`^<\\/${opening[1]}\\s*>`, "i");
      let end = index + 1;
      // Malformed opening tags must not trigger repeated scans of a long reply.
      const limit = Math.min(nodes.length, index + 64);
      while (end < limit && !closing.test(nodes[end]!.token.content)) end++;
      if (end < limit) {
        yield { index, node, html: nodes.slice(index, end + 1).map((part) => part.token.content).join("") };
        index = end;
        continue;
      }
    }
    yield { index, node };
  }
}

function renderNodes(nodes: MarkdownNode[], actions: MarkdownActions): ReactNode[] {
  return Array.from(markdownRuns(nodes), ({ index, node, html }) => <Fragment key={index}>
    {html !== undefined ? presentationHtml(html, actions, true) : renderNode(node, actions)}
  </Fragment>);
}

export const ALERT_MARKER = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\n|$)/i;
export const ALERT_PREFIX = /^\[![A-Z]+\]/i;
export const TASK_MARKER = /^\[([ xX])\]\s+/;

export function firstInline(node: MarkdownNode): MarkdownNode | undefined {
  const paragraph = node.children[0];
  return paragraph?.token.type === "paragraph_open" ? paragraph.children[0] : undefined;
}

function attribute(token: Token, name: string): string | undefined {
  const value = token.attrGet(name);
  return value == null ? undefined : String(value);
}

/** Remove a task/alert prefix from a copy, preserving the parsed inline markup. */
export function withoutPrefix(node: MarkdownNode, prefix: RegExp): MarkdownNode {
  const children = [...node.children];
  const paragraph = children[0];
  const inline = firstInline(node);
  if (!paragraph || !inline) return node;
  const parts = [...inline.children];
  const first = parts[0];
  if (first?.token.type === "text") {
    parts[0] = { ...first, text: first.token.content.replace(prefix, "") };
    if (!parts[0]!.text) parts.shift();
    if (parts[0]?.token.type === "softbreak") parts.shift();
  }
  children[0] = { ...paragraph, children: [{ ...inline, children: parts }] };
  if (!parts.length) children.shift();
  return { ...node, children };
}

/**
 * A block starts on the side its first words read from. "auto" alone looks past
 * any part that sets its own direction, such as a list's paragraphs, and counts
 * a file name as words, so a right-to-left block is worked out here.
 */
function blockDirection(node: MarkdownNode): "rtl" | "auto" {
  const first = (part: MarkdownNode): boolean | undefined => {
    if (part.token.type === "text") return startsRightToLeft(part.text ?? part.token.content);
    for (const child of part.children) { const found = first(child); if (found !== undefined) return found; }
    return undefined;
  };
  return first(node) ? "rtl" : "auto";
}

/** The drawn box is not text, so a copied list takes its state from here. On the task's own line, and never seen or read out. */
function TaskText({ text }: { text?: string }) {
  return text ? <span aria-hidden="true" dir="ltr" style={{ fontSize: 0, whiteSpace: "pre" }}>{text}</span> : null;
}

function renderNode(node: MarkdownNode, { taskText, ...actions }: MarkdownActions): ReactNode {
  const { token, children } = node;
  switch (token.type) {
    case "text": return actions.renderText ? actions.renderText(node.text ?? token.content) : node.text ?? token.content;
    case "inline": return renderNodes(children, actions);
    case "softbreak": return "\n";
    case "hardbreak": return <br />;
    case "code_inline": return <InlineCode value={token.content} onOpen={actions.plainCode ? undefined : actions.onOpenFile} onMenu={actions.onFileMenu} />;
    case "fence": return <FencedCode code={token.content} language={token.info.trim().split(/\s+/)[0]} info={token.info} closed={fenceClosed(token.meta)} onTypeCommand={actions.onTypeCommand} onChoose={actions.onChoose} />;
    case "code_block": return <FencedCode code={token.content} closed />;
    case "math_inline": return <MathTex tex={token.content} display={token.markup === "$$"} />;
    case "math_block": return <MathTex tex={token.content} display />;
    case "link_open": return <WebLink href={attribute(token, "href") ?? ""} title={attribute(token, "title")} actions={actions}>
      {renderNodes(children, { ...actions, onOpenFile: undefined, renderText: undefined, inLink: true })}
    </WebLink>;
    case "image": return <MarkdownImage src={attribute(token, "src") ?? ""} alt={token.content} title={attribute(token, "title")}
      baseUrl={actions.githubBaseUrl} inLink={actions.inLink} loadImage={actions.loadImage} onOpenFile={actions.onOpenFile} onOpenLink={actions.onOpenLink} />;
    case "html_inline":
      if (/^<br\b/i.test(token.content)) return <br />;
      if (children.length) return createElement(token.content.slice(1, -1).toLowerCase(), null, renderNodes(children, actions));
      // Its attributes are words too, so they are not read as Markdown.
      if (tagIsText(token.content)) return token.content;
      return presentationHtml(token.content, actions, true);
    case "html_block": return presentationHtml(token.content, actions, false);
    case "paragraph_open": {
      const task = <TaskText text={taskText} />;
      if (token.hidden) return <>{task}{renderNodes(children, actions)}</>;
      const parts = (children[0]?.children ?? []).filter((part) => part.token.type !== "text" || part.token.content !== "");
      // Preserve Capsule's compact bold-only section headings.
      if (parts.length === 1 && parts[0]?.token.type === "strong_open") {
        return <h4 className="md-h md-h-bold" dir={blockDirection(node)}>{task}{renderNodes(parts[0].children, actions)}</h4>;
      }
      return <p className="md-p" dir={blockDirection(node)}>{task}{renderNodes(children, actions)}</p>;
    }
    case "heading_open": {
      // The conversation and author own h1/h2. Keep reply levels below them.
      const level = Math.min(6, Number(token.tag.slice(1)) + 2);
      return createElement(`h${level}`, { className: "md-h", dir: blockDirection(node) }, renderNodes(children, actions));
    }
    case "blockquote_open": {
      const marker = ALERT_MARKER.exec(firstInline(node)?.token.content ?? "");
      if (!marker) return <blockquote className="md-quote" dir={blockDirection(node)}>{renderNodes(children, actions)}</blockquote>;
      const kind = marker[1]!.toLowerCase();
      return <aside className={`md-alert md-alert--${kind}`}>
        <b className="md-alert-title">{kind[0]!.toUpperCase() + kind.slice(1)}</b>
        {renderNodes(withoutPrefix(node, ALERT_PREFIX).children, actions)}
      </aside>;
    }
    case "bullet_list_open": return <ul className="md-list" dir={blockDirection(node)}>{renderNodes(children, actions)}</ul>;
    case "ordered_list_open": return <ol className="md-list" dir={blockDirection(node)} start={Number(token.attrGet("start") ?? 1)}>{renderNodes(children, actions)}</ol>;
    case "list_item_open": {
      const task = TASK_MARKER.exec(firstInline(node)?.token.content ?? "");
      if (!task) return <li>{renderNodes(children, actions)}</li>;
      const done = task[1] !== " ";
      const text = done ? "[x] " : "[ ] ";
      const [first, ...rest] = withoutPrefix(node, TASK_MARKER).children;
      const line = first?.token.type === "paragraph_open";
      return <li className={`md-task${done ? " is-done" : ""}`}>
        <span className="md-task-mark" role="img" aria-label={done ? "Completed" : "Not completed"} style={{ userSelect: "none", WebkitUserSelect: "none" }}>{done && <CheckIcon size={9} strokeWidth={3} />}</span>
        <div>
          {line ? renderNode(first, { ...actions, taskText: text }) : <TaskText text={text} />}
          {renderNodes(line || !first ? rest : [first, ...rest], actions)}
        </div>
      </li>;
    }
    case "table_open": return <MarkdownTable>{renderNodes(children, actions)}</MarkdownTable>;
    case "th_open":
    case "td_open": {
      const align = attribute(token, "style")?.match(/^text-align:(left|center|right)$/)?.[1] as "left" | "center" | "right" | undefined;
      const cell = children[0]?.token.content ?? "";
      // A date or an amount cut in two is hard to read down a column, and so is a sentence one word wide.
      const className = /^[-+−~≈<>$€£]?\d.{1,19}$/.test(cell) ? "is-figure" : cell.length > 28 && cell.includes(" ") ? "is-sentence" : undefined;
      return createElement(token.type === "th_open" ? "th" : "td", { className, dir: blockDirection(node) === "rtl" ? "rtl" : undefined, style: align ? { textAlign: align } : undefined }, renderNodes(children, actions));
    }
    case "hr": return <hr className="md-hr" />;
    case "thead_open": case "tbody_open": case "tr_open":
    case "strong_open": case "em_open": case "s_open":
      return createElement(token.tag, null, renderNodes(children, actions));
    default: return token.content || renderNodes(children, actions);
  }
}

function markdownSections(content: string, actions: MarkdownActions, depth = 0): ReactNode {
  const sections = actions.githubBaseUrl && depth < 12
    ? splitGitHubDetails(content)
    : [{ kind: "markdown" as const, text: content }];
  return sections.map((section, index) => section.kind === "details" ? (
    <details className="md-details" open={section.open} key={index}>
      <summary>{parsedContent(section.summary, { ...actions, onOpenFile: undefined }, true)}</summary>
      <div className="md-details-body">{markdownSections(section.text, actions, depth + 1)}</div>
    </details>
  ) : <Fragment key={index}>{parsedContent(section.text, actions, false, !actions.asTyped)}</Fragment>);
}

type BodyProps = Omit<MarkdownActions, "inLink"> & { content: string };
/** Parsed once for as long as its text stays the same. */
const MarkdownBlock = memo(function MarkdownBlock({ content, ...actions }: BodyProps) { return <>{markdownSections(content, actions)}</>; });

/** Safe React nodes shared by chat, review, skills and read-only paired views. */
export function MarkdownBody({ streaming, ...props }: BodyProps & { /** The text is still growing: only its last block is read again. */ streaming?: boolean }) {
  if (!streaming) return <FinishedBody {...props} />;
  const { content, ...actions } = props;
  return <div className="body">{streamingBlocks(content).map((block, index) => <MarkdownBlock key={index} content={block} {...actions} />)}</div>;
}

function FinishedBody({ content, ...actions }: BodyProps) {
  const { githubBaseUrl, onOpenFile, onOpenLink, onLinkMenu, onFileMenu, renderText, loadImage, onTypeCommand, onChoose, asTyped, plainCode } = actions;
  const body = useMemo(() => markdownSections(content, { githubBaseUrl, onOpenFile, onOpenLink, onLinkMenu, onFileMenu, renderText, loadImage, onTypeCommand, onChoose, asTyped, plainCode }), [content, githubBaseUrl, onOpenFile, onOpenLink, onLinkMenu, onFileMenu, renderText, loadImage, onTypeCommand, onChoose, asTyped, plainCode]);
  return <div className="body">{body}</div>;
}
