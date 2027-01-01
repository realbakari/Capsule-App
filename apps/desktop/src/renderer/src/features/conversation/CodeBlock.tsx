import { memo, useEffect, useRef, useState } from "react";
import { useOpened } from "../../lib/opened";
import "./message-tools.css";
import { highlight } from "../../lib/highlight";
import { fenceText, terminalCommandFrom } from "../../lib/shell-command";
import { CopyButton } from "./CopyButton";
import { HtmlPreviewButton } from "./HtmlPreview";

/** Past this a block is folded, so one long file does not push the rest of the reply off screen. */
const FOLD_LINES = 40;
/** A block of only shorter lines fits the narrowest column people use, so it is never measured. */
const SHORT_LINE = 48;

/** Whether the longest line is wider than the block it is in, so Wrap has something to do. */
function useTooWide(longest: string, block: React.RefObject<HTMLPreElement | null>): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const node = block.current;
    if (!node || longest.length <= SHORT_LINE) { setWide(false); return undefined; }
    const pen = document.createElement("canvas").getContext("2d");
    const measure = () => {
      const style = getComputedStyle(node);
      if (!pen) return;
      pen.font = `${style.fontSize} ${style.fontFamily}`;
      setWide(pen.measureText(longest.replaceAll("\t", "        ")).width > node.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [block, longest]);
  return wide;
}

// Unchanged fences retain their DOM and copy state as later text arrives.
export const CodeBlock = memo(function CodeBlock({ code, language, file, info, closed = true, onTypeCommand }: {
  code: string;
  language?: string;
  /** The file this is, shown in place of the language. */
  file?: string;
  /** The fence's first line as it was written, for a copy. */
  info?: string;
  closed?: boolean;
  /** Types a command into a fresh terminal for the person to run. Absent where there is no terminal. */
  onTypeCommand?: (command: string) => void;
}) {
  const html = /^html?$/i.test(language ?? "");
  const text = fenceText(code);
  const [wrap, setWrap] = useState(true);
  const rows = text.split("\n");
  const lines = rows.length;
  const block = useRef<HTMLPreElement>(null);
  const wide = useTooWide(rows.reduce((longest, row) => row.length > longest.length ? row : longest, ""), block);
  /* Code still being written stays open: folding is for reading back. */
  const foldable = closed && lines > FOLD_LINES;
  const [open, setOpen] = useOpened(foldable ? `code:${text.length}:${text.slice(0, 80)}` : undefined);
  const command = onTypeCommand ? terminalCommandFrom(code, language, closed) : undefined;
  return (
    <div className="msg-code-wrap" dir="ltr" data-folded={foldable && !open ? "true" : undefined} data-fence={info}>
      <div className="msg-code-bar">
        <span className="msg-code-lang" title={file}>{file ?? (language || "text")}</span>
        <span className="md-diagram-tools">
          {html && code.trim() && <HtmlPreviewButton html={code} />}
          {command && <button type="button" className="md-media-button" title="Type this command into a new terminal. Press Return there to run it."
            onClick={() => onTypeCommand?.(command)}>Type in terminal</button>}
          {wide && <button type="button" className="md-media-button" aria-pressed={wrap} title={wrap ? "Show long lines unwrapped" : "Wrap long lines"}
            onClick={() => setWrap((value) => !value)}>Wrap</button>}
          <CopyButton text={text} label="Copy code" />
        </span>
      </div>
      <pre ref={block} className="msg-code" dir="ltr" data-wrap={wrap ? undefined : "false"} tabIndex={0} aria-label={`${file || language || "Plain text"} code`}>
        {highlight(text, language)}
      </pre>
      {foldable && <button type="button" className="msg-code-more" aria-expanded={open} onClick={() => setOpen((value) => !value)}>{open ? "Show less" : `Show all ${lines} lines`}</button>}
    </div>
  );
});
