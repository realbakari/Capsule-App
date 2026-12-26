/* What the coding CLIs' own transcripts add up to: counted in core, shown on the usage page. */

export type UsageProvider = "claude" | "codex";

/** A type, not an interface, so it can also be read as a plain map of counts. */
export type TokenTotals = {
  /** Input tokens billed at full rate. */
  input: number;
  /** Input served from cache, billed at a reduced rate. */
  cachedInput: number;
  /** Tokens written into the cache. */
  cacheWrite: number;
  output: number;
  reasoning: number;
};

export interface UsageBucket {
  key: string;
  totals: TokenTotals;
  /** Distinct billed requests, not transcript lines. */
  requests: number;
}

export interface UsageSkipped {
  provider: UsageProvider;
  /** Lines too long to read, or compressed files this runtime cannot open. */
  reason: "oversized-lines" | "compressed-files";
  count: number;
}

export interface UsageSummary {
  /** Bounded provider names only; never disclose transcript paths or contents. */
  unavailableSources?: UsageProvider[];
  /** What was left out of a source that could otherwise be read. Its provider is in `unavailableSources` too. */
  skipped?: UsageSkipped[];
  totals: TokenTotals;
  requests: number;
  sessions: number;
  byDay: UsageBucket[];
  byProvider: UsageBucket[];
  byModel: UsageBucket[];
  /**
   * Keyed by Capsule project id, with "" for work in folders outside every
   * project. Folders themselves are never returned. Absent when the caller did
   * not say how a folder maps to a project, and from an older host.
   */
  byProject?: UsageBucket[];
  /** Bounds of the data actually found, or undefined when there is none. */
  from?: number;
  to?: number;
}
