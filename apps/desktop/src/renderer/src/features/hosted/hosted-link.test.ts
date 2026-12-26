import { readFileSync } from "node:fs";
import { REMOTE_PROTOCOL } from "../../../../../../../packages/remote/src/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HOSTED_PROTOCOL, isHostedPage, isPublicSite, networkDenied, ownPage, reachable, readHostedFragment, readHostedSession, readPastedLink, refusesThisComputer, saveHostedSession, takeHostedLink,
} from "./hosted-link";

const TOKEN = "AbC123_def-456";
afterEach(() => { vi.unstubAllGlobals(); });

describe("a link for the web app", () => {
  it("names the computer and its one-time token", () => {
    expect(readHostedFragment(`#pair=${TOKEN}&host=http://127.0.0.1:51101`)).toEqual({ token: TOKEN, origin: "http://127.0.0.1:51101" });
    expect(readHostedFragment(`#pair=${TOKEN}&host=https%3A%2F%2Fcapsule.example`)).toEqual({ token: TOKEN, origin: "https://capsule.example" });
  });

  it("is refused without an address that could be somebody's computer", () => {
    for (const host of ["", "capsule.example", "ftp://capsule.example", "https://user:secret@capsule.example", "https://capsule.example/path", "https://capsule.example/?a=1", "https://www.cpcl.dev", "javascript:alert(1)"]) {
      expect(readHostedFragment(`#pair=${TOKEN}&host=${host}`), host).toBeUndefined();
    }
    expect(readHostedFragment(`#pair=${TOKEN}`)).toBeUndefined();
    expect(readHostedFragment("#pair=<script>&host=https://capsule.example")).toBeUndefined();
  });

  it("may be pasted as either link Capsule makes", () => {
    const link = { token: TOKEN, origin: "http://127.0.0.1:51101" };
    expect(readPastedLink(` https://www.cpcl.dev/app#pair=${TOKEN}&host=http://127.0.0.1:51101 `)).toEqual(link);
    expect(readPastedLink(`http://127.0.0.1:51101/#pair=${TOKEN}`)).toEqual(link);
    expect(readPastedLink("capsule://pair?token=x")).toEqual({ problem: expect.stringContaining("mobile app") });
    expect(readPastedLink("http://127.0.0.1:51101/#share=x")).toEqual({ problem: expect.stringContaining("shares one conversation") });
    for (const text of ["hello", `https://www.cpcl.dev/app#pair=${TOKEN}`, "http://127.0.0.1:51101/"]) expect(readPastedLink(text)).toEqual({ problem: expect.stringContaining("not a pairing link") });
  });

  it("leaves the address at once, and asks nothing of the network", () => {
    const fetch = vi.fn(); const socket = vi.fn(); const replaceState = vi.fn();
    vi.stubGlobal("fetch", fetch); vi.stubGlobal("WebSocket", socket);
    vi.stubGlobal("history", { replaceState });
    vi.stubGlobal("window", { location: { hash: `#pair=${TOKEN}&host=https://capsule.example`, pathname: "/app" } });
    expect(takeHostedLink()).toEqual({ found: true, link: { token: TOKEN, origin: "https://capsule.example" } });
    expect(replaceState).toHaveBeenCalledWith(null, "", "/app");
    vi.stubGlobal("window", { location: { hash: "#pair=broken", pathname: "/app" } });
    expect(takeHostedLink()).toEqual({ found: true });
    expect(replaceState).toHaveBeenCalledTimes(2);
    expect(fetch).not.toHaveBeenCalled(); expect(socket).not.toHaveBeenCalled();
  });
});

it("knows which addresses a secure page may connect to", () => {
  expect(["https://capsule.example", "http://127.0.0.1:5000", "http://localhost:5000"].map(reachable)).toEqual([true, true, true]);
  expect(["http://192.168.1.5:5000", "http://my-mac.local:5000", "http://127.0.0.1.example:5000"].map(reachable)).toEqual([false, false, false]);
  expect(ownPage("http://192.168.1.5:5000", TOKEN)).toBe(`http://192.168.1.5:5000/#pair=${TOKEN}`);
  expect(ownPage("https://capsule.example")).toBe("https://capsule.example/");
});

it("knows which browsers refuse this computer's own address", () => {
  const safari = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15";
  const chromeOnPhone = "Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/159.0 Mobile/15E148 Safari/604.1";
  const chrome = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36";
  const firefox = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:150.0) Gecko/20100101 Firefox/150.0";
  expect([safari, chromeOnPhone, chrome, firefox].map((agent) => refusesThisComputer("http://127.0.0.1:5000", agent))).toEqual([true, true, false, false]);
  expect(refusesThisComputer("https://capsule.example", safari)).toBe(false);
});

it("says the network was refused only when the browser says so", async () => {
  const query = vi.fn(async ({ name }: { name: string }) => { if (name !== "loopback-network") throw new TypeError("unknown name"); return { state: "denied" }; });
  vi.stubGlobal("navigator", { permissions: { query } });
  expect(await networkDenied("http://127.0.0.1:5000")).toBe(true);
  expect(await networkDenied("https://capsule.example")).toBe(false);
  vi.stubGlobal("navigator", {});
  expect(await networkDenied("http://127.0.0.1:5000")).toBe(false);
});

it("keeps a session with its address, and drops one it could not use", () => {
  const store = new Map<string, string>();
  vi.stubGlobal("sessionStorage", { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) });
  expect(readHostedSession()).toBeUndefined();
  saveHostedSession({ token: "secret", origin: "https://capsule.example" });
  expect(readHostedSession()).toEqual({ token: "secret", origin: "https://capsule.example" });
  for (const saved of ["raw-token", '{"token":"secret"}', '{"token":"secret","origin":"http://192.168.1.5"}', '{"token":"secret","origin":"https://www.cpcl.dev"}']) {
    store.set([...store.keys()][0]!, saved);
    expect(readHostedSession(), saved).toBeUndefined();
  }
});

describe("which page may read a link", () => {
  const marked = { querySelector: () => ({}) } as never;
  const plain = { querySelector: () => null } as never;
  it("is /app as the site builds it, not the same path on a computer", () => {
    expect([isHostedPage(marked, "/app"), isHostedPage(marked, "/app/")]).toEqual([true, true]);
    expect([isHostedPage(plain, "/app"), isHostedPage(marked, "/"), isHostedPage(marked, "/docs/app"), isHostedPage(marked, "/application")]).toEqual([false, false, false, false]);
  });

  it("is no other page of the website, and still every page of a computer", () => {
    for (const site of ["cpcl.dev", "www.cpcl.dev", "capsule-app-desktop-git-main.vercel.app"]) expect(isPublicSite(site), site).toBe(true);
    for (const own of ["127.0.0.1", "192.168.1.5", "my-mac.local", "capsule.example", "notcpcl.dev"]) expect(isPublicSite(own), own).toBe(false);
  });

  it("is decided before the entry reads any token", () => {
    // The entry runs on import, so its order is read rather than run. The built page is checked in the browser.
    const entry = readFileSync(new URL("../../main.tsx", import.meta.url), "utf8");
    const at = (text: string) => { const index = entry.indexOf(text); expect(index, text).toBeGreaterThan(0); return index; };
    expect(at("takeHostedLink()")).toBeLessThan(at("applyStoredTheme(window.capsule"));
    expect(at("!hosted && !isPublicSite()")).toBeLessThan(at("resolveRemoteToken()."));
    expect(entry).toContain("ownPage ? readShareToken");
    expect(entry).toContain("!ownPage || shareToken ? undefined :");
  });
});

it("speaks the protocol the computer speaks", () => {
  expect(HOSTED_PROTOCOL).toBe(REMOTE_PROTOCOL);
});
