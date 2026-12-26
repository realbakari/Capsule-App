import { mkdtemp, readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { userGuides } from "./user-guides.mjs";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "apps/desktop/out/renderer");
const temporary = await mkdtemp(path.join(tmpdir(), "capsule-public-pages-"));
const escape = (value) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
try {
  const bundle = path.join(temporary, "pages.cjs");
  await build({ entryPoints: [path.join(root, "apps/desktop/src/renderer/src/features/landing/public-page-render.tsx")], outfile: bundle, bundle: true, platform: "node", format: "cjs", jsx: "automatic", loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' } });
  const { renderPublicPages, SITE } = createRequire(import.meta.url)(bundle);
  // The site is dark like the app, so the page keeps the dark ground it starts with.
  const shell = (await readFile(path.join(out, "index.html"), "utf8")).replaceAll('src="./', 'src="/').replaceAll('href="./', 'href="/');
  const guides = await userGuides();
  const pages = renderPublicPages(guides);
  const docs = path.join(out, "docs");
  await mkdir(docs, { recursive: true });
  const search = guides.flatMap(guide => guide.search.map(section => ({
    name: section.id ? guide.title + " / " + section.title : guide.title,
    text: section.text.replace(/\s+/g, " ").trim(),
    href: guide.href + (section.id ? "#" + section.id : ""),
  })));
  await writeFile(path.join(docs, "search.json"), JSON.stringify(search));
  await build({
    entryPoints: [path.join(root, "apps/desktop/src/renderer/src/features/landing/guide-client.js")],
    outfile: path.join(docs, "search.js"), minify: true, format: "esm",
  });
  // Guides are standalone documents. They don't need the workspace or the demo bridge.
  const guideShell = shell.replace(/<link rel="modulepreload"[^>]*>/g, "")
    .replace(/<script type="module"[^>]*src="[^"]+"[^>]*><\/script>/, '<script type="module" src="/docs/search.js"></script>');
  for (const page of pages) {
    const template = page.slug.split("/")[0] === "docs" ? guideShell : shell;
    const html = template.replace(/<title>[^<]*<\/title>/, `<title>${escape(page.title)} · Capsule</title>`)
      .replace(/(<meta name="description" content=")[^"]*("\s*\/?>)/, `$1${escape(page.description)}$2`)
      .replace(/(<meta property="og:title" content=")[^"]*("\s*\/?>)/, `$1${escape(page.title)} · Capsule$2`)
      .replace(/(<meta property="og:description" content=")[^"]*("\s*\/?>)/, `$1${escape(page.description)}$2`)
      .replace(/(<link rel="canonical" href=")[^"]*("\s*\/?>)/, `$1${SITE}/${page.slug}$2`)
      .replace(/(<meta property="og:url" content=")[^"]*("\s*\/?>)/, `$1${SITE}/${page.slug}$2`)
      .replace(/(<meta property="og:image" content=")[^"]*("\s*\/?>)/, `$1${SITE}/icon.png$2`)
      .replace('<div id="root"></div>', () => `<div id="root">${page.html}</div>`)
      .replace(/<noscript>[\s\S]*?<\/noscript>/, "");
    const directory = path.join(out, page.slug);
    await mkdir(directory, { recursive: true });
    await writeFile(path.join(directory, "index.html"), html);
  }
  /*
   * The web app. The marker is what makes this document the hosted page: the
   * desktop serves the same build, and answers /app with its own index.html.
   * One policy, in vercel.json, sent as a header and repeated in the document.
   */
  const vercel = JSON.parse(await readFile(path.join(root, "vercel.json"), "utf8"));
  const policy = vercel.headers.find((rule) => rule.source === "/app/:path*").headers.find((header) => header.key === "Content-Security-Policy").value;
  const app = shell.replace(/<title>[^<]*<\/title>/, "<title>Connect your computer · Capsule</title>")
    // Unlike the rest of the site, it follows the reader's light or dark from the first paint.
    .replace('data-theme="dark">', 'data-theme="system">').replace(/\s*<meta name="theme-color"[^>]*>/, "")
    .replace(/content="default-src[^"]*"/, () => `content="${policy.replace(/;\s*frame-ancestors[^;]*/, "")}"`)
    .replace(/(<meta name="description" content=")[^"]*("\s*\/?>)/, "$1Open the Capsule on your own computer from this browser.$2")
    .replace(/\s*<(?:meta (?:property="og:|name="twitter:)|link rel="canonical")[^>]*>/g, "")
    .replace("</head>", '  <meta name="robots" content="noindex" />\n    <meta name="capsule-page" content="hosted" />\n  </head>')
    .replace(/<noscript>[\s\S]*?<\/noscript>/, '<noscript>The web app needs JavaScript. <a href="/docs/reading-from-another-device">Read the setup guide</a>.</noscript>');
  if (!app.includes("connect-src 'self' https:") || !app.includes('content="hosted"')) throw new Error("The web app page lost its policy or its marker.");
  await mkdir(path.join(out, "app"), { recursive: true });
  await writeFile(path.join(out, "app", "index.html"), app);
  // Search engines find every page on the site's own domain.
  const urls = [`${SITE}/`, ...pages.map((page) => `${SITE}/${page.slug}`)];
  await writeFile(path.join(out, "sitemap.xml"), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((url) => `  <url><loc>${escape(url)}</loc></url>`).join("\n")}\n</urlset>\n`);
  await writeFile(path.join(out, "robots.txt"), `User-agent: *\nAllow: /\nSitemap: ${SITE}/sitemap.xml\n`);
  console.log(`Built ${pages.length} public pages with shared navigation and metadata, a sitemap and robots.txt for ${SITE}`);
} finally { await rm(temporary, { recursive: true, force: true }); }
