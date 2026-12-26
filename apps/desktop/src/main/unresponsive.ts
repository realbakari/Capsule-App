/** Long enough that a heavy render or a debugger pause passes unnoticed. */
const WAIT_MS = 10_000;

/** Asks once about a window that has stopped answering, and takes the question back if it recovers first. */
export class UnresponsiveWatch {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private question: AbortController | undefined;

  constructor(
    /** Resolves true to reload; the signal closes the question. */
    private readonly ask: (signal: AbortSignal) => Promise<boolean>,
    private readonly reload: () => void,
    private readonly wait = WAIT_MS,
  ) {}

  stopped(): void {
    if (this.timer || this.question) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      const question = new AbortController();
      this.question = question;
      this.ask(question.signal).then((reload) => {
        if (this.question !== question) return;
        this.question = undefined;
        if (reload) this.reload();
        // Kept waiting and still stuck: ask again after another wait.
        else this.stopped();
      }, () => { if (this.question === question) this.question = undefined; });
    }, this.wait);
  }

  /** It answers again, or it is gone. */
  settled(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    const question = this.question;
    this.question = undefined;
    question?.abort();
  }
}
