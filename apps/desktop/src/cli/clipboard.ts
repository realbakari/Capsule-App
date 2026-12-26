import { spawn } from "node:child_process";

/** Copies on this Mac, or asks the terminal to when it shows a computer elsewhere. */
export function copy(text: string, output: NodeJS.WriteStream): void {
  if (process.platform !== "darwin" || process.env.SSH_CONNECTION) { output.write(`\u001b]52;c;${Buffer.from(text).toString("base64")}\u0007`); return; }
  const child = spawn("/usr/bin/pbcopy", [], { stdio: ["pipe", "ignore", "ignore"], env: { ...process.env, LC_ALL: "en_US.UTF-8" } });
  child.on("error", () => undefined);
  child.stdin.on("error", () => undefined);
  child.stdin.end(text);
}
