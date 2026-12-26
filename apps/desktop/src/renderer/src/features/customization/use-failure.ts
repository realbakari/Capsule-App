import { useState } from "react";
import { formatUserError } from "../../lib/errors";

/** Runs a change and keeps what went wrong, in words, until the next one starts. */
export function useFailure(): [string | undefined, (work: () => Promise<unknown>) => void] {
  const [failure, setFailure] = useState<string>();
  return [failure, (work) => {
    setFailure(undefined);
    void work().catch((caught: unknown) => setFailure(formatUserError(caught)));
  }];
}
