import { cloneElement, Fragment, isValidElement, type ReactNode } from "react";
import type { TextRange } from "@capsule/shared";
import { createLowlight } from "lowlight";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import dart from "highlight.js/lib/languages/dart";
import diff from "highlight.js/lib/languages/diff";
import dockerfile from "highlight.js/lib/languages/dockerfile";
import elixir from "highlight.js/lib/languages/elixir";
import go from "highlight.js/lib/languages/go";
import graphql from "highlight.js/lib/languages/graphql";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import kotlin from "highlight.js/lib/languages/kotlin";
import lua from "highlight.js/lib/languages/lua";
import makefile from "highlight.js/lib/languages/makefile";
import markdown from "highlight.js/lib/languages/markdown";
import objectivec from "highlight.js/lib/languages/objectivec";
import php from "highlight.js/lib/languages/php";
import powershell from "highlight.js/lib/languages/powershell";
import python from "highlight.js/lib/languages/python";
import r from "highlight.js/lib/languages/r";
import ruby from "highlight.js/lib/languages/ruby";
import rust from "highlight.js/lib/languages/rust";
import scala from "highlight.js/lib/languages/scala";
import scss from "highlight.js/lib/languages/scss";
import sql from "highlight.js/lib/languages/sql";
import swift from "highlight.js/lib/languages/swift";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";

// Explicit languages keep the bundle and work bounded. Never guess a language
// by running every grammar over arbitrary agent output.
const highlighter = createLowlight({
  bash, c, cpp, csharp, css, dart, diff, dockerfile, elixir, go, graphql,
  ini, java, javascript, json, kotlin, lua, makefile, markdown, objectivec, php, powershell,
  python, r, ruby, rust, scala, scss, sql, swift, typescript, xml, yaml,
});
highlighter.registerAlias({ javascript: ["jsx"], typescript: ["tsx"], bash: ["shell", "zsh"] });
/** For a reply, which is read again as it is written, and for a diff. */
const MAX_HIGHLIGHT_CHARS = 20_000;
/** For one open file, coloured once after its text is on screen. */
export const MAX_FILE_HIGHLIGHT_CHARS = 400_000;
const CACHE_LIMIT = 24;
const cache = new Map<string, ReactNode>();
type HighlightNode = ReturnType<typeof highlighter.highlight>["children"][number];

const TOKEN_CLASSES: Record<string, string> = {
  "hljs-keyword": "tok-kw", "hljs-literal": "tok-kw",
  "hljs-string": "tok-str", "hljs-regexp": "tok-str",
  "hljs-comment": "tok-com", "hljs-quote": "tok-com",
  "hljs-number": "tok-num", "hljs-symbol": "tok-num",
  "hljs-title": "tok-title", "hljs-section": "tok-title", "hljs-code": "tok-str", "hljs-link": "tok-str", "hljs-built_in": "tok-title",
  "hljs-type": "tok-type", "hljs-name": "tok-type", "hljs-selector-tag": "tok-type",
  "hljs-attr": "tok-attr", "hljs-attribute": "tok-attr", "hljs-selector-id": "tok-attr", "hljs-selector-class": "tok-attr",
  "hljs-addition": "tok-add", "hljs-deletion": "tok-del",
};

/** Only text and our own spans reach React; highlighted HTML is never injected. */
function renderTokens(nodes: HighlightNode[], depth = 0): ReactNode[] {
  return nodes.map((node, index) => {
    if (node.type === "text") return node.value;
    if (node.type !== "element") return null;
    const scopes = Array.isArray(node.properties.className) ? node.properties.className : [];
    const className = scopes.map((scope) => TOKEN_CLASSES[String(scope)]).filter(Boolean).join(" ") || undefined;
    // Grammars produce shallow spans. Avoid adding arbitrary DOM depth if a
    // future grammar emits excessive nesting; the underlying text stays intact.
    const children = renderTokens(node.children, depth + 1);
    return depth < 32 && className
      ? <span className={className} key={index}>{children}</span>
      : <Fragment key={index}>{children}</Fragment>;
  });
}

export function highlight(code: string, language?: string): ReactNode {
  const lang = language?.toLowerCase();
  if (!lang || code.length > MAX_HIGHLIGHT_CHARS || !highlighter.registered(lang)) return code;
  const key = `${lang}\u0000${code}`;
  const hit = cache.get(key);
  if (hit !== undefined) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  let result: ReactNode;
  try { result = renderTokens(highlighter.highlight(lang, code).children); }
  catch { result = code; }
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(key, result);
  return result;
}

/** The same code with some stretches of its text wrapped in a class. Ranges are in order and do not overlap. */
export function markRanges(code: ReactNode, ranges: readonly TextRange[], className: string): ReactNode {
  let at = 0, next = 0;
  const walk = (node: ReactNode): ReactNode => {
    if (Array.isArray(node)) return node.map(walk);
    if (isValidElement<{ children?: ReactNode }>(node)) return cloneElement(node, undefined, walk(node.props.children));
    if (typeof node !== "string") return node;
    const start = at, end = at + node.length;
    const pieces: ReactNode[] = [];
    while (at < end) {
      while (next < ranges.length && ranges[next]!.end <= at) next += 1;
      const range = ranges[next];
      const marked = range !== undefined && range.start <= at;
      const stop = Math.min(end, range ? marked ? range.end : range.start : end);
      const text = node.slice(at - start, stop - start);
      pieces.push(marked ? <span className={className} key={at}>{text}</span> : text);
      at = stop;
    }
    return pieces.length === 1 ? pieces[0] : pieces;
  };
  return walk(code);
}

/** Whether an open file is coloured after it shows: past the limit for replies, and not one long generated line. */
export function highlightsLater(code: string, language?: string): boolean {
  return Boolean(language && highlighter.registered(language.toLowerCase())) && code.length > MAX_HIGHLIGHT_CHARS && code.length <= MAX_FILE_HIGHLIGHT_CHARS
    && !/[^\n]{5000}/.test(code);
}

/**
 * The same tokens, one entry per source line. A token that spans lines, such
 * as a block comment, is cut at each break and keeps its colour on both sides.
 */
export function highlightLines(code: string, language?: string, limit = MAX_HIGHLIGHT_CHARS): ReactNode[] {
  const lang = language?.toLowerCase();
  let tree: HighlightNode[] | undefined;
  if (lang && code.length <= limit && highlighter.registered(lang)) {
    try { tree = highlighter.highlight(lang, code).children; } catch { tree = undefined; }
  }
  if (!tree) return code.split("\n");
  const lines: ReactNode[][] = [[]];
  const walk = (nodes: HighlightNode[], classes: string[]) => {
    for (const node of nodes) {
      if (node.type === "element") {
        const scopes = Array.isArray(node.properties.className) ? node.properties.className : [];
        const className = scopes.map((scope) => TOKEN_CLASSES[String(scope)]).filter(Boolean).join(" ");
        walk(node.children, className && classes.length < 32 ? [...classes, className] : classes);
      } else if (node.type === "text") {
        node.value.split("\n").forEach((piece, index) => {
          if (index > 0) lines.push([]);
          if (!piece) return;
          const line = lines[lines.length - 1]!;
          line.push(classes.reduceRight<ReactNode>((child, className, depth) => (
            <span className={className} key={depth === 0 ? line.length : undefined}>{child}</span>
          ), classes.length ? piece : <Fragment key={line.length}>{piece}</Fragment>));
        });
      }
    }
  };
  walk(tree, []);
  return lines;
}
