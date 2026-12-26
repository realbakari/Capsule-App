/*
 * Markdown written for GitHub carries HTML that Capsule's renderer does not
 * speak. A pull-request body arrives with bot metadata in comments and the odd
 * inline tag; printed literally, a review comment opens with
 * `<!-- macroscope-meta: {"kind":"approvability"} -->` and closes with a raw
 * `<sup>` — plumbing the reader was never meant to see.
 */

/** Drop HTML comments, including the multi-line ones bots leave behind. */
export function stripHtmlComments(text: string): string {
  return text.replace(/<!--[\s\S]*?-->/g, "").replace(/\n{3,}/g, "\n\n");
}
