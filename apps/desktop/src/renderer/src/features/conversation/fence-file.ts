import { readFileRef } from "./InlineCode";

/** Characters that would draw a name as something it is not. */
const HIDDEN = /[\p{Cc}\p{Cf}]/u;

const asFile = (value: string | undefined): string | undefined =>
  value && !HIDDEN.test(value) && readFileRef(value.replaceAll(" ", "_")) ? value : undefined;

/**
 * The file a fence names in its info line, and the language to color it as.
 * Agents write it as `ts title="src/app.ts"`, `ts src/app.ts`,
 * `ts:src/app.ts`, `12:20:src/app.ts` for some of its lines, or the path alone.
 */
export function fenceFile(info = ""): { file: string; language?: string } | undefined {
  const [first = "", ...rest] = info.trim().split(/\s+/);
  const given = /\s(?:title|file|filename|path)=(?:"([^"]+)"|'([^']+)'|([^\s"'}]+))/i.exec(info);
  const after = asFile((given?.[1] ?? given?.[2] ?? given?.[3])?.trim()) ?? rest.find((word) => !word.includes("=") && asFile(word));
  if (after) return { file: after, language: first };
  const [, language, joined] = /^(?:\d+:\d+:|([\w+#-]+):)(.+)$/.exec(first) ?? [];
  // `Makefile` alone is a language as much as a name.
  const file = asFile(joined) ?? (/[./\\]/.test(first) ? asFile(first) : undefined);
  return file ? { file, language: language ?? /\.(\w+)(?::\d+)*$/.exec(file)?.[1]?.toLowerCase() } : undefined;
}
