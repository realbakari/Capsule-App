import { afterEach, describe, expect, it } from "vitest";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { forgetLocalServers, listListeningPorts, listLocalServers, parseLsofPorts, parseNetstatPorts, parseTasklist, parsePageTitle, probeLocalServer } from "./ports.js";

// Shaped exactly as lsof -F prints it, including the repeated descriptor.
const sample = ["p4662", "cnode", "f11", "n*:5173", "f14", "n*:5173", "f21", "n127.0.0.1:18789"].join("\n");

describe("parseLsofPorts", () => {
  it("reads the pid, command and every port a process listens on", () => {
    expect(parseLsofPorts(sample)).toEqual([
      { port: 5173, command: "node", pid: 4662 },
      { port: 18789, command: "node", pid: 4662 },
    ]);
  });

  it("keeps each process with its own command", () => {
    const output = ["p1", "cvite", "n*:5173", "p2", "cElectron", "n*:57253"].join("\n");
    expect(parseLsofPorts(output).map((s) => s.command)).toEqual(["vite", "Electron"]);
  });

  it("accepts the IPv6 loopback", () => {
    expect(parseLsofPorts(["p1", "cnode", "n[::1]:3000"].join("\n"))[0]?.port).toBe(3000);
  });

  it("drops addresses bound to a routable interface", () => {
    // Something listening only on the LAN address is not reachable at
    // localhost, so offering it would open a page that never loads.
    expect(parseLsofPorts(["p1", "cnode", "n192.168.1.10:5173"].join("\n"))).toEqual([]);
  });

  it("hides system daemons nobody wants to open", () => {
    const output = ["p661", "crapportd", "n*:51478", "p700", "cnode", "n*:3000"].join("\n");
    expect(parseLsofPorts(output).map((s) => s.command)).toEqual(["node"]);
  });

  it("hides a browser's own debugging ports", () => {
    const output = ["p1", "cGoogle Chrome", "n127.0.0.1:52865", "p2", "cGoogle\\x20Chrome", "n127.0.0.1:52866", "p3", "cnode", "n*:3000"].join("\n");
    expect(parseLsofPorts(output).map((s) => s.port)).toEqual([3000]);
  });

  it("ignores malformed and out-of-range ports", () => {
    const output = ["p1", "cnode", "n*:notaport", "n*:99999", "n*:0", "n*:8080"].join("\n");
    expect(parseLsofPorts(output).map((s) => s.port)).toEqual([8080]);
  });

  it("sorts by port so the list does not reshuffle between polls", () => {
    const output = ["p1", "cnode", "n*:9000", "n*:3000", "n*:5173"].join("\n");
    expect(parseLsofPorts(output).map((s) => s.port)).toEqual([3000, 5173, 9000]);
  });

  it("returns nothing for empty output rather than throwing", () => {
    expect(parseLsofPorts("")).toEqual([]);
  });

});

describe("listListeningPorts", () => {
  const originalPath = process.env.PATH;
  const dirs: string[] = [];
  afterEach(() => {
    process.env.PATH = originalPath;
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
  });

  /** Puts a stand-in lsof first on PATH: it prints `output` after `delay` seconds. */
  function fakeLsof(output: string, delay: number): void {
    const dir = mkdtempSync(path.join(tmpdir(), "capsule-lsof-"));
    dirs.push(dir);
    const script = path.join(dir, "lsof");
    writeFileSync(path.join(dir, "output"), output);
    writeFileSync(script, `#!/bin/sh\nsleep ${delay}\ncat "${dir}/output"\n`);
    chmodSync(script, 0o755);
    process.env.PATH = `${dir}:${originalPath}`;
  }

  it("parses lsof's output exactly as the parser does", async () => {
    fakeLsof(sample, 0);
    expect(await listListeningPorts()).toEqual(parseLsofPorts(sample));
    expect(await listListeningPorts()).toEqual([
      { port: 5173, command: "node", pid: 4662 },
      { port: 18789, command: "node", pid: 4662 },
    ]);
  });

  it("keeps the event loop turning while lsof is slow", async () => {
    fakeLsof(sample, 0.5);
    let ticks = 0;
    const timer = setInterval(() => { ticks += 1; }, 10);
    try {
      const ports = await listListeningPorts();
      expect(ports.map((entry) => entry.port)).toEqual([5173, 18789]);
    } finally {
      clearInterval(timer);
    }
    // A blocking spawn lets at most one tick through, after it returns.
    expect(ticks).toBeGreaterThan(10);
  });

  it("says that it could not look when lsof is not installed", async () => {
    const empty = mkdtempSync(path.join(tmpdir(), "capsule-empty-"));
    dirs.push(empty);
    process.env.PATH = empty;
    await expect(listListeningPorts()).rejects.toThrow("could not list what is running, because lsof could not be run");
  });

  it("finds nothing when lsof says that nothing listens", async () => {
    fakeLsof("", 0);
    writeFileSync(path.join(dirs.at(-1)!, "lsof"), "#!/bin/sh\nexit 1\n");
    expect(await listListeningPorts()).toEqual([]);
  });
});

describe("Windows listeners", () => {
  const names = parseTasklist('"System","4","Services","0","1,024 K"\r\n"node.exe","9120","Console","1","80,000 K"\r\n"svchost.exe","1200","Services","0","9,000 K"\r\n');
  it("reads netstat in any language, with program names", () => {
    const table = ["", "Aktive Verbindungen", "", "  Proto  Lokale Adresse         Remoteadresse          Status           PID",
      "  TCP    0.0.0.0:135            0.0.0.0:0              ABHÖREN         1200", "  TCP    127.0.0.1:5173         0.0.0.0:0              ABHÖREN         9120",
      "  TCP    [::1]:3000             [::]:0                 ABHÖREN         9120", "  TCP    [::]:3000              [::]:0                 ABHÖREN         9120",
      "  TCP    192.168.1.4:8080       0.0.0.0:0              ABHÖREN         9120", "  TCP    127.0.0.1:50000        127.0.0.1:5173         HERGESTELLT     9120",
      "  TCP    0.0.0.0:7000           0.0.0.0:0              ABHÖREN         777", "  UDP    0.0.0.0:500            *:*                                    1200"].join("\r\n");
    expect(parseNetstatPorts(table, names)).toEqual([{ port: 3000, command: "node", pid: 9120 }, { port: 5173, command: "node", pid: 9120 }, { port: 7000, command: "", pid: 777 }]);
  });
});

describe("asking what is running", () => {
  afterEach(() => forgetLocalServers());
  it("asks a listener once, again when its process changes, and never a database", async () => {
    let asked = 0, html = true;
    const server = http.createServer((_request, response) => { asked++; response.setHeader("content-type", html ? "text/html" : "application/json"); response.end("<title>App</title>"); });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address() as AddressInfo;
    let pid = 1, time = 0;
    const look = (again = false) => listLocalServers({ again, now: () => time, list: async () => [{ port, command: "node", pid }, { port: 5432, command: "postgres", pid: 9 }] });
    try {
      expect(await look()).toMatchObject([{ port, title: "App" }]);
      time += 60_000;
      expect(await look()).toMatchObject([{ port, title: "App" }]);
      expect(asked).toBe(1);
      pid = 2; await look(); expect(asked).toBe(2);
      await look(true); expect(asked).toBe(3);
      // One that is not a site is asked less and less, then left alone.
      html = false; pid = 3; asked = 0;
      for (let tick = 0; tick < 200; tick++) { time += 5_000; expect(await look()).toEqual([]); }
      expect(asked).toBeLessThanOrEqual(5);
      expect(asked).toBeGreaterThan(2);
      html = true; expect(await look(true)).toHaveLength(1);
    } finally { await new Promise((resolve) => server.close(resolve)); }
  });
});

describe("parsePageTitle", () => {
  it("reads and normalizes an HTML title", () => {
    expect(parsePageTitle("<html><title> Capsule\n Preview </title></html>")).toBe(
      "Capsule Preview",
    );
  });
});

describe("probing a local server", () => {
  it("settles when a page sends its headers and then stalls", async () => {
    // Streamed SSR during a first compile: headers, a little HTML, then nothing.
    const server = http.createServer((_request, response) => {
      response.writeHead(200, { "Content-Type": "text/html" });
      response.write("<html><head><title>Stalled app</title></head>");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    try {
      const started = Date.now();
      const found = await probeLocalServer({ port, command: "node", pid: process.pid }, 200);
      expect(Date.now() - started).toBeLessThan(2_000);
      expect(found?.title).toBe("Stalled app");
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe("a server that listens on one loopback only", () => {
  it.each(["127.0.0.1", "::1"])("is found on %s", async (host) => {
    const server = http.createServer((_request, response) => { response.setHeader("content-type", "text/html"); response.end("<title>Local</title>"); });
    const listening = await new Promise<boolean>((resolve) => { server.once("error", () => resolve(false)); server.listen(0, host, () => resolve(true)); });
    if (!listening) return; // This machine has no such address.
    try {
      const { port } = server.address() as AddressInfo;
      expect(await probeLocalServer({ port, command: "node", pid: 1 }, 2_000)).toMatchObject({ port, url: `http://localhost:${port}`, title: "Local" });
    } finally { await new Promise((resolve) => server.close(resolve)); }
  });
});
