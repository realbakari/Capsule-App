import { useEffect, useRef } from "react";

/** Fixed-size pages keep even an explicitly expanded file bounded. */
export const DIFF_PAGE_ROWS = 160;
/** How many files a diff starts with, and how many more each time its end comes near. */
export const DIFF_PAGE_FILES = 10;

/** The end of a list that is not all there yet. It brings the rest as it is scrolled near, or when pressed. */
export function MoreFiles({ shown, total, onMore }: { shown: number; total: number; onMore: (shown: number) => void }) {
  const end = useRef<HTMLButtonElement>(null);
  const more = useRef(onMore);
  more.current = onMore;
  useEffect(() => {
    if (!end.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) more.current(shown + DIFF_PAGE_FILES);
    }, { scrollMargin: "800px" } as IntersectionObserverInit);
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [shown, total]);
  if (shown >= total) return null;
  return <button ref={end} type="button" className="chip diff-more-files" onClick={() => more.current(shown + DIFF_PAGE_FILES)}>Show more ({total - shown} left)</button>;
}

export function DiffPager({ page, pages, onChange, label }: {
  page: number; pages: number; onChange: (page: number) => void; label: string;
}) {
  if (pages <= 1) return null;
  return <nav className="diff-pager" aria-label={label}>
    <span className="faint">{label}</span>
    <button type="button" className="chip" disabled={page === 0} onClick={() => onChange(page - 1)}>Previous</button>
    <label>Page <input aria-label={`${label} page`} type="number" min={1} max={pages} value={page + 1}
      onChange={(event) => { const value = Number(event.target.value); if (Number.isInteger(value) && value >= 1 && value <= pages) onChange(value - 1); }} /> of {pages}</label>
    <button type="button" className="chip" disabled={page + 1 >= pages} onClick={() => onChange(page + 1)}>Next</button>
  </nav>;
}
