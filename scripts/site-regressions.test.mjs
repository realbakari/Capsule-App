import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { buildPages } from "./build-site.mjs";
import { runElectron } from "./run-regressions.mjs";

let directory;
beforeAll(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), "capsule-site-test-"));
  await buildPages(path.join(directory, "site"));
}, 30_000);
afterAll(() => rm(directory, { recursive: true, force: true }));

/** Each part opens the built pages in a browser of its own. */
it.concurrent.each(["home", "scenes", "pages"])("serves the public website: %s", { timeout: 100_000 }, async (part) => {
  const result = await runElectron(directory, [
    // As the macOS build machines are set, so a pass here means a pass there.
    "--force-prefers-reduced-motion",
    path.resolve("scripts/site-regressions.cjs"), `--site-root=${path.join(directory, "site")}`, `--part=${part}`,
  ], 90_000, part);
  expect(result.code, result.output).toBe(0);
  expect(result.output).toContain(`Site regressions passed: ${part}`);
});

it("tells search engines about every page once, at the address the site is served from", async () => {
  const read = (file) => readFile(path.join(directory, "site", file), "utf8");
  const listed = [...(await read("sitemap.xml")).matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, address]) => address);
  expect(new Set(listed).size).toBe(listed.length);
  const pages = await Promise.all(listed.map(async (address) => ({ address, html: await read(path.join(new URL(address).pathname, "index.html")) })));
  const heads = pages.map(({ html }) => ({ title: /<title>([^<]+)</.exec(html)?.[1], description: /name="description" content="([^"]+)"/.exec(html)?.[1] }));
  for (const [index, { address, html }] of pages.entries()) {
    expect(address).toMatch(/^https:\/\/www\.cpcl\.dev\//);
    expect(html).toContain(`<link rel="canonical" href="${address}"/>`);
    expect(html.match(/<h1[ >]/g), address).toHaveLength(1);
    expect(heads[index].description?.length, address).toBeLessThanOrEqual(170);
    // A result cuts a longer title off.
    expect(heads[index].title.replace(/ · Capsule$/, "").length, address).toBeLessThanOrEqual(60);
    for (const [, facts] of html.matchAll(/<script type="application\/ld\+json">(.+?)<\/script>/g)) expect(JSON.parse(facts)["@context"]).toBe("https://schema.org");
  }
  expect(new Set(heads.map(({ title }) => title)).size).toBe(heads.length);
  expect(new Set(heads.map(({ description }) => description)).size).toBe(heads.length);
  // Google is on the home page alone, and allowed there: a script the page's own policy blocks fails without a word.
  const home = pages.find(({ address }) => new URL(address).pathname === "/").html;
  expect(home).toMatch(/<meta name="google-site-verification" content="[\w-]{43}"\/>/);
  const policy = /http-equiv="Content-Security-Policy" content="([^"]+)"/i.exec(home)[1].replaceAll("&#x27;", "'");
  const inline = [...home.matchAll(/<script>(.+?)<\/script>/g)].map(([, script]) => script);
  expect(inline).toHaveLength(2);
  for (const script of inline) expect(policy).toContain(`'sha256-${createHash("sha256").update(script).digest("base64")}'`);
  expect(policy).toMatch(/script-src [^;]*https:\/\/www\.googletagmanager\.com/);
  for (const { address, html } of pages) if (html !== home) expect(html, address).not.toMatch(/<script[^>]+src="https:|googletagmanager\.com\/gtm/);
  // A picture shared from the site is there, and is the size its page says it is.
  for (const { address, html } of pages) {
    const picture = await readFile(path.join(directory, "site", new URL(/property="og:image" content="([^"]+)"/.exec(html)[1]).pathname));
    expect([picture.readUInt32BE(16), picture.readUInt32BE(20)], address).toEqual([1200, 630]);
    for (const [image, source] of html.matchAll(/<img [^>]*?src="([^"]+)"[^>]*>/g)) {
      expect(image, address).toMatch(/ alt="[^"]{40,}"/);
      expect((await readFile(path.join(directory, "site", source))).length, source).toBeGreaterThan(1_000);
    }
  }
  // The host answers only the addresses it is told about, so a page it was not told about is a 404 there and nowhere else.
  const hosted = JSON.parse(await readFile("apps/desktop/vercel.json", "utf8")).rewrites.map(({ source }) => new RegExp(`^${source.replace(/:\w+\(/g, "(")}$`));
  expect(listed.map((address) => new URL(address).pathname).filter((address) => address !== "/" && !hosted.some((source) => source.test(address)))).toEqual([]);
  expect(await read("404.html")).toContain('name="robots" content="noindex"');
});

it("links only to pages and sections that exist", async () => {
  const root = path.join(directory, "site");
  const file = (address) => path.join(root, address, "index.html");
  const listed = [...(await readFile(path.join(root, "sitemap.xml"), "utf8")).matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, address]) => new URL(address).pathname);
  const pages = new Map(await Promise.all(listed.map(async (address) => [address, await readFile(file(address), "utf8")])));
  const broken = [];
  for (const [from, html] of pages) for (const [, href] of html.matchAll(/<a [^>]*?href="([^"]+)"/g)) {
    const link = new URL(href.replaceAll("&amp;", "&"), `https://www.cpcl.dev${from}`);
    if (link.origin !== "https://www.cpcl.dev" || link.pathname === "/app") continue;
    const page = pages.get(link.pathname);
    if (!page || (link.hash && !page.includes(`id="${decodeURIComponent(link.hash.slice(1))}"`))) broken.push(`${from} -> ${href}`);
  }
  expect(broken).toEqual([]);
});
