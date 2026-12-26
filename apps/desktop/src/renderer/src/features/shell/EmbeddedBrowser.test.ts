import { describe, expect, it } from "vitest";
import { describeLoadFailure, mergeBrowserRecent, normalizedBrowserUrl, parseBrowserRecents, removeBrowserRecent } from "./EmbeddedBrowser";

describe("normalizedBrowserUrl", () => {
  it("adds HTTP to local addresses", () => {
    expect(normalizedBrowserUrl("localhost:5173")).toBe("http://localhost:5173/");
  });

  it("keeps HTTP and HTTPS URLs", () => {
    expect(normalizedBrowserUrl("https://example.com/path")).toBe("https://example.com/path");
  });
  it("defaults public hosts to HTTPS and rejects credential-bearing addresses", () => {
    expect(normalizedBrowserUrl("example.com/a")).toBe("https://example.com/a");
    expect(normalizedBrowserUrl("127.0.0.1:3000")).toBe("http://127.0.0.1:3000/");
    expect(normalizedBrowserUrl("https://person:secret@example.com")).toBe("");
  });

  it("turns a bare word into a web search, but keeps hosts with a dot or a port", () => {
    expect(normalizedBrowserUrl("vitest")).toBe("https://www.google.com/search?q=vitest");
    expect(normalizedBrowserUrl("devbox:3000/app")).toBe("https://devbox:3000/app");
    expect(normalizedBrowserUrl("localhost")).toBe("http://localhost/");
    expect(normalizedBrowserUrl("example.com")).toBe("https://example.com/");
  });

  it("turns multi-word input into a web search", () => {
    expect(normalizedBrowserUrl("react server components")).toBe(
      "https://www.google.com/search?q=react%20server%20components",
    );
  });

  it("searches for words that start with a colon-ended one, such as a pasted error", () => {
    expect(normalizedBrowserUrl("error: module not found")).toBe("https://www.google.com/search?q=error%3A%20module%20not%20found");
    expect(normalizedBrowserUrl("site:github.com react hooks")).toBe("https://www.google.com/search?q=site%3Agithub.com%20react%20hooks");
    // A path on this computer is refused, never sent to a search engine.
    expect(normalizedBrowserUrl("file:///Users/me/my notes.html")).toBe("");
    expect(normalizedBrowserUrl("C:\\work\\my notes.html")).toBe("");
    expect(normalizedBrowserUrl("javascript:alert('a b')")).toBe("");
  });

  it("rejects non-web protocols and invalid addresses", () => {
    expect(normalizedBrowserUrl("javascript:alert(1)")).toBe("");
    expect(normalizedBrowserUrl("file:///tmp/index.html")).toBe("");
    expect(normalizedBrowserUrl("http://[invalid")).toBe("");
  });
});

describe("browser recents", () => {
  it("ignores malformed storage", () => {
    expect(parseBrowserRecents("not json")).toEqual([]);
    expect(parseBrowserRecents('{"url":"https://example.com"}')).toEqual([]);
  });
  it("discards unsafe history entries and bounds labels before rendering", () => {
    const entries = ["not-url", "javascript:alert(1)", "file:///private", "https://person:secret@example.com"].map((url) => ({ url, title: "x".repeat(3000), lastUsedAt: "2026-01-01" }));
    const saved = parseBrowserRecents(JSON.stringify(entries));
    expect(saved).toHaveLength(1);
    expect(saved[0]?.url).toBe("https://example.com/");
    expect(saved[0]?.title).toHaveLength(512);
  });

  it("moves a revisited URL to the front without duplicating it", () => {
    const first = { url: "http://localhost:3000/", title: "First", lastUsedAt: "2026-01-01T00:00:00.000Z" };
    const second = { url: "http://localhost:5173/", title: "Second", lastUsedAt: "2026-01-02T00:00:00.000Z" };
    const revisited = { ...first, title: "Updated", lastUsedAt: "2026-01-03T00:00:00.000Z" };
    expect(mergeBrowserRecent([second, first], revisited)).toEqual([revisited, second]);
  });

  it("forgets one address and keeps the rest in order", () => {
    const a = { url: "http://localhost:3000/", title: "A", lastUsedAt: "2026-01-01T00:00:00.000Z" };
    const b = { url: "http://localhost:5173/", title: "B", lastUsedAt: "2026-01-02T00:00:00.000Z" };
    const c = { url: "https://example.com/", title: "C", lastUsedAt: "2026-01-03T00:00:00.000Z" };
    expect(removeBrowserRecent([c, b, a], b.url)).toEqual([c, a]);
    expect(removeBrowserRecent([a], "https://not-there.test/")).toEqual([a]);
  });
});

describe("describeLoadFailure", () => {
  it("says why a page did not load in plain words, naming the host", () => {
    expect(describeLoadFailure("ERR_CONNECTION_REFUSED", "http://localhost:3000/app")).toBe("Could not open localhost:3000: nothing is answering there. Check that the server is running.");
    expect(describeLoadFailure("ERR_NAME_NOT_RESOLVED", "https://nope.invalid/")).toBe("Could not open nope.invalid: that address could not be found.");
    expect(describeLoadFailure("ERR_CERT_AUTHORITY_INVALID", "https://self.test/")).toBe("Could not open self.test: its security certificate is not trusted.");
  });

  it("keeps an unknown code for searching, and copes with no code at all", () => {
    expect(describeLoadFailure("ERR_HTTP2_PROTOCOL_ERROR", "https://example.com/")).toBe("Could not open example.com (ERR_HTTP2_PROTOCOL_ERROR).");
    expect(describeLoadFailure(undefined, "https://example.com/")).toBe("Could not open example.com.");
    expect(describeLoadFailure("", "")).toBe("Could not open the page.");
  });
});
