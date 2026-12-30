import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { splitQuotes, type QuotedPart } from "@capsule/shared";
import { useOpened } from "../../lib/opened";
import { quoteLines } from "../../lib/quote";
import { XIcon } from "../shell/icons";
import "./quotes.css";

/**
 * Taking a quote out of a message being written: with its ×, or with ⌫ when
 * nothing is before the cursor, where a held key stops at the words. ⌘Z right
 * after puts it back. `scope` is the conversation the message is for.
 */
export function useQuoteRemoval(message: string, write: (message: string) => void, scope?: string) {
  const taken = useRef<{ from: string; to: string }>(undefined);
  useEffect(() => { if (taken.current?.to !== message) taken.current = undefined; }, [message]);
  useEffect(() => () => { taken.current = undefined; }, [scope]);
  const remove = (head: string) => {
    const to = head + splitQuotes(message).text;
    taken.current = { from: message, to };
    write(to);
  };
  /** True when the key was for a quote. */
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
    const { selectionStart, selectionEnd } = event.currentTarget;
    const { quotes } = splitQuotes(message);
    if (taken.current && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "z") write(taken.current.from);
    else if (event.key === "Backspace" && !event.repeat && !event.nativeEvent.isComposing && quotes.length && selectionStart === 0 && selectionEnd === 0) remove(quotes.slice(0, -1).map((quote) => quote.raw).join(""));
    else return false;
    event.preventDefault();
    return true;
  };
  return { remove, onKey };
}

/** Two lines of what was quoted. It opens only when there is more than that to read. */
function Quote({ quote, openKey, removeLabel, onRemove }: { quote: QuotedPart; openKey?: string; removeLabel: string; onRemove?: () => void }) {
  const [open, setOpen] = useOpened(openKey);
  const [more, setMore] = useState(false);
  const words = useRef<HTMLSpanElement>(null);
  const lines = useMemo(() => quoteLines(quote.text), [quote.text]);
  useLayoutEffect(() => {
    const node = words.current;
    if (!node || open) return undefined;
    const measure = () => setMore(node.scrollHeight > node.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [open, more, lines]);
  // Find asks a fold to open when its selected match is in the hidden part.
  const folded = more && !open;
  useEffect(() => {
    const node = words.current;
    const reveal = () => setOpen(true);
    node?.addEventListener("beforematch", reveal);
    return () => node?.removeEventListener("beforematch", reveal);
  }, [folded, setOpen]);
  const shown = open ? lines : lines.filter((line) => line.trim());
  const draw = (some: string[]) => some.map((line, index) => <Fragment key={index}>{line}<br /></Fragment>);
  // Lines past the fold are there to be found, and do not make the block wider than what shows.
  const text = <span ref={words} data-thread-find-fold={folded ? "" : undefined}>{draw(shown.slice(0, 2))}{shown.length > 2 ? <span>{draw(shown.slice(2))}</span> : null}</span>;
  return <div className="quote-block" data-open={open || undefined}>
    {more || open
      ? <button type="button" className="quote-block-words" dir="auto" aria-expanded={open} title={open ? "Show less" : "Show the whole quote"} onClick={() => setOpen(!open)}>{text}</button>
      : <div className="quote-block-words" dir="auto">{text}</div>}
    {quote.comment ? <p dir="auto">{quote.comment}</p> : null}
    {onRemove ? <button type="button" className="icon-btn quote-block-remove" title="Remove quote" aria-label={removeLabel} onClick={onRemove}><XIcon size={12} /></button> : null}
  </div>;
}

/**
 * The quoted parts of a message, above the words typed under them. `onChange`
 * gets what is left when one is removed; a sent message has its id instead.
 */
export function Quotes({ quotes, messageId, onChange }: { quotes: readonly QuotedPart[]; messageId?: string; onChange?: (head: string) => void }) {
  if (!quotes.length) return null;
  return <div className="quote-blocks" role="group" aria-label={quotes.length === 1 ? "Quote" : `${quotes.length} quotes`}>
    {quotes.map((quote, index) => <Quote key={`${quotes.slice(0, index).filter((item) => item.raw === quote.raw).length}:${quote.raw}`} quote={quote}
      openKey={messageId && `quote:${messageId}:${index}`} removeLabel={quotes.length === 1 ? "Remove quote" : `Remove quote ${index + 1}`}
      onRemove={onChange && (() => onChange(quotes.filter((item) => item !== quote).map((item) => item.raw).join("")))} />)}
  </div>;
}
