/** Readers for values that arrive unchecked, from a file, an agent or IPC. Internal: index.ts does not export them. */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const record = (value: unknown): Record<string, unknown> => isRecord(value) ? value : {};

/** A string of at most `max` characters, as it came. */
export function boundedText(value: unknown, max: number): string | undefined {
  return typeof value === "string" && value.length <= max ? value : undefined;
}

export function isDisplayPath(value: unknown): value is string {
  /* eslint-disable-next-line no-control-regex -- Reject paths with display controls. */
  return typeof value === "string" && value.length > 0 && value.length <= 512 && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/u.test(value);
}
