/*
 * Keys and passwords pasted into a message by accident. A message goes to an
 * agent and its provider and stays in the conversation's history, so the
 * composer says so before the send. Only shapes that providers reserve for
 * credentials count: a long random string alone is usually a commit or an id.
 */
export interface FoundSecret { start: number; end: number; label: string }

const SHAPES: ReadonlyArray<{ label: string; pattern: RegExp }> = [
  { label: "a private key", pattern: /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----[\s\S]*?(?:-----END (?:[A-Z]+ )*PRIVATE KEY-----|$)/g },
  { label: "a GitHub token", pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{40,})/g },
  { label: "a GitLab token", pattern: /\bglpat-[A-Za-z0-9_-]{20,}/g },
  { label: "an AWS access key", pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
  { label: "a Slack token", pattern: /\bxox[abeoprs]-[A-Za-z0-9-]{20,}/g },
  { label: "a Google API key", pattern: /\bAIza[A-Za-z0-9_-]{35}/g },
  { label: "a Stripe key", pattern: /\b[rs]k_live_[A-Za-z0-9]{20,}/g },
  { label: "an npm token", pattern: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { label: "an API key", pattern: /\bsk-(?=[A-Za-z0-9_-]*\d)(?:[a-z]+[A-Za-z0-9]*-)*[A-Za-z0-9_-]{32,}/g },
];

/** Every credential in the text, in order, never overlapping. */
export function findSecrets(text: string): FoundSecret[] {
  const found: FoundSecret[] = [];
  for (const { label, pattern } of SHAPES) {
    for (const match of text.matchAll(pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      if (!found.some((item) => start < item.end && end > item.start)) found.push({ start, end, label });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

export const HIDDEN_SECRET = "[hidden key]";

export function hideSecrets(text: string): string {
  return findSecrets(text).reduceRight((result, item) => result.slice(0, item.start) + HIDDEN_SECRET + result.slice(item.end), text);
}

/** What the notice says, without ever repeating any part of the value. */
export function secretWarning(found: readonly FoundSecret[]): string | undefined {
  if (!found.length) return undefined;
  return found.length === 1
    ? `This looks like ${found[0]!.label}. The agent will see it and it stays in this conversation.`
    : `This has ${found.length} things that look like keys. The agent will see them and they stay in this conversation.`;
}
