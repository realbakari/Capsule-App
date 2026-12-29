import { afterEach, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { CloneProgress } from "@capsule/shared";
import { cloneRepository, cloneRepositoryArgs, otherGitHubAddress, readCloneProgress, repositoryNameFromUrl } from "./clone.js";

describe("repository clone helpers", () => {
  it("derives names from HTTPS and SSH remotes", () => {
    expect(repositoryNameFromUrl("https://github.com/openai/codex.git")).toBe("codex");
    expect(repositoryNameFromUrl("git@github.com:openai/codex.git")).toBe("codex");
  });

  it("names an address that ends in /.git after the folder before it", () => {
    expect(repositoryNameFromUrl("https://example.com/group/project/.git")).toBe("project");
    expect(repositoryNameFromUrl("git@example.com:project/.git/")).toBe("project");
  });

  it("places the option terminator before an untrusted URL", () => {
    expect(cloneRepositoryArgs("https://example.com/repo.git", "/tmp/repo")).toEqual([
      "clone",
      "--progress",
      "--",
      "https://example.com/repo.git",
      "/tmp/repo",
    ]);
  });
});


describe("cloning", () => {
  const folders: string[] = [];
  const environment = { ...process.env };
  afterEach(() => { process.env = { ...environment }; for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true }); });
  const folder = () => { const made = realpathSync(mkdtempSync(path.join(tmpdir(), "capsule-clone-"))); folders.push(made); return made; };
  /** A stand-in for git, so nothing here reaches a network. It logs each address it was given. */
  const fakeGit = (body: string) => {
    const bin = folder();
    writeFileSync(path.join(bin, "git"), `#!/bin/sh\necho "$4" >> "${bin}/asked"\n${body}\n`, { mode: 0o755 });
    process.env.PATH = `${bin}${path.delimiter}${environment.PATH}`;
    return () => readFileSync(path.join(bin, "asked"), "utf8").trim().split("\n");
  };

  it("reports how far a clone has come", async () => {
    const parent = folder(), source = path.join(folder(), "octo/app.git");
    mkdirSync(source, { recursive: true });
    const git = (...args: string[]) => execFileSync("git", ["-c", "user.name=Capsule", "-c", "user.email=capsule@localhost", ...args], { cwd: source, stdio: "pipe" });
    git("init", "-q"); writeFileSync(path.join(source, "a.txt"), "a\n"); git("add", "."); git("commit", "-qm", "base");
    Object.assign(process.env, { GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: `url.file://${path.dirname(path.dirname(source))}/.insteadOf`, GIT_CONFIG_VALUE_0: "https://example.test/" });
    const seen: CloneProgress[] = [];
    const result = await cloneRepository(parent, "https://example.test/octo/app.git", undefined, { onProgress: (progress) => seen.push(progress) });
    expect(result).toMatchObject({ ok: true, name: "app", path: path.join(parent, "app") });
    expect(seen.at(-1)).toEqual({ step: "downloading", percent: 100 });
  });

  it("reads the last percentage of a redrawn line", () => {
    expect(readCloneProgress("Receiving objects:   4% (4/100)\rReceiving objects:  37% (37/100), 1.20 MiB\r")).toEqual({ step: "downloading", percent: 37 });
    expect(readCloneProgress("remote: Compressing objects: 100% (9/9), done.\n")).toBeUndefined();
  });

  it("asks for the language it reads progress in, and leaves the rest of the person's locale", async () => {
    Object.assign(process.env, { LC_ALL: "de_DE.UTF-8", LANGUAGE: "de" });
    const parent = folder(), seen: CloneProgress[] = [];
    fakeGit(`[ "\${LC_ALL:-$LC_MESSAGES}$LANGUAGE" = C ] && step="Receiving objects" || step="Empfange Objekte"; echo "$step:  10% (1/10)" >&2; mkdir "$5"; echo "$LC_CTYPE" > "$5/ctype"`);
    expect(await cloneRepository(parent, "https://example.test/octo/app.git", undefined, { onProgress: (progress) => seen.push(progress) })).toMatchObject({ ok: true });
    expect(seen).toEqual([{ step: "downloading", percent: 10 }]);
    expect(readFileSync(path.join(parent, "app/ctype"), "utf8")).toBe("de_DE.UTF-8\n");
  });

  it("stops Git and everything it started when cancelled", async () => {
    const parent = folder(), stop = new AbortController();
    fakeGit(`mkdir "$5"; trap 'rm -rf "$5"; exit 1' TERM; sleep 30 & sleep 0.2; echo "Receiving objects:  10% (1/10)" >&2; wait`);
    const started = Date.now();
    const result = await cloneRepository(parent, "https://github.com/octo/app.git", undefined, { signal: stop.signal, onProgress: () => stop.abort() });
    expect(result).toEqual({ ok: false, cancelled: true, detail: "Cloning was cancelled." });
    expect(existsSync(path.join(parent, "app"))).toBe(false);
    expect(Date.now() - started).toBeLessThan(8_000);
  });

  it("ends what ignores being asked to stop", async () => {
    const stop = new AbortController();
    fakeGit(`(trap '' TERM; echo "Receiving objects:  10% (1/10)" >&2; sleep 60) & wait`);
    const started = Date.now();
    const result = await cloneRepository(folder(), "https://github.com/octo/app.git", undefined, { signal: stop.signal, onProgress: () => stop.abort() });
    expect(result.cancelled).toBe(true);
    expect(Date.now() - started).toBeLessThan(15_000);
  }, 20_000);

  it("tries GitHub's other sign-in once when the first is refused, and only for GitHub", async () => {
    const asked = fakeGit(`case "$4" in git@*) mkdir "$5"; exit 0;; esac; echo "fatal: could not read Username for 'https://github.com': terminal prompts disabled" >&2; exit 128`);
    expect(await cloneRepository(folder(), "https://github.com/octo/app.git")).toMatchObject({ ok: true, name: "app" });
    expect(asked()).toEqual(["https://github.com/octo/app.git", "git@github.com:octo/app.git"]);
    expect(await cloneRepository(folder(), "https://example.test/octo/app.git")).toMatchObject({ ok: false, detail: expect.stringMatching(/access was denied/) });
    expect(asked()).toHaveLength(3);
    expect(otherGitHubAddress("git@github.com:octo/app.git")).toBe("https://github.com/octo/app.git");
    expect(otherGitHubAddress("https://github.com.example.test/octo/app")).toBeUndefined();
  });

  it("names a folder it did not finish instead of deleting it", async () => {
    const parent = folder();
    fakeGit(`mkdir "$5"; echo keep > "$5/notes.txt"; echo "error: unable to create file" >&2; exit 1`);
    const result = await cloneRepository(parent, "https://example.test/octo/app.git");
    expect(result.ok).toBe(false);
    expect(result.detail).toContain("There is still a folder named app there");
    expect(readFileSync(path.join(parent, "app/notes.txt"), "utf8")).toBe("keep\n");
  });
});
