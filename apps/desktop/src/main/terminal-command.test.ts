import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commandScript, folderArgument, installCommand, removeCommand, TerminalAccess } from "./terminal-command";

const made: string[] = [];
afterEach(() => { for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true }); });
function home() {
  const root = mkdtempSync(path.join(realpathSync(tmpdir()), "capsule-command-")); made.push(root);
  const folders = ["own", "shared"].map((name) => path.join(root, name));
  for (const folder of folders) mkdirSync(folder);
  return { root, folders: folders as [string, string] };
}
const target = { executable: "/Applications/Capsule.app/Contents/MacOS/Capsule", program: "/Applications/Capsule.app/cli.js", profile: "/data" };
const program = (file: string, text = "#!/bin/sh\necho other\n") => { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, text); chmodSync(file, 0o755); };

describe("installing the command", () => {
  it("prefers a folder the shell searches, and replaces only its own file", () => {
    const { root, folders } = home();
    const first = installCommand(target, { home: root, searchPath: `/usr/bin:${folders[1]}/`, folders });
    expect(first).toEqual({ path: path.join(folders[1], "capsule"), onPath: true });
    expect(statSync(first.path!).mode & 0o111).toBe(0o111);
    installCommand({ ...target, profile: "/moved" }, { home: root, searchPath: folders[1], folders });
    expect(readFileSync(first.path!, "utf8")).toContain("'/moved'");
    expect(existsSync(path.join(folders[0], "capsule"))).toBe(false);
  });
  it("never overwrites or removes another program, or a link to one", () => {
    const { root, folders } = home();
    program(path.join(folders[0], "capsule"));
    program(path.join(root, "real"));
    symlinkSync(path.join(root, "real"), path.join(folders[1], "capsule"));
    expect(installCommand(target, { home: root, searchPath: folders.join(":"), folders }).error).toMatch(/already another command/u);
    removeCommand({ home: root, folders });
    expect(readFileSync(path.join(folders[0], "capsule"), "utf8")).toContain("echo other");
    expect(existsSync(path.join(folders[1], "capsule"))).toBe(true);
  });
  it("goes ahead of another program of the same name, or says which one hides it", () => {
    const { root, folders } = home();
    const other = path.join(root, "python/bin");
    program(path.join(other, "capsule"));
    expect(installCommand(target, { home: root, searchPath: `${folders[0]}:${other}:${folders[1]}`, folders })).toEqual({ path: path.join(folders[0], "capsule"), onPath: true });
    removeCommand({ home: root, folders });
    expect(installCommand(target, { home: root, searchPath: `${other}:${folders[0]}`, folders })).toEqual({ path: path.join(folders[0], "capsule"), onPath: true, hiddenBy: path.join(other, "capsule") });
  });
  it("says when the shell does not search its folder", () => {
    const { root, folders } = home();
    expect(installCommand(target, { home: root, searchPath: "/usr/bin", folders })).toMatchObject({ onPath: false });
  });
  it("does not point at the temporary copy macOS runs a new download from", () => {
    const { root, folders } = home();
    const status = installCommand({ ...target, executable: "/private/var/folders/x/AppTranslocation/1/d/Capsule.app/Contents/MacOS/Capsule" }, { home: root, searchPath: folders[0], folders });
    expect(status.error).toMatch(/Applications folder/u);
    expect(existsSync(path.join(folders[0], "capsule"))).toBe(false);
  });
  it("runs the app with awkward folder names and arguments kept whole", () => {
    const { root } = home();
    const app = path.join(root, "it's $HOME", "app");
    program(app, "#!/bin/sh\nprintf '%s|' \"$CAPSULE_PROFILE\" \"$ELECTRON_RUN_AS_NODE\" \"$@\"\n");
    const file = path.join(root, "capsule");
    program(file, commandScript({ executable: app, program: "/a b/cli.js", profile: "/pro'file" }));
    expect(execFileSync(file, ["fix it", "$(id)"], { encoding: "utf8" })).toBe("/pro'file|1|/a b/cli.js|fix it|$(id)|");
    program(file, commandScript({ ...target, executable: path.join(root, "gone") }));
    expect(() => execFileSync(file, { stdio: "pipe" })).toThrow(/no longer at/u);
  });
});

it("adds only a real folder named in full", () => {
  const { root } = home();
  expect(folderArgument(`${root}/`)).toEqual({ name: path.basename(root), workingDirectory: root });
  program(path.join(root, "file"));
  for (const value of ["relative", undefined, { path: root }, path.join(root, "none"), path.join(root, "file"), `${root}\0`]) expect(() => folderArgument(value)).toThrow();
});

describe("following the setting", () => {
  const host = (over: Partial<ConstructorParameters<typeof TerminalAccess>[0]> = {}) => {
    const stop = vi.fn(async () => {});
    const parts = { supported: true, start: vi.fn(async () => ({ stop })), install: vi.fn(async () => ({ path: "/bin/capsule", onPath: true })), remove: vi.fn(), changed: vi.fn() };
    return { parts, stop, access: new TerminalAccess({ ...parts, ...over }) };
  };
  it("listens and installs once, and takes both away when it is turned off", async () => {
    const { parts, stop, access } = host();
    await access.follow(false);
    expect(parts.start).not.toHaveBeenCalled();
    await access.follow(true); await access.follow(true);
    expect(parts.start).toHaveBeenCalledOnce();
    expect(access.status).toMatchObject({ onPath: true });
    await access.follow(false);
    expect([stop.mock.calls.length, parts.remove.mock.calls.length, access.status]).toEqual([1, 1, {}]);
  });
  it("keeps the command when Capsule quits, and says why it could not start", async () => {
    const running = host();
    await running.access.follow(true);
    await running.access.stop();
    expect(running.parts.remove).not.toHaveBeenCalled();
    const broken = host({ start: async () => { throw new Error("Another Capsule is already answering."); } });
    await broken.access.follow(true);
    expect(broken.access.status).toEqual({ error: "Another Capsule is already answering." });
  });
  it("does nothing where it is not supported", async () => {
    const { parts, access } = host({ supported: false });
    await access.follow(true);
    expect([parts.start.mock.calls.length, access.status]).toEqual([0, { unavailable: true }]);
  });
});
