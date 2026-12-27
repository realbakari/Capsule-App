import { memo, startTransition, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { MAX_FILE_HIGHLIGHT_CHARS, highlightLines, highlightsLater } from "../../lib/highlight";

/** Lines drawn together. Those out of view are skipped by the browser but stay in the page, so find and copy see the whole file. */
const CHUNK = 200;

/**
 * Highlighted text with a line-number gutter. The numbers are drawn by CSS
 * from `data-line`, so the element's text is still exactly the file's text:
 * a selection, a copy and any offset read from the DOM never pick them up.
 * A long file shows as plain text at once and is coloured when there is time;
 * `onColoured` says the text nodes were replaced.
 */
export function CodeLines({ text, language, target, onColoured }: { text: string; language?: string; target?: number; onColoured?: () => void }) {
  const waits = useMemo(() => highlightsLater(text, language), [text, language]);
  const [coloured, setColoured] = useState<{ text: string; language?: string; lines: ReactNode[] }>();
  const drawn = useMemo(() => waits ? text.split("\n") : highlightLines(text, language), [waits, text, language]);
  const lines = waits && coloured?.text === text && coloured.language === language ? coloured.lines : drawn;
  useEffect(() => {
    if (!waits) return undefined;
    const task = requestIdleCallback(() => {
      const next = highlightLines(text, language, MAX_FILE_HIGHLIGHT_CHARS);
      startTransition(() => setColoured({ text, language, lines: next }));
    }, { timeout: 500 });
    return () => cancelIdleCallback(task);
  }, [waits, text, language]);
  useEffect(() => { if (waits && lines !== drawn) onColoured?.(); /* The lines are what changed. */ }, [lines]);
  // A final newline ends the last line rather than starting an empty one.
  const shown = lines.length > 1 && text.endsWith("\n") ? lines.length - 1 : lines.length;
  const chunks = useMemo(() => Array.from({ length: Math.ceil(shown / CHUNK) }, (_, index) => lines.slice(index * CHUNK, Math.min(shown, (index + 1) * CHUNK))), [lines, shown]);
  return (
    <span className="code-lines" data-long={chunks.length > 1 ? "" : undefined} style={{ "--line-digits": String(shown).length } as CSSProperties}>
      {chunks.map((chunk, index) => {
        const first = index * CHUNK + 1;
        return <CodeChunk key={first} lines={chunk} first={first} ends={index < chunks.length - 1 || shown < lines.length}
          target={target && target >= first && target < first + CHUNK ? target : undefined} />;
      })}
    </span>
  );
}

/** `ends`: a newline follows the last line too. */
const CodeChunk = memo(function CodeChunk({ lines, first, ends, target }: { lines: ReactNode[]; first: number; ends: boolean; target?: number }) {
  return (
    <span className="code-chunk" style={{ "--chunk-lines": lines.length } as CSSProperties}>
      {lines.map((line, index) => (
        <span key={index} className="code-line" data-line={first + index} data-target={first + index === target ? "" : undefined}>
          {line}
          {ends || index < lines.length - 1 ? "\n" : null}
        </span>
      ))}
    </span>
  );
});
