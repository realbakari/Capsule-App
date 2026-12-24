import type { FoundSecret } from "@capsule/shared";

/** What the notice says, without ever repeating any part of the value. */
export function secretWarning(found: readonly FoundSecret[], place?: string): string | undefined {
  if (!found.length) return undefined;
  if (place) return `${found.length === 1 ? `This looks like ${found[0]!.label}` : `This has ${found.length} things that look like keys`}. Anyone who can read ${place} will see ${found.length === 1 ? "it" : "them"}.`;
  return found.length === 1
    ? `This looks like ${found[0]!.label}. The agent will see it and it stays in this conversation.`
    : `This has ${found.length} things that look like keys. The agent will see them and they stay in this conversation.`;
}
