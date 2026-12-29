import { cellsToMarkdown, tableCells } from "./table-text";

/*
 * A selection as the words that were written. What is drawn leaves things out:
 * a file chip shows a name for a path, list markers are not text, and a code
 * block or link loses what says so. Emphasis is left out, so a copied sentence
 * reads as the sentence.
 */

/** Controls and drawn marks, which nobody selected on purpose. */
const SKIPPED = ".msg-code-bar, .msg-code-more, .md-table-copy, .md-media-button, .sr-only, .md-task-mark, svg, style, script, [aria-hidden=true]";
const BLOCK = /^(?:P|DIV|SECTION|ARTICLE|ASIDE|FIGURE|DETAILS|SUMMARY|BLOCKQUOTE|UL|OL|LI|PRE|TABLE|HR|H[1-6])$/;

const elementOf = (node: Node): Element | null => node instanceof Element ? node : node.parentElement;

/** The node's selected text: all of it, or the part between the ends. */
function clipped(node: Text, range: Range): string {
  const from = node === range.startContainer ? range.startOffset : 0;
  return node.data.slice(from, node === range.endContainer ? range.endOffset : undefined);
}

/** Whether any of the node is selected, `lists` in it included or not. A drag past the end of a line reaches the next block and takes none of its text. */
function picks(node: Node, range: Range, lists = true): boolean {
  if (!range.intersectsNode(node) || (!lists && /^[UO]L$/.test(node.nodeName))) return false;
  if (node instanceof Element && node.matches(SKIPPED) && !node.closest(".md-math")) return false;
  if (node instanceof Text) return Boolean(clipped(node, range).trim());
  if (node.textContent?.trim()) return Array.from(node.childNodes).some((child) => picks(child, range, lists));
  // One with no words of its own, such as a row of empty cells, is taken whole or not at all.
  return range.comparePoint(node, 0) === 0 && range.comparePoint(node, node.childNodes.length) === 0;
}

const mathSource = (node: Element) => node.querySelector("annotation")?.textContent?.trim();

function inline(node: Node, range: Range): string {
  if (!range.intersectsNode(node)) return "";
  if (node instanceof Element && node.matches(".md-math, .file-chip") && !picks(node, range)) return "";
  if (node instanceof Text) return clipped(node, range);
  if (!(node instanceof Element)) return "";
  // A formula's drawn half is hidden from readers and its source is not, so it is read first.
  if (node.matches(".md-math")) { const tex = mathSource(node); if (tex) return node.matches(".md-math--block") ? `$$\n${tex}\n$$` : `$${tex}$`; }
  if (node.matches(SKIPPED)) return "";
  if (node.nodeName === "BR") return "\n";
  if (node.nodeName === "IMG") return node.getAttribute("alt") ?? "";
  if (node.matches(".file-chip")) return node.getAttribute("title") ?? "";
  const words = Array.from(node.childNodes, (child) => inline(child, range)).join("");
  const target = node.nodeName === "A" ? node.getAttribute("href") : node.matches(".md-file-link") ? node.getAttribute("title") : undefined;
  return target && words.trim() && target !== words.trim() ? `[${words}](${target})` : words;
}

const indent = (text: string, by: string) => text.split("\n").map((line, index) => index && line ? by + line : line).join("\n");
const quoted = (text: string) => text && text.split("\n").map((line) => line ? `> ${line}` : ">").join("\n");

function fence(pre: Element, range: Range): string {
  const text = inline(pre, range).replace(/\n$/, "");
  if (!text.trim()) return "";
  const marks = "`".repeat(Math.max(3, ...Array.from(text.matchAll(/`+/g), ([run]) => run.length + 1)));
  const language = pre.parentElement?.dataset.fence ?? pre.parentElement?.querySelector(".msg-code-lang")?.textContent?.trim() ?? "";
  return `${marks}${language}\n${text}\n${marks}`;
}

function list(node: Element, range: Range): string {
  const start = Number(node.getAttribute("start") ?? 1);
  return Array.from(node.children).map((item, index) => {
    if (!range.intersectsNode(item)) return "";
    const task = item.querySelector(":scope > .md-task-mark")?.getAttribute("aria-label");
    const marker = `${node.nodeName === "OL" ? `${start + index}.` : "-"} `;
    const text = blocks(item, range, "\n");
    // With only the list under a line picked, that line's own mark and box are not part of it.
    if (!picks(item, range, false)) return text;
    return text ? `${marker}${task ? task === "Completed" ? "[x] " : "[ ] " : ""}${indent(text, " ".repeat(marker.length))}` : "";
  }).filter(Boolean).join("\n");
}

/** The blocks inside a node, each as Markdown, with loose text between them as a block of its own. */
function blocks(node: Element, range: Range, between = "\n\n"): string {
  const parts: string[] = [];
  let loose = "";
  const settle = () => { if (loose.trim()) parts.push(loose.trim()); loose = ""; };
  for (const child of Array.from(node.childNodes)) {
    if (!range.intersectsNode(child)) continue;
    const holdsBlocks = child instanceof Element && !child.matches(SKIPPED) && !child.matches(".md-math, .file-chip") && (BLOCK.test(child.nodeName) || Array.from(child.children).some((item) => BLOCK.test(item.nodeName)));
    if (!holdsBlocks) { loose += inline(child, range); continue; }
    settle();
    const text = block(child, range);
    if (text.trim()) parts.push(text);
  }
  settle();
  return parts.join(between);
}

function block(node: Element, range: Range): string {
  switch (node.nodeName) {
    case "P": return inline(node, range).trim();
    case "HR": return "---";
    case "PRE": return fence(node, range);
    case "UL": case "OL": return list(node, range);
    case "BLOCKQUOTE": return quoted(blocks(node, range));
    case "TABLE": {
      const rows = tableCells(node as HTMLTableElement, "markdown").filter((_, index) => picks((node as HTMLTableElement).rows[index]!, range));
      return cellsToMarkdown(rows);
    }
    case "ASIDE": return node.matches(".md-alert") ? quoted(blocks(node, range)) : blocks(node, range);
  }
  const level = /^H([1-6])$/.exec(node.nodeName)?.[1];
  // A reply's headings are drawn two levels down, under the page's own.
  if (level) {
    const words = inline(node, range).trim();
    return words && !node.matches(".md-h-bold") ? `${"#".repeat(Math.max(1, Number(level) - 2))} ${words}` : words;
  }
  return blocks(node, range);
}

/** What a range inside one message says, or nothing when it is only code or only plain words, which copy as they are. */
export function writtenText(range: Range): string | undefined {
  const root = elementOf(range.commonAncestorContainer);
  if (!root || root.closest("pre")) return undefined;
  const chip = root.closest(".file-chip");
  if (chip) return chip.getAttribute("title") ?? undefined;
  const formula = root.closest(".md-math");
  if (formula) return inline(formula, range);
  if (root.closest("p, h1, h2, h3, h4, h5, h6, td, th, a, summary")) return Array.from(root.childNodes, (child) => inline(child, range)).join("");
  return /^(?:UL|OL|TABLE|BLOCKQUOTE)$/.test(root.nodeName) || root.closest("table")
    ? block(root.closest("table") ?? root, range) : blocks(root, range);
}

/** The same range for an app that takes formatting, without the drawn controls and with whole paths. */
export function writtenHtml(range: Range): string {
  const holder = document.createElement("div");
  const root = elementOf(range.commonAncestorContainer);
  const wrapper = root && /^(?:UL|OL|TABLE|TBODY|TR)$/.test(root.nodeName) ? root : undefined;
  const inside = wrapper ? holder.appendChild(document.createElement(wrapper.nodeName)) : holder;
  inside.append(range.cloneContents());
  // What the ends only touch is cloned as an empty block.
  for (const empty of Array.from(holder.querySelectorAll("h1, h2, h3, h4, h5, h6, p, li, pre, blockquote, .md-math"))) if (!empty.textContent?.trim() && !empty.querySelector("img, hr")) empty.remove();
  for (const chip of Array.from(holder.querySelectorAll(".file-chip"))) chip.textContent = chip.getAttribute("title");
  for (const formula of Array.from(holder.querySelectorAll(".md-math"))) formula.textContent = mathSource(formula) ?? "";
  for (const drawn of Array.from(holder.querySelectorAll(SKIPPED))) drawn.remove();
  for (const item of Array.from(holder.querySelectorAll("*"))) for (const { name } of Array.from(item.attributes)) if (!/^(?:href|start|alt|colspan|rowspan)$/.test(name)) item.removeAttribute(name);
  return holder.innerHTML;
}

/** The selection when both ends are inside one message of `root`. */
export function messageRange(root: HTMLElement): Range | undefined {
  const selection = document.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return undefined;
  const range = selection.getRangeAt(0);
  const body = elementOf(range.commonAncestorContainer)?.closest(".msg .body");
  return body && root.contains(body) ? range : undefined;
}
