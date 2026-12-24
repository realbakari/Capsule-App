import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { usedByDraft } from "./draft-references";

afterEach(() => { vi.useRealTimers(); });
const TOKEN = "0b9f2c1e-1111-4222-8333-444455556666";
const windowWith = (localStorage: Record<string, string>) => ({
  isDestroyed: () => false,
  webContents: { executeJavaScript: async (code: string) => runInNewContext(code, { localStorage }) as unknown },
});

it("finds a file in any saved draft or stashed prompt", async () => {
  const draft = JSON.stringify({ prompt: "", attachments: [{ path: `/data/attachments/Pasted image ${TOKEN}.png` }] });
  await expect(usedByDraft(windowWith({ theme: "dark", draft }), TOKEN)).resolves.toBe(true);
  await expect(usedByDraft(windowWith({ theme: "dark" }), TOKEN)).resolves.toBe(false);
});

it("gives no answer, so the file is kept, when the window cannot be asked", async () => {
  await expect(usedByDraft(undefined, TOKEN)).rejects.toThrow("No window");
  await expect(usedByDraft({ ...windowWith({}), isDestroyed: () => true }, TOKEN)).rejects.toThrow("No window");
  vi.useFakeTimers();
  const hung = usedByDraft({ isDestroyed: () => false, webContents: { executeJavaScript: () => new Promise(() => undefined) } }, TOKEN);
  const refused = expect(hung).rejects.toThrow("did not answer");
  await vi.advanceTimersByTimeAsync(2_000);
  await refused;
});
