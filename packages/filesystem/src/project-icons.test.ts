import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { readProjectIconDataUrl, resolveProjectIconPath } from "./project-icons.js";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe("project icons", () => {
  it("prefers a custom image and otherwise discovers a conventional favicon", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "capsule-project-icon-"));
    roots.push(root);
    fs.mkdirSync(path.join(root, "public"));
    fs.writeFileSync(path.join(root, "public", "favicon.png"), Buffer.from([1, 2, 3]));
    fs.writeFileSync(path.join(root, "brand.svg"), "<svg />");

    expect(resolveProjectIconPath(root)).toBe(fs.realpathSync(path.join(root, "public", "favicon.png")));
    expect(resolveProjectIconPath(root, "brand.svg")).toBe(fs.realpathSync(path.join(root, "brand.svg")));
    expect(readProjectIconDataUrl(root, "brand.svg")).toMatch(/^data:image\/svg\+xml;base64,/);
  });

  it.each([
    "client/public/favicon.svg", "icons/icon.svg", "public/images/logo.svg", "assets/logo.png", "app/icon.png", "src/assets/logo.svg",
    "apps/site/public/favicon.ico", "public/Favicon.ICO", "Weather/Assets.xcassets/AppIcon.appiconset/AppIcon.png", "ios/Runner/Assets.xcassets/AppIcon.appiconset/Icon-60.png",
  ])("finds %s without being told", (file) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "capsule-project-icon-"));
    roots.push(root);
    fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    for (const project of ["Weather.xcodeproj", "ios/Runner.xcodeproj"]) fs.mkdirSync(path.join(root, project), { recursive: true });
    fs.writeFileSync(path.join(root, file), Buffer.from([1, 2, 3]));
    expect(resolveProjectIconPath(root)?.toLowerCase()).toBe(fs.realpathSync(path.join(root, file)).toLowerCase());
  });

  it("prefers the project's own favicon to one in an app inside it, and a favicon to a logo", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "capsule-project-icon-"));
    roots.push(root);
    for (const file of ["apps/site/public/favicon.svg", "logo.svg", "public/favicon.png"]) {
      fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), "<svg />");
    }
    expect(resolveProjectIconPath(root)).toBe(fs.realpathSync(path.join(root, "public/favicon.png")));
  });

  it("passes over a name drawn wide, which would shrink to a line, unless it was chosen", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "capsule-project-icon-"));
    roots.push(root);
    fs.writeFileSync(path.join(root, "logo.svg"), '<svg viewBox="0 0 200 50" />');
    expect(resolveProjectIconPath(root)).toBeUndefined();
    expect(resolveProjectIconPath(root, "logo.svg")).toBe(fs.realpathSync(path.join(root, "logo.svg")));
    fs.writeFileSync(path.join(root, "logo.svg"), '<svg viewBox="0 0 48 48" />');
    expect(resolveProjectIconPath(root)).toBe(fs.realpathSync(path.join(root, "logo.svg")));
  });

  it("rejects non-image overrides", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "capsule-project-icon-"));
    roots.push(root);
    fs.writeFileSync(path.join(root, "secret.txt"), "not an icon");
    expect(resolveProjectIconPath(root, "secret.txt")).toBeUndefined();
  });

  it("rejects repository icon escapes while allowing an explicitly chosen image", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "capsule-project-icon-"));
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "capsule-selected-icon-"));
    roots.push(root, outside);
    const icon = path.join(outside, "favicon.png");
    fs.writeFileSync(icon, Buffer.from([1, 2, 3]));
    fs.symlinkSync(outside, path.join(root, "public"));
    expect(readProjectIconDataUrl(root)).toBeUndefined();
    expect(readProjectIconDataUrl(root, "public/favicon.png")).toBeUndefined();
    expect(readProjectIconDataUrl(root, icon)).toMatch(/^data:image\/png;base64,/);
  });
});
