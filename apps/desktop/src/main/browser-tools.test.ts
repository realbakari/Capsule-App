import { describe, expect, it, vi } from "vitest";

import { EventEmitter } from "node:events";
import {
  browserInteract,
  browserNavigate,
  browserPress,
  browserScreenshot,
  browserSnapshot,
  boundedBrowserSnapshot,
  browserStatus,
  noBrowser,
  readNavigableUrl,
  watchPageMessages,
  type BrowserTarget,
} from "./browser-tools";

const noPage: BrowserTarget = { contents: () => undefined };

function page(overrides: Record<string, unknown> = {}): BrowserTarget {
  let attached = false;
  const contents = {
    debugger: { attach: () => { attached = true; }, detach: () => { attached = false; }, isAttached: () => attached,
      sendCommand: vi.fn(async () => ({})), on: vi.fn(), removeListener: vi.fn() },
    getURL: () => "https://example.com/a",
    getTitle: () => "Example",
    isLoading: () => false, isLoadingMainFrame: () => false,
    on: vi.fn(), removeListener: vi.fn(),
    loadURL: async () => undefined,
    executeJavaScriptInIsolatedWorld: async () => ({
      url: "https://example.com/a",
      title: "Example",
      text: "Hello",
      elements: [{ ref: 1, tag: "a", label: "Next" }],
    }),
    ...overrides,
  };
  return { contents: () => contents as never };
}

describe("what an agent may open", () => {
  it("refuses a file URL", () => {
    /*
     * A tool that opens whatever URL the model produces is a way to read the
     * disk — and the string may itself have come off a web page.
     */
    expect(readNavigableUrl("file:///Users/someone/.ssh/id_rsa").url).toBeUndefined();
    expect(readNavigableUrl("file:///etc/passwd").detail).toMatch(/http and https only/i);
  });

  it("refuses schemes that are not the web", () => {
    for (const url of ["capsule://open", "javascript:alert(1)", "data:text/html,<b>x"]) {
      expect(readNavigableUrl(url).url).toBeUndefined();
    }
  });

  it("accepts ordinary web addresses", () => {
    expect(readNavigableUrl("https://example.com").url).toBe("https://example.com/");
    expect(readNavigableUrl("http://localhost:3000/x").url).toBe("http://localhost:3000/x");
  });

  it("says what to pass when given nothing usable", () => {
    expect(readNavigableUrl("").detail).toMatch(/example\.com/);
    expect(readNavigableUrl("not a url").detail).toMatch(/scheme/i);
    expect(readNavigableUrl(42).detail).toMatch(/Pass a url/);
  });
});

describe("with no page open", () => {
  it("opens the desktop guest before navigating instead of a recovery loop", async () => {
    const loadURL = vi.fn();
    const target = page({ loadURL, getURL: () => "https://example.com/redirected" });
    const open = vi.fn(async () => target.contents());
    const result = await browserNavigate({ contents: () => undefined, open }, "https://example.com/a");
    expect(open).toHaveBeenCalledWith("https://example.com/a");
    expect(result.ok).toBe(true);
    expect(loadURL).not.toHaveBeenCalled();
    expect(result.data).toEqual({ url: "https://example.com/redirected" });
    await browserNavigate({ contents: () => undefined, open }, "file:///private.txt");
    expect(open).toHaveBeenCalledTimes(1);
    const failed = await browserNavigate({ contents: () => undefined, open: async () => { throw new Error("Panel not ready"); } }, "https://example.com");
    expect(failed.ok).toBe(false);
    expect(failed.detail).toContain("Panel not ready");
  });
  it("says so, and says what to do about it", async () => {
    // "false" teaches an agent nothing; this tells it which call comes first.
    for (const result of [await browserStatus(noPage), await browserSnapshot(noPage)]) {
      expect(result.ok).toBe(false);
      expect(result.detail).toMatch(/browser_navigate/);
    }
    expect(noBrowser().detail).toMatch(/No browser page is open/);
  });

  it("still refuses a bad URL before complaining about the missing page", async () => {
    // The URL is wrong whether or not a page is open, and saying so is more
    // useful than "open a browser first" for a call that would never work.
    const result = await browserNavigate(noPage, "file:///etc/passwd");
    expect(result.detail).toMatch(/http and https only/i);
  });
});

describe("reading the page", () => {
  it.each([["ArrowUp", "ArrowUp"], ["ArrowDown", "ArrowDown"], ["ArrowLeft", "ArrowLeft"], ["ArrowRight", "ArrowRight"], ["Space", " "], ["Enter", "Enter"]])("dispatches %s as DOM key %s", async (key, domKey) => {
    const target = page();
    const transport = target.contents()!.debugger;
    const result = await browserPress(target, { snapshotId: "fixture", ref: 1, key });
    expect(result.ok).toBe(true);
    expect(transport.sendCommand).toHaveBeenNthCalledWith(1, "Input.dispatchKeyEvent", expect.objectContaining({ type: "keyDown", key: domKey }));
    expect(transport.sendCommand).toHaveBeenNthCalledWith(2, "Input.dispatchKeyEvent", expect.objectContaining({ type: "keyUp", key: domKey }));
    expect(transport.isAttached()).toBe(false);
  });
  it("does not send a key to a replacement guest after focusing", async () => {
    const sendInputEvent = vi.fn();
    const replacement = page({ sendInputEvent }).contents();
    let current = page({ executeJavaScriptInIsolatedWorld: async () => { current = replacement; }, sendInputEvent }).contents();
    const result = await browserPress({ contents: () => current }, { snapshotId: "test", ref: 1, key: "Enter" });
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("page changed");
    expect(sendInputEvent).not.toHaveBeenCalled();
  });
  it("says which frames it could not read", async () => {
    const answer = { snapshotId: "a", url: "http://localhost/", title: "Pay", text: "", elements: [], framesNotRead: ["https://checkout.example.test", 7] };
    const result = await browserSnapshot(page({ executeJavaScriptInIsolatedWorld: vi.fn(async () => answer) }));
    expect(result.detail).toMatch(/2 frames were not read: https:\/\/checkout\.example\.test.*browser_screenshot/);
    expect((result.data as { framesNotRead: string[] }).framesNotRead).toEqual(["https://checkout.example.test", ""]);
  });

  it("executes snapshots in a private page world", async () => {
    const execute = vi.fn(async () => ({ text: "Page", elements: [] }));
    const result = await browserSnapshot(page({ executeJavaScriptInIsolatedWorld: execute }));
    expect(result.ok).toBe(true);
    expect(execute).toHaveBeenCalledWith(999, [expect.objectContaining({ code: expect.stringContaining("__capsuleSnapshot") })]);
  });
  it("bounds long links, titles and aggregate multibyte content", () => {
    const huge = "界".repeat(700_000);
    const bounded = boundedBrowserSnapshot({ title: huge, url: huge, text: huge, elements: Array.from({ length: 400 }, () => ({ href: huge, label: huge })) });
    expect(Buffer.byteLength(JSON.stringify(bounded))).toBeLessThanOrEqual(96_000);
    expect(bounded.truncated).toBe(true);
  });
  it("clears its watchdog when the page has answered", async () => {
    vi.useFakeTimers();
    try { await browserSnapshot(page()); expect(vi.getTimerCount()).toBe(0); }
    finally { vi.useRealTimers(); }
  });
  it("reports what is on screen", async () => {
    const result = await browserStatus(page());
    expect(result.ok).toBe(true);
    expect(result.detail).toContain("https://example.com/a");
  });

  it("returns text and the things that can be clicked", async () => {
    const result = await browserSnapshot(page());
    expect(result.ok).toBe(true);
    expect((result.data as { elements: unknown[] }).elements).toHaveLength(1);
    expect(result.detail).toMatch(/1 interactive elements/);
  });

  it("hands back a page that refused to answer, rather than hanging the turn", async () => {
    const result = await browserSnapshot(
      page({ executeJavaScriptInIsolatedWorld: async () => { throw new Error("detached"); } }),
    );
    expect(result.ok).toBe(false);
    expect(result.detail).toMatch(/detached/);
  });

  it("treats a failed load as the page's answer, not a broken tool", async () => {
    const result = await browserNavigate(
      page({ loadURL: async () => { throw new Error("ERR_CONNECTION_REFUSED"); } }),
      "https://example.com",
    );
    expect(result.ok).toBe(false);
    expect(result.detail).toMatch(/ERR_CONNECTION_REFUSED/);
  });
});

describe("while the page shows a message", () => {
  /** A page that runs nothing until its message is answered, as a real one does. */
  function blocking() {
    const events = new EventEmitter();
    let release: () => void = () => undefined;
    let blocked = Promise.resolve();
    const execute = vi.fn(async () => { await blocked; return { text: "Page", elements: [] }; });
    const target = page({ on: events.on.bind(events), executeJavaScriptInIsolatedWorld: execute, loadURL: vi.fn(async () => { await blocked; }), capturePage: vi.fn(async () => { await blocked; }) });
    const contents = target.contents()!;
    watchPageMessages(contents);
    return { target, contents, execute, events, answer: () => release(),
      show: (dialogType: string) => { blocked = new Promise((resolve) => { release = resolve; }); events.emit("-run-dialog", { dialogType, messageText: "Sure?" }, vi.fn()); } };
  }
  const timed = async (work: () => Promise<void>) => { vi.useFakeTimers(); try { await work(); } finally { vi.useRealTimers(); } };

  it("answers at once, with the kind, instead of after the time limit", () => timed(async () => {
    const fixture = blocking();
    fixture.show("confirm");
    const waiting = browserSnapshot(fixture.target);
    await vi.advanceTimersByTimeAsync(150);
    for (const result of [await waiting, await browserSnapshot(fixture.target)]) {
      expect(result.ok).toBe(false);
      expect(result.detail).toMatch(/showing a confirm message that waits for the person/);
    }
    expect((await browserStatus(fixture.target)).detail).toMatch(/Showing Example at .*showing a confirm message/);
  }));

  it("sends nothing the page would run after the person answers, and does not leave the page", () => timed(async () => {
    const fixture = blocking();
    fixture.show("alert");
    await vi.advanceTimersByTimeAsync(150);
    fixture.execute.mockClear();
    await expect(browserInteract(fixture.target, { snapshotId: "a", ref: 1, action: "click" })).rejects.toThrow(/showing an alert/);
    expect((await browserPress(fixture.target, { snapshotId: "a", ref: 1, key: "Enter" })).detail).toMatch(/showing an alert/);
    await expect(browserScreenshot(fixture.target)).rejects.toThrow(/showing an alert/);
    expect((await browserNavigate(fixture.target, "https://example.com/next")).detail).toMatch(/showing an alert/);
    expect(fixture.execute).not.toHaveBeenCalled();
    expect(fixture.contents.loadURL).not.toHaveBeenCalled();
  }));

  it("works again once the message is answered, and never mentions one that was gone at once", () => timed(async () => {
    const fixture = blocking();
    fixture.show("alert");
    await vi.advanceTimersByTimeAsync(150);
    fixture.answer();
    await vi.advanceTimersByTimeAsync(0);
    expect((await browserSnapshot(fixture.target)).ok).toBe(true);
    fixture.show("prompt");
    const waiting = browserSnapshot(fixture.target);
    fixture.answer();
    await vi.advanceTimersByTimeAsync(150);
    expect((await waiting).ok).toBe(true);
    expect((await browserSnapshot(fixture.target)).ok).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  }));

  it("says a page that shows one while loading has not finished", () => timed(async () => {
    const fixture = blocking();
    vi.mocked(fixture.contents.loadURL).mockReturnValue(new Promise(() => undefined));
    const opening = browserNavigate(fixture.target, "https://example.com/next");
    fixture.show("alert");
    await vi.advanceTimersByTimeAsync(150);
    expect(await opening).toMatchObject({ ok: false, detail: expect.stringMatching(/next has not finished loading: The page is showing an alert/) });
  }));

  it("does not guess about a message when a page is only slow", () => timed(async () => {
    const slow = browserSnapshot(page({ executeJavaScriptInIsolatedWorld: () => new Promise(() => undefined) }));
    await vi.advanceTimersByTimeAsync(10_001);
    expect((await slow).detail).toMatch(/did not answer in time/);
    expect((await slow).detail).not.toMatch(/message/);
  }));
});
