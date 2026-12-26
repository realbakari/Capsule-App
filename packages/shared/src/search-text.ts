/**
 * How Capsule compares words a person types with text it holds: case and
 * accents do not matter, words may come in any order, and "quotes" keep a
 * phrase together. The sidebar, the palette and message search share it, so
 * the same words find the same conversation everywhere.
 */

/**
 * Text with case and accents folded away. Marks that change a letter in other
 * scripts are kept. Curly quotes and apostrophes read as straight ones, since
 * a phone or a document types the curly kind by itself.
 */
export function foldText(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC").toLowerCase()
    .replace(/[\u2018-\u201b]/g, "'").replace(/[\u201c-\u201f]/g, '"');
}

const MAX_TERMS = 12;

/** The folded words and quoted phrases of a query, each once. An unfinished quote is a phrase in the making. */
export function searchTerms(query: string): string[] {
  const terms: string[] = [];
  for (const match of query.replace(/[\u201c-\u201f]/g, '"').matchAll(/"([^"]*)"?|([^\s"]+)/g)) {
    const term = foldText(match[1] ?? match[2] ?? "").replace(/\s+/g, " ").trim();
    if (term && !terms.includes(term)) terms.push(term);
  }
  return terms.slice(0, MAX_TERMS);
}

/** Whether every term is somewhere in the text. No terms match anything. */
export function matchesTerms(text: string, terms: readonly string[]): boolean {
  if (!terms.length) return true;
  const folded = foldText(text);
  return terms.every((term) => folded.includes(term));
}

/** Where a folded term sits in the original text, whose accents may take more characters than the folded ones. */
export function findTerm(text: string, term: string): { start: number; end: number } | undefined {
  const folded = foldText(text);
  const at = folded.indexOf(term);
  if (at < 0 || !term) return undefined;
  if (folded.length === text.length) return { start: at, end: at + term.length };
  let position = 0;
  let start: number | undefined;
  let offset = 0;
  // A letter and the marks after it fold as one.
  for (const [piece] of text.matchAll(/[^\u0300-\u036f][\u0300-\u036f]*|[\u0300-\u036f]+/gu)) {
    const length = foldText(piece).length;
    if (start === undefined && position + length > at) start = offset;
    position += length;
    offset += piece.length;
    if (start !== undefined && position >= at + term.length) return { start, end: offset };
  }
  return start === undefined ? undefined : { start, end: text.length };
}
