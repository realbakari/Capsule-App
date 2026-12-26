import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { expect, it } from "vitest";
import { WEB_APP_DOCUMENT_POLICY, WEB_APP_POLICY } from "./web-app-policy.mjs";

const read = (file) => readFile(new URL(`../${file}`, import.meta.url), "utf8");

it("sends the web app's policy as a header with the text the page carries", async () => {
  const rule = JSON.parse(await read("apps/desktop/vercel.json")).headers.find((item) => item.source === "/app/:path*");
  const headers = Object.fromEntries(rule.headers.map((item) => [item.key, item.value]));
  expect(headers["Content-Security-Policy"]).toBe(WEB_APP_POLICY);
  expect(headers["X-Frame-Options"]).toBe("DENY");
  expect(WEB_APP_DOCUMENT_POLICY).not.toContain("frame-ancestors");
  expect(WEB_APP_DOCUMENT_POLICY).toContain("connect-src 'self' https:");
});

it("keeps the host's settings in the folder the host builds from", () => {
  // At the top of the repository the file is ignored without a word: no headers, no redirects.
  expect(existsSync(new URL("../vercel.json", import.meta.url))).toBe(false);
});

it("builds the public pages without the host's settings file", async () => {
  // On the host that file has no headers during the build, so a build that reads it fails only there.
  expect(await read("scripts/build-public-pages.mjs")).not.toMatch(/["'`]vercel\.json/);
});
