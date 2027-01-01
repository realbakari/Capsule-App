import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:http";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import missing from "../apps/desktop/api/missing.js";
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
    // A reader that moves by headings loses its place where a level is skipped. A menu has its own, before the title.
    const levels = [...html.replace(/<nav\b.*?<\/nav>/gs, "").matchAll(/<h([1-6])[ >]/g)].map(([, level]) => Number(level));
    expect(levels.filter((level, place) => level > (levels[place - 1] ?? 0) + 1), address).toEqual([]);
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
  const host = JSON.parse(await readFile("apps/desktop/vercel.json", "utf8"));
  const match = ({ source }) => new RegExp(`^${source.replace(/:\w+\(/g, "(")}$`);
  const hosted = host.rewrites.map(match);
  expect(listed.map((address) => new URL(address).pathname).filter((address) => address !== "/" && !hosted.some((source) => source.test(address)))).toEqual([]);
  // Whoever asks for Markdown at a page's own address is sent to its copy. The host reads a rewrite only after it has looked for a file, and every page is one.
  const asked = host.redirects.filter((rule) => rule.has);
  const sent = (address) => { const rule = asked.find((item) => match(item).test(address)); return rule && address.replace(match(rule), rule.destination); };
  for (const { pathname } of listed.map((address) => new URL(address))) expect(sent(pathname)).toBe(pathname === "/" ? "/index.md" : `${pathname}.md`);
  for (const address of ["/app", "/docs/review.md", "/llms.txt"]) expect(sent(address), address).toBeUndefined();
  expect(await read("404.html")).toContain('name="robots" content="noindex"');
  // A cache between the site and a reader keeps the page and its Markdown apart.
  const varies = host.headers.filter(({ headers }) => headers.some(({ key, value }) => key === "Vary" && value === "Accept")).map(match);
  for (const address of ["/", "/index.md", "/docs/review", "/docs/review.md"]) expect(varies.some((source) => source.test(address)), address).toBe(true);
  // Whoever asks for Markdown where there is no page gets the answer in Markdown. It comes last, so no page is lost to it.
  expect(host.rewrites.at(-1)).toEqual({ source: "/(.*)", has: [asked[0].has[0]], destination: "/api/missing" });
});

it("says in Markdown that a page does not exist", async () => {
  const server = createServer(missing);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/docs/no-such-page`);
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toBe("text/markdown; charset=utf-8");
    expect(response.headers.get("vary")).toBe("Accept");
    const text = await response.text();
    expect(text).toMatch(/^# Page not found\n/);
    // What it points to is there.
    for (const [, address] of text.matchAll(/\]\(https:\/\/www\.cpcl\.dev\/([^)]+)\)/g)) expect((await readFile(path.join(directory, "site", address))).length).toBeGreaterThan(0);
    expect(text).toContain("https://www.cpcl.dev/llms.txt");
  } finally { server.close(); }
});

it("links only to pages and sections that exist", async () => {
  const root = path.join(directory, "site");
  const file = (address) => path.join(root, address, "index.html");
  const listed = [...(await readFile(path.join(root, "sitemap.xml"), "utf8")).matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, address]) => new URL(address).pathname);
  const pages = new Map(await Promise.all(listed.map(async (address) => [address, await readFile(file(address), "utf8")])));
  const broken = [];
  for (const [from, html] of pages) for (const [, href] of html.matchAll(/<a [^>]*?href="([^"]+)"/g)) {
    const link = new URL(href.replaceAll("&amp;", "&"), `https://www.cpcl.dev${from}`);
    if (link.origin !== "https://www.cpcl.dev" || ["/app", "/updates.xml"].includes(link.pathname)) continue;
    const page = pages.get(link.pathname);
    if (!page || (link.hash && !page.includes(`id="${decodeURIComponent(link.hash.slice(1))}"`))) broken.push(`${from} -> ${href}`);
  }
  expect(broken).toEqual([]);
});

it("gives every page as text, to a model or a person who asks for it", async () => {
  const read = (file) => readFile(path.join(directory, "site", file), "utf8");
  const listed = [...(await read("sitemap.xml")).matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, address]) => address);
  const [index, whole] = await Promise.all([read("llms.txt"), read("llms-full.txt")]);
  expect(index).toContain("\nWhen to use Capsule:\n");
  expect(index).toContain("\nWhen not to:\n");
  const plain = (html) => html.replace(/<svg.*?<\/svg>|<[^>]+>/gs, "").replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&").trim();
  for (const address of listed) {
    const { pathname } = new URL(address);
    const file = pathname === "/" ? "/index.md" : `${pathname}.md`;
    const [html, text] = await Promise.all([read(path.join(pathname, "index.html")), read(file)]);
    expect(html).toContain(`<link rel="alternate" type="text/markdown" href="${file}"/>`);
    expect(index).toContain(`](https://www.cpcl.dev${file}): `);
    expect(whole).toContain(`\nSource: ${address}\n`);
    // It says where it is from, so that an answer links to the page and not to this file.
    expect(text.split("\n").slice(0, 3)).toEqual([expect.stringMatching(/^# ./), "", expect.stringContaining(address)]);
    const words = text.replace(/^```.*?^```$/gms, "").replace(/`[^`\n]+`/g, "");
    expect(words.match(/^# .+/gm), address).toHaveLength(1);
    expect(words, address).not.toMatch(/<\/?(a|p|b|div|span|figure|section|svg|strong)\b|\[object|undefined/);
    expect(words, address).not.toMatch(/\]\((?!https:\/\/)/);
    if (!/^\/(docs\/|privacy|security|terms)/.test(pathname)) for (const [, heading] of html.replace(/<(aside|nav|footer)\b.*?<\/\1>/gs, "").matchAll(/<h[123][^>]*>(.+?)<\/h[123]>/gs)) expect(text, address).toContain(plain(heading));
  }
});

it("tells a search engine how the pages belong together, and a reader what is new", async () => {
  const read = (file) => readFile(path.join(directory, "site", file), "utf8");
  const listed = [...(await read("sitemap.xml")).matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, address]) => address);
  for (const address of listed) {
    const graph = JSON.parse(/<script type="application\/ld\+json">(.+?)<\/script>/.exec(await read(path.join(new URL(address).pathname, "index.html")))[1])["@graph"];
    const nodes = new Map(graph.map((node) => [node["@id"], node]));
    expect(nodes.size).toBe(graph.length);
    const page = graph.find((node) => node.url === address && node.isPartOf);
    expect(page, address).toMatchObject({ isPartOf: { "@id": "https://www.cpcl.dev/#website" }, publisher: { "@id": "https://www.cpcl.dev/#organization" } });
    // A node that only names another has to find it on the same page.
    JSON.stringify(graph, (_, value) => { if (value?.["@id"] && Object.keys(value).length === 1) expect([...nodes.keys()], address).toContain(value["@id"]); return value; });
    if (new URL(address).pathname !== "/") expect(nodes.get(page.breadcrumb["@id"]).itemListElement.at(-1)).toMatchObject({ item: address });
  }
  const [feed, updates] = await Promise.all([read("updates.xml"), read("updates/index.html")]);
  const links = [...feed.matchAll(/<guid>([^<]+)<\/guid>/g)].map(([, link]) => link);
  expect(links).toEqual([...updates.matchAll(/id="(v[\d.]+)"/g)].map(([, id]) => `https://www.cpcl.dev/updates#${id}`));
  for (const [, date] of feed.matchAll(/<pubDate>([^<]+)</g)) expect(Date.parse(date)).toBeGreaterThan(0);
  expect(updates).toContain('<link rel="alternate" type="application/rss+xml"');
  const changelog = await read("updates.md");
  for (const link of links) expect(changelog).toContain(`](${link})`);
});
