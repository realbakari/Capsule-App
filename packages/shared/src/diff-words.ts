/** A stretch of a line, by character offsets. */
export interface TextRange {
  start: number;
  end: number;
}

const TOKENS = /[\p{L}\p{M}\p{N}_$]+|\s+|[^\p{L}\p{M}\p{N}_$\s]/gu;
/** Past this many comparisons the middle of a line counts as changed whole. */
const MAX_CELLS = 60_000;
/** Lines sharing less than this were replaced, not edited, and marking most of both says nothing. */
const MIN_SHARED = 0.5;

/**
 * The words that differ between a line and the line that replaced it. Empty
 * on both sides when the two have too little in common to be one edited line.
 */
export function changedWords(before: string, after: string): { before: TextRange[]; after: TextRange[] } {
  const none = { before: [], after: [] };
  if (!before || !after || before === after) return none;
  const old = before.match(TOKENS) ?? [], now = after.match(TOKENS) ?? [];
  let head = 0;
  while (head < old.length && head < now.length && old[head] === now[head]) head += 1;
  let tail = 0;
  while (tail < old.length - head && tail < now.length - head && old[old.length - 1 - tail] === now[now.length - 1 - tail]) tail += 1;
  const oldKept = old.map((_, index) => index < head || index >= old.length - tail);
  const nowKept = now.map((_, index) => index < head || index >= now.length - tail);
  const rows = old.length - head - tail, columns = now.length - head - tail;
  if (rows * columns <= MAX_CELLS) {
    // The longest run of words both middles hold in order.
    const width = columns + 1;
    const longest = new Uint32Array((rows + 1) * width);
    for (let row = rows - 1; row >= 0; row -= 1) for (let column = columns - 1; column >= 0; column -= 1) {
      longest[row * width + column] = old[head + row] === now[head + column]
        ? longest[(row + 1) * width + column + 1]! + 1
        : Math.max(longest[(row + 1) * width + column]!, longest[row * width + column + 1]!);
    }
    for (let row = 0, column = 0; row < rows && column < columns;) {
      if (old[head + row] === now[head + column]) { oldKept[head + row] = nowKept[head + column] = true; row += 1; column += 1; }
      else if (longest[(row + 1) * width + column]! >= longest[row * width + column + 1]!) row += 1;
      else column += 1;
    }
  }
  const size = (tokens: string[], kept?: boolean[]) => tokens.reduce((sum, token, index) => sum + (/\s/.test(token) || (kept && !kept[index]) ? 0 : token.length), 0);
  if (2 * size(old, oldKept) < MIN_SHARED * (size(old) + size(now))) return none;
  return { before: changedRanges(before, old, oldKept), after: changedRanges(after, now, nowKept) };
}

/** What may sit between two changed words that read as one change: space, or one mark such as the point in 0.2. */
const JOINS = /^\s*[^\p{L}\p{M}\p{N}_$\s]?\s*$/u;

function changedRanges(line: string, tokens: string[], kept: boolean[]): TextRange[] {
  const ranges: TextRange[] = [];
  let at = 0;
  tokens.forEach((token, index) => {
    const end = at + token.length;
    if (!kept[index]) {
      const last = ranges[ranges.length - 1];
      if (last && JOINS.test(line.slice(last.end, at))) last.end = end;
      else ranges.push({ start: at, end });
    }
    at = end;
  });
  // The space around a changed word is not what changed, unless space is all there is.
  return ranges.map(({ start, end }) => {
    const text = line.slice(start, end), words = text.trim();
    if (!words) return { start, end };
    const from = start + text.indexOf(words);
    return { start: from, end: from + words.length };
  });
}
