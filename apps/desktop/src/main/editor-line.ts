import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

/**
 * How a macOS app opens a file at a line, told from what its bundle ships
 * rather than from its name. Undefined for an app that has no such command.
 */
export function lineCommand(bundle: string, file: string, line: number): { command: string; args: string[] } | undefined {
  const inside = (...parts: string[]) => path.join(bundle, "Contents", ...parts);
  const at = `${file}:${line}`;
  // Editors built on VS Code keep their own command here, some beside one for tunnels.
  const bin = inside("Resources", "app", "bin");
  const own = existsSync(bin) ? readdirSync(bin).find((name) => !name.includes("tunnel")) : undefined;
  if (own) return { command: path.join(bin, own), args: ["-g", at] };
  if (existsSync(inside("MacOS", "cli"))) return { command: inside("MacOS", "cli"), args: [at] };
  if (existsSync(inside("SharedSupport", "bin", "subl"))) return { command: inside("SharedSupport", "bin", "subl"), args: [at] };
  // JetBrains editors take it when they are asked to start, and hand it to the window already open.
  if (existsSync(inside("Resources", "product-info.json"))) return { command: "open", args: ["-na", bundle, "--args", "--line", String(line), file] };
  return undefined;
}
