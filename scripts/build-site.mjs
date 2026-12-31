/*
 * Builds the public website into apps/desktop/out/site: every page as a whole
 * document, one stylesheet and the scripts that add to them. The web app at
 * /app is the desktop renderer, copied from its own build.
 */
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { userGuides } from "./user-guides.mjs";
import { WEB_APP_DOCUMENT_POLICY } from "./web-app-policy.mjs";

const desktop = fileURLToPath(new URL("../apps/desktop/", import.meta.url));
const source = path.join(desktop, "src/renderer/src/features/landing");
const shared = { bundle: true, jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' }, logLevel: "warning" };

async function write(out, name, text) {
  const file = path.join(out, name);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, text);
}

/** The pages, without the web app. Needs no other build, so tests can run it too. */
export async function buildPages(out) {
  await mkdir(out, { recursive: true });
  const temporary = await mkdtemp(path.join(tmpdir(), "capsule-site-"));
  try {
    const bundle = path.join(temporary, "site.cjs");
    const [{ metafile }] = await Promise.all([
      build({ ...shared, entryPoints: { site: path.join(source, "site-client.ts"), style: path.join(source, "site.css") }, outdir: path.join(out, "site"), entryNames: "[name]-[hash]", chunkNames: "[name]-[hash]",
        format: "esm", splitting: true, minify: true, target: "es2022", metafile: true, loader: { ".png": "dataurl", ".svg": "dataurl" } }),
      build({ ...shared, entryPoints: [path.join(source, "site.tsx")], outfile: bundle, platform: "node", format: "cjs", loader: { ".css": "empty" } }),
    ]);
    const built = (entry) => "/" + path.relative(out, path.resolve(Object.keys(metafile.outputs).find((file) => metafile.outputs[file].entryPoint?.endsWith(entry))));
    const files = { css: built("/site.css"), js: built("/site-client.ts") };

    const { GOOGLE_SCRIPT, renderPage, SITE, sitePages, THEME_SCRIPT } = createRequire(import.meta.url)(bundle);
    const inline = (script) => `'sha256-${createHash("sha256").update(script).digest("base64")}'`;
    const allow = (scripts, reports) => `default-src 'none'; script-src 'self' ${inline(THEME_SCRIPT)}${scripts}; style-src 'self' 'unsafe-inline'; img-src 'self' data:${reports}; connect-src 'self'${reports}; base-uri 'none'; form-action 'none'`;
    const policy = allow("", "");
    const homePolicy = allow(` ${inline(GOOGLE_SCRIPT)} https://www.googletagmanager.com`, " https://www.googletagmanager.com https://*.google-analytics.com https://analytics.google.com https://*.analytics.google.com");
    const guides = await userGuides();
    const pages = sitePages(guides);
    await Promise.all(pages.map((page) => write(out, page.path === "/" ? "index.html" : page.path === "/404" ? "404.html" : `${page.path.slice(1)}/index.html`, renderPage(page, files, page.path === "/" ? homePolicy : policy))));

    await write(out, "docs/search.json", JSON.stringify(guides.flatMap((guide) => guide.search.map((section) => ({
      name: section.id ? `${guide.title} / ${section.title}` : guide.title,
      text: section.text.replace(/\s+/g, " ").trim(),
      href: guide.href + (section.id ? `#${section.id}` : ""),
    })))));
    await Promise.all(guides.map((guide) => write(out, `${guide.href.slice(1)}.md`, guide.markdown)));
    const listed = pages.filter((page) => !page.unlisted);
    await write(out, "sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${listed.map((page) => `  <url><loc>${SITE}${page.path}</loc>${page.changed ? `<lastmod>${page.changed}</lastmod>` : ""}</url>`).join("\n")}\n</urlset>\n`);
    await write(out, "robots.txt", `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
    // The same guides for a model that is asked about Capsule (llmstxt.org).
    const [home] = listed;
    const groups = [...new Set(guides.map((guide) => guide.group))];
    await write(out, "llms.txt", `# Capsule\n\n> ${home.description}\n\n${groups.map((group) => `## ${group}\n\n${guides.filter((guide) => guide.group === group).map((guide) => `- [${guide.title}](${SITE}${guide.href}.md): ${guide.description}`).join("\n")}`).join("\n\n")}\n`);
    await Promise.all([...["icon.png", "favicon.png"].map((name) => cp(path.join(desktop, "src/renderer/public", name), path.join(out, name))), ...["share", "pictures"].map((name) => cp(path.join(source, name), path.join(out, name), { recursive: true }))]);
    return { count: pages.length, SITE };
  } finally { await rm(temporary, { recursive: true, force: true }); }
}

/*
 * The marker is what makes this document the web app: the desktop serves the
 * same build, and answers /app with its own index.html. Its policy is sent as
 * a header too, and repeated in the document.
 */
async function buildWebApp(out) {
  const renderer = path.join(desktop, "out/renderer");
  const page = (await readFile(path.join(renderer, "index.html"), "utf8")).replaceAll('src="./', 'src="/').replaceAll('href="./', 'href="/')
    .replace(/<title>[^<]*<\/title>/, "<title>Connect your computer · Capsule</title>")
    .replace(/content="default-src[^"]*"/, () => `content="${WEB_APP_DOCUMENT_POLICY}"`)
    .replace("</head>", '  <meta name="robots" content="noindex" />\n    <meta name="capsule-page" content="hosted" />\n  </head>')
    .replace('<div id="root">', '<noscript>The web app needs JavaScript. <a href="/docs/reading-from-another-device">Read the setup guide</a>.</noscript>\n    <div id="root">');
  if (!page.includes("connect-src 'self' https:") || !page.includes('content="hosted"') || !page.includes("needs JavaScript")) throw new Error("The web app page lost its policy or its marker.");
  await write(out, "app/index.html", page);
  await cp(path.join(renderer, "assets"), path.join(out, "assets"), { recursive: true });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = path.join(desktop, "out/site");
  await rm(out, { recursive: true, force: true });
  const { count, SITE } = await buildPages(out);
  await buildWebApp(out);
  console.log(`Built ${count} pages and the web app for ${SITE}`);
}
