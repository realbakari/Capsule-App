/** Codes a write to a closed terminal, or to a full disk behind a redirect, fails with. Nobody is left to read it. */
const LOST_OUTPUT = new Set(["EPIPE", "EIO", "ENOSPC", "EDQUOT"]);

interface OutputStream {
  on(event: "error", listener: (error: NodeJS.ErrnoException) => void): unknown;
}

/**
 * Started from a terminal that has since closed, the next console line fails,
 * and with nothing listening that surfaces as an error dialog over the app.
 */
export function ignoreLostOutput(streams: readonly OutputStream[] = [process.stdout, process.stderr]): void {
  for (const stream of streams) {
    stream.on("error", (error) => {
      if (!LOST_OUTPUT.has(error.code ?? "")) throw error;
    });
  }
}
