import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { avatarsFor } from "./avatars.js";

const HOUR = 3_600_000;
const picture = () => new Response(new Uint8Array([1]), { headers: { "content-type": "image/png" } });
const loaded = "data:image/png;base64,AQ==";
const ask = vi.fn<() => Promise<Response>>();

beforeEach(() => { vi.useFakeTimers(); ask.mockReset(); vi.stubGlobal("fetch", ask); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

it("asks again soon after a failure that may pass, but not on every open", async () => {
  for (const [login, fail] of [["offline", () => Promise.reject(new Error("offline"))], ["limited", async () => new Response("", { status: 429 })]] as const) {
    ask.mockReset();
    ask.mockImplementationOnce(fail).mockImplementation(async () => picture());
    expect(await avatarsFor([login])).toEqual({});
    expect(await avatarsFor([login])).toEqual({});
    expect(ask).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(2 * 60_000);
    expect(await avatarsFor([login])).toEqual({ [login]: loaded });
  }
});

it("keeps a picture, and the answer that there is none, for a day", async () => {
  ask.mockImplementationOnce(async () => picture()).mockImplementationOnce(async () => new Response("", { status: 404 }));
  expect(await avatarsFor(["octocat"])).toEqual({ octocat: loaded });
  expect(await avatarsFor(["nobody"])).toEqual({});
  vi.advanceTimersByTime(23 * HOUR);
  expect(await avatarsFor(["octocat", "nobody"])).toEqual({ octocat: loaded });
  expect(ask).toHaveBeenCalledTimes(2);
});
