const ANSWER_WITHIN_MS = 1_500;

interface DraftWindow {
  isDestroyed(): boolean;
  webContents: { executeJavaScript(code: string): Promise<unknown> };
}

/**
 * Whether an unsent draft or a stashed prompt mentions a file. Both live in the
 * window's own storage, so the window is asked. Without a clear answer this
 * throws, and the caller keeps the file.
 */
export async function usedByDraft(window: DraftWindow | undefined, token: string): Promise<boolean> {
  if (!window || window.isDestroyed()) throw new Error("No window could be asked about unsent drafts.");
  let timer: NodeJS.Timeout | undefined;
  try {
    const answer = await Promise.race([
      window.webContents.executeJavaScript(`Object.values(localStorage).some((value) => value.includes(${JSON.stringify(token)}))`),
      new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error("The window did not answer about unsent drafts.")), ANSWER_WITHIN_MS); }),
    ]);
    if (typeof answer !== "boolean") throw new Error("The window did not answer about unsent drafts.");
    return answer;
  } finally {
    clearTimeout(timer);
  }
}
