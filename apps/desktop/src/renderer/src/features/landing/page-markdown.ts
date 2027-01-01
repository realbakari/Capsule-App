/*
 * A page's words as Markdown, for a model or a person who asks for the text.
 * It reads the same elements that the page is drawn from, so the two cannot
 * disagree. A scene becomes the sentence that describes it, and what only
 * works with a mouse is left out.
 */
import { Fragment, isValidElement, type ReactElement, type ReactNode } from "react";
import { AgentGlyph } from "../shell/AgentGlyph";
import { Figure } from "./Figures";
import { SiteShell } from "./SiteShell";
import { Stage } from "./stage/Stage";

type Props = Record<string, unknown> & { children?: ReactNode };
type Piece = string | ReactElement<Props, string>;

const LEFT_OUT = new Set(["svg", "button", "aside", "nav", "dialog"]);
const INLINE = new Set(["a", "b", "strong", "em", "i", "code", "span", "small", "time", "kbd"]);

/** `address` is the page's own, which its links start from. */
export function pageMarkdown(body: ReactNode, address: string): string {
  return blocks(body, address).join("\n\n") + "\n";
}

/** What a node draws: text, and the HTML elements under its components. */
function pieces(node: ReactNode): Piece[] {
  if (typeof node === "string" || typeof node === "number") return [String(node)];
  if (Array.isArray(node)) return node.flatMap(pieces);
  if (!isValidElement<Props>(node)) return [];
  const { type, props } = node;
  if (type === Fragment || type === SiteShell) return pieces(props.children);
  if (type === Stage) return [props.label as string];
  if (type === Figure || type === AgentGlyph) return [];
  if (typeof type === "function") return pieces((type as (props: Props) => ReactNode)(props));
  // A screenshot is drawn once for each theme, and says the same in both.
  if (typeof type !== "string" || LEFT_OUT.has(type) || props["data-for"] === "dark") return [];
  return [node as ReactElement<Props, string>];
}

function blocks(node: ReactNode, address: string): string[] {
  const out: string[] = [];
  let line: Piece[] = [];
  const end = () => { const text = inline(line, address).trim(); if (text) out.push(text); line = []; };
  for (const piece of pieces(node)) {
    if (typeof piece === "string" || INLINE.has(piece.type)) { line.push(piece); continue; }
    end();
    const { type, props } = piece;
    if (/^h[1-6]$/.test(type)) out.push(`${"#".repeat(Number(type[1]))} ${inline(pieces(props.children), address)}`);
    else if (type === "summary") out.push(`### ${inline(pieces(props.children), address)}`);
    else if (type === "img") out.push(props.alt as string);
    else if (type === "pre") out.push(`\`\`\`\n${words(props.children)}\n\`\`\``);
    else if (type === "ul" || type === "ol") out.push(pieces(props.children).map((item, index) => `${type === "ol" ? `${index + 1}.` : "-"} ${blocks((item as ReactElement<Props>).props.children, address).join(" ")}`).join("\n"));
    else if (type === "table") out.push(table(props.children, address));
    else out.push(...blocks(props.children, address));
  }
  end();
  return out;
}

function inline(line: Piece[], address: string): string {
  let out = "";
  line.forEach((piece, index) => {
    // Two elements side by side are set apart by the stylesheet on the page.
    if (typeof piece !== "string" && index && typeof line[index - 1] !== "string") out += " ";
    out += typeof piece === "string" ? piece : mark(piece, address);
  });
  return out.replace(/\s+/g, " ");
}

function mark({ type, props }: ReactElement<Props, string>, address: string): string {
  const inside = pieces(props.children);
  if (type === "a") {
    // A whole card can be one link. Its title is the link, and its text follows. A card ends in the name of the page it leads to, which the link says already.
    const href = new URL(props.href as string, address).href;
    const card = inside.filter((piece) => typeof piece !== "string" && piece.type !== "em");
    return card.length > 1 ? `[${words(card[0])}](${href}): ${card.slice(1).map(words).join(" ")}` : `[${inline(inside, address).trim()}](${href})`;
  }
  const text = inline(inside, address);
  if (type === "code") return `\`${text}\``;
  return type === "strong" || type === "b" ? `**${text}**` : text;
}

const words = (node: ReactNode): string => pieces(node).map((piece) => typeof piece === "string" ? piece : words(piece.props.children)).join("");

function table(children: ReactNode, address: string): string {
  const [head, body] = pieces(children).map((part) => pieces((part as ReactElement<Props>).props.children)
    .map((row) => `| ${pieces((row as ReactElement<Props>).props.children).map((cell) => inline(pieces((cell as ReactElement<Props>).props.children), address)).join(" | ")} |`));
  return [head![0], head![0]!.replace(/[^|]+/g, " --- "), ...body!].join("\n");
}
