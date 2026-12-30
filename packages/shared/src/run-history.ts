import { readQuotes } from "./quotes.js";
import type { Run } from "./types.js";

export interface RunHistoryCursor { createdAt: string; id: string }
export interface RunHistoryQuery {
  sessionId?: string;
  projectId?: string;
  before?: RunHistoryCursor;
  limit?: number;
}
export interface RunHistoryPage { runs: Run[]; hasMore: boolean; before?: RunHistoryCursor }

/** A prompt's start, for a list. One that opens with long quotes starts at the words under them. */
export function promptStart(prompt: string): string {
  return ((prompt.length > 512 && readQuotes(prompt).text) || prompt).slice(0, 512);
}

/** History and sidebar rows need identity/status, never complete answer bodies. */
export function summarizeRun(run: Run): Run {
  const { result, ...summary } = run;
  return { ...summary, prompt: promptStart(run.prompt), hasResult: run.hasResult ?? Boolean(result?.trim()) };
}
