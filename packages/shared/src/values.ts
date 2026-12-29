/** Readers for values that arrive unchecked, from a file, an agent or IPC. index.ts exports the three that read a record, and withoutApostrophes. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const record = (value: unknown): Record<string, unknown> => isRecord(value) ? value : {};

export const maybeRecord = (value: unknown): Record<string, unknown> | undefined => isRecord(value) ? value : undefined;

/** `value` when it is one of `allowed`, otherwise `fallback`. */
export function pick<T extends string>(value: string | undefined, allowed: readonly T[], fallback: T): T {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** A string of at most `max` characters, as it came. */
export function boundedText(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.length <= max ? value : undefined;
}

/** Without apostrophes, straight or curly, so "don't" stays one word in a branch or folder name. */
export const withoutApostrophes = (text: string): string => text.replace(/['\u2018\u2019]/g, "");

export function isDisplayPath(value: unknown): value is string {
  /* eslint-disable-next-line no-control-regex -- Reject paths with display controls. */
  return typeof value === "string" && value.length > 0 && value.length <= 512 && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value);
}
