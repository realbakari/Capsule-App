import fs from "node:fs";
import path from "node:path";
import { readBoundedFileSync } from "./bounded-read.js";
import { resolveProjectPath } from "./contained-path.js";
import { pictureShape } from "./picture-shape.js";

const MIME_BY_EXTENSION: Record<string, string> = {
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".avif": "image/avif",
};

export const PROJECT_ICON_EXTENSIONS = Object.keys(MIME_BY_EXTENSION).map((ending) => ending.slice(1));

/** Where a project keeps its picture, the likeliest first. A web app may sit in a folder of its own. */
const ICON_FOLDERS = ["", "public", "app", "src", "src/app", "static", "assets", "src/assets", "icons", "images", "public/icons", "public/images", "resources"];
const APP_FOLDERS = ["", "client", "web", "frontend", "website", "site"];
const ICON_NAMES = ["favicon", "icon", "logo", "apple-touch-icon"];
const ICON_ENDINGS = [".svg", ".ico", ".png"];
/** It goes out with every list of projects, and an app's icon can be a large picture. */
const APP_ICON_BYTES = 400_000;

export function isSupportedProjectIcon(filePath: string): boolean {
  return Boolean(MIME_BY_EXTENSION[path.extname(filePath).toLowerCase()]);
}

function existingIcon(filePath: string): string | undefined {
  try {
    const stat = fs.statSync(filePath);
    return stat.isFile() && stat.size <= 2_000_000 && isSupportedProjectIcon(filePath)
      ? filePath
      : undefined;
  } catch {
    return undefined;
  }
}

export function resolveProjectIconPath(
  projectRoot?: string,
  customPath?: string,
): string | undefined {
  if (customPath) {
    try {
      // Absolute custom paths are explicit user selections. Repository-owned
      // relative paths may not escape through traversal or a symlink.
      const candidate = path.isAbsolute(customPath) ? path.normalize(customPath)
        : projectRoot ? resolveProjectPath(projectRoot, customPath) : undefined;
      if (candidate) return existingIcon(candidate);
    } catch { return undefined; }
  }
  if (!projectRoot) return undefined;
  for (const relative of iconCandidates(projectRoot)) {
    try {
      const icon = existingIcon(resolveProjectPath(projectRoot, relative));
      if (icon && !isWordmark(icon, projectRoot)) return icon;
    } catch { /* Ignore icons that do not belong to the project. */ }
  }
  return undefined;
}

/** Known names in known folders, never a walk through the project: its icon is looked for each time projects are listed. */
function* iconCandidates(root: string): Generator<string> {
  const apps = [...APP_FOLDERS, ...namesIn(path.join(root, "apps")).slice(0, 20).map((name) => `apps/${name}`)];
  for (const app of apps) {
    const folders = ICON_FOLDERS.map((folder) => ({ folder, names: new Map(namesIn(path.join(root, app, folder)).map((name) => [name.toLowerCase(), name])) }));
    for (const wanted of ICON_NAMES) for (const { folder, names } of folders) for (const ending of ICON_ENDINGS) {
      const name = names.get(wanted + ending);
      if (name) yield path.join(app, folder, name);
    }
  }
  // An Xcode project keeps its icon beside its code, in a folder named as the project is.
  for (const folder of ["", "ios", "macos"]) for (const project of namesIn(path.join(root, folder)).filter((name) => name.endsWith(".xcodeproj"))) {
    for (const catalog of ["Assets.xcassets", "Resources/Assets.xcassets", "Images.xcassets"]) {
      const set = path.join(folder, path.basename(project, ".xcodeproj"), catalog, "AppIcon.appiconset");
      const pictures = namesIn(path.join(root, set)).filter((name) => name.endsWith(".png"))
        .map((name) => ({ name, size: fs.statSync(path.join(root, set, name), { throwIfNoEntry: false })?.size ?? 0 }));
      const largest = pictures.filter(({ size }) => size <= APP_ICON_BYTES).sort((a, b) => b.size - a.size)[0];
      if (largest) yield path.join(set, largest.name);
    }
  }
}

/** A name drawn wide shrinks to a line in a square. The project's initial says more. */
function isWordmark(file: string, root: string): boolean {
  const bytes = readBoundedFileSync(file, 2_000_000, root);
  const box = /viewBox=["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/u.exec(bytes.toString("utf8", 0, 4_000));
  const shape = file.endsWith(".svg") ? box && { width: Number(box[1]), height: Number(box[2]) } : pictureShape(bytes);
  return Boolean(shape && shape.width > shape.height * 1.5);
}

function namesIn(folder: string): string[] {
  // Most of these folders do not exist in a given project.
  try { return fs.readdirSync(folder).sort(); } catch { return []; }
}

export function readProjectIconDataUrl(
  projectRoot?: string,
  customPath?: string,
): string | undefined {
  const resolved = resolveProjectIconPath(projectRoot, customPath);
  if (!resolved) return undefined;
  const mime = MIME_BY_EXTENSION[path.extname(resolved).toLowerCase()];
  try {
    const root = customPath && path.isAbsolute(customPath) ? undefined : projectRoot;
    return `data:${mime};base64,${readBoundedFileSync(fs.realpathSync(resolved), 2_000_000, root).toString("base64")}`;
  } catch {
    return undefined;
  }
}
