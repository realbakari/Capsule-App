import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { mergePath, parseShellEnvironment, reachThisComputer, readLoginShellEnvironment } from "./shell-env.js";

describe("parseShellEnvironment", () => {
  it("takes the variables it asked for", () => {
    expect(parseShellEnvironment("PATH=/a:/b\nHOME=/nope\nBUN_INSTALL=/c\n")).toEqual({
      PATH: "/a:/b",
      BUN_INSTALL: "/c",
    });
  });

  it("ignores what an rc file prints on the way past", () => {
    // A login shell runs the user's dotfiles, and those greet, warn and
    // announce version managers. None of that is an assignment.
    const noisy = "Welcome back!\nnvm: using v22\nPATH=/a\n=broken\nnot a line";
    expect(parseShellEnvironment(noisy)).toEqual({ PATH: "/a" });
  });

  it("takes where tools and certificates are, and never a key", () => {
    expect(parseShellEnvironment("PATH=/a\nSSH_AUTH_SOCK=/agent.sock\nJAVA_HOME=/jdk\nNODE_EXTRA_CA_CERTS=/ca.pem\nANTHROPIC_API_KEY=example\nGITHUB_TOKEN=example"))
      .toEqual({ PATH: "/a", SSH_AUTH_SOCK: "/agent.sock", JAVA_HOME: "/jdk", NODE_EXTRA_CA_CERTS: "/ca.pem" });
  });

  it("drops an empty value rather than blanking the real one", () => {
    expect(parseShellEnvironment("PATH=\n")).toEqual({});
  });
});

describe("mergePath", () => {
  it("keeps the first occurrence of each entry, in order", () => {
    expect(mergePath("/a:/b", "/b:/c", "/a:/d")).toBe("/a:/b:/c:/d");
  });

  it("survives the pieces it is missing", () => {
    expect(mergePath(undefined, "/a", "")).toBe("/a");
    expect(mergePath()).toBe("");
  });

  it("keeps Windows entries whole, drive letters included", () => {
    const separator = path.delimiter;
    Object.assign(path, { delimiter: ";" });
    try {
      expect(mergePath(undefined, "C:\\Windows;C:\\tools", "C:\\Users\\me\\.local\\bin")).toBe("C:\\Windows;C:\\tools;C:\\Users\\me\\.local\\bin");
      expect(mergePath("C:\\a;D:\\b;C:\\a;D:\\c")).toBe("C:\\a;D:\\b;D:\\c");
    } finally { Object.assign(path, { delimiter: separator }); }
  });

  it("ignores stray separators", () => {
    expect(mergePath("/a::/b:")).toBe("/a:/b");
  });
});

it("keeps this computer out of a proxy, and adds nothing without one", () => {
  const env: NodeJS.ProcessEnv = { https_proxy: "http://proxy:8080", NO_PROXY: "example.com, localhost" };
  reachThisComputer(env);
  expect(env.NO_PROXY).toBe("example.com,localhost,127.0.0.1,::1");
  expect(env.no_proxy).toBe(env.NO_PROXY);
  const plain: NodeJS.ProcessEnv = {};
  reachThisComputer(plain);
  expect(plain).toEqual({});
});

describe("readLoginShellEnvironment", () => {
  it("says nothing on Windows rather than running a POSIX shell", async () => {
    expect(await readLoginShellEnvironment({ platform: "win32" })).toEqual({});
  });

  it.skipIf(process.platform === "win32")("still finds PATH when an rc file prints something shaped like an assignment", async () => {
    const directory = mkdtempSync(path.join(tmpdir(), "capsule-shell-"));
    const shell = path.join(directory, "shell");
    writeFileSync(shell, '#!/bin/sh\necho "THEME=dark"\nPATH=/fixture/bin:/usr/bin:/bin\nexport PATH\neval "$2"\n');
    chmodSync(shell, 0o755);
    try { expect((await readLoginShellEnvironment({ shell, platform: "linux" })).PATH).toBe("/fixture/bin:/usr/bin:/bin"); }
    finally { rmSync(directory, { recursive: true, force: true }); }
  });
});

describe("the PATH a Dock-launched app would end up with", () => {
  it("gains the directories a harness actually lives in", async () => {
    /*
     * The real failure this module exists for. macOS hands a GUI app roughly
     * this PATH, and the hardcoded list Capsule used to add to it did not
     * mention ~/.grok/bin or ~/.kimi-code/bin — so Grok Build and Kimi were
     * invisible unless the app was started from a terminal, and any process
     * Capsule spawned inherited the same gap.
     */
    const dockPath = "/usr/bin:/bin:/usr/sbin:/sbin";
    const merged = mergePath((await readLoginShellEnvironment()).PATH, dockPath);
    expect(merged.split(":").length).toBeGreaterThan(4);
    // Whatever this machine has, the shell's entries are now in front of the
    // minimal ones rather than missing.
    expect(merged.startsWith("/usr/bin:")).toBe(false);
    expect(merged).toContain("/usr/bin");
  });
});
