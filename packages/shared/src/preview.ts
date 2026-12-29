export type FilePreviewKind = "text" | "image" | "binary";

export interface FilePreview {
  path: string;
  kind: FilePreviewKind;
  language?: string;
  mime?: string;
  contents?: string;
  dataUrl?: string;
  truncated: boolean;
  revision?: string;
  size: number;
  detail?: string;
}

const IMAGE_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  jpe: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  ico: "image/x-icon",
  avif: "image/avif",
};

/** Files the window plays or pages through itself. They are read as they are shown, never whole. */
const MEDIA_MIME: Record<string, string> = {
  pdf: "application/pdf",
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/mp4",
  webm: "video/webm",
  ogv: "video/ogg",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  m4b: "audio/mp4",
  m4r: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  wave: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  flac: "audio/flac",
};

/** Serves project media to the window, a stretch at a time. */
export const MEDIA_SCHEME = "capsule-media";
/** The PDF view's own session: nothing signed in, nothing kept. */
export const MEDIA_PARTITION = "capsule-media";

const LANGUAGE_BY_EXT: Record<string, string> = {
  ts: "ts",
  tsx: "tsx",
  js: "js",
  jsx: "jsx",
  mjs: "js",
  cjs: "js",
  json: "json",
  css: "css",
  scss: "scss",
  html: "html",
  htm: "html",
  md: "markdown",
  mdx: "markdown",
  markdown: "markdown",
  py: "python",
  rb: "ruby",
  rs: "rust",
  go: "go",
  java: "java",
  kt: "kotlin",
  kts: "kotlin",
  swift: "swift",
  c: "c",
  h: "c",
  m: "objectivec",
  mm: "objectivec",
  cc: "cpp",
  cxx: "cpp",
  cpp: "cpp",
  hpp: "cpp",
  hh: "cpp",
  cs: "csharp",
  sh: "bash",
  bash: "bash",
  zsh: "bash",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  xml: "xml",
  svg: "xml",
  sql: "sql",
  graphql: "graphql",
  vue: "html",
  svelte: "html",
  php: "php",
  r: "r",
  lua: "lua",
  dart: "dart",
  ex: "elixir",
  exs: "elixir",
  scala: "scala",
  ps1: "powershell",
};

const BINARY_EXT = new Set([
  "exe",
  "dll",
  "so",
  "dylib",
  "wasm",
  "zip",
  "gz",
  "tgz",
  "svgz",
  "bz2",
  "xz",
  "7z",
  "rar",
  "woff",
  "woff2",
  "ttf",
  "otf",
  "eot",
  "class",
  "o",
  "a",
  "pyc",
  "db",
  "sqlite",
  "sqlite3",
  "bin",
  "dat",
]);

export function fileExtension(path: string): string {
  const base = path.split(/[/\\]/).pop() ?? path;
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return "";
  return base.slice(dot + 1).toLowerCase();
}

export function imageMimeFromFilename(path: string): string | undefined {
  return IMAGE_MIME[fileExtension(path)];
}

export function mediaMimeFromFilename(path: string): string | undefined {
  return MEDIA_MIME[fileExtension(path)];
}

export function languageFromFilename(path: string): string | undefined {
  const ext = fileExtension(path);
  if (LANGUAGE_BY_EXT[ext]) return LANGUAGE_BY_EXT[ext];
  const base = (path.split(/[/\\]/).pop() ?? "").toLowerCase();
  if (base === "dockerfile" || base.startsWith("dockerfile.")) return "docker";
  if (base === "makefile" || base === "gnumakefile") return "make";
  return undefined;
}

export function previewKindFromFilename(path: string): FilePreviewKind | undefined {
  if (imageMimeFromFilename(path)) return "image";
  if (BINARY_EXT.has(fileExtension(path)) || mediaMimeFromFilename(path)) return "binary";
  if (languageFromFilename(path)) return "text";
  return undefined;
}
