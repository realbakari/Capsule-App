/** Lines added and removed, drawn as "+12 −3" and read out in words. Nothing when no line changed, as with a picture. */
export function LineCounts({ added = 0, removed = 0 }: { added?: number; removed?: number }) {
  if (!added && !removed) return null;
  return (
    <span className="line-counts">
      <span className="sr-only">{added} lines added, {removed} removed</span>
      <span aria-hidden><span className="line-counts-added">+{added.toLocaleString("en")}</span> <span className="line-counts-removed">−{removed.toLocaleString("en")}</span></span>
    </span>
  );
}
