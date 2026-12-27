import { execFile } from "node:child_process";
import http from "node:http";
import https from "node:https";
import type { LocalServer } from "@capsule/shared";

/**
 * Local servers that are currently listening.
 *
 * The browser surface opened on a hardcoded localhost:3000, which is right
 * about as often as a dev server happens to use that port. Listing what is
 * actually listening turns a guess into a choice.
 */

export interface ListeningPort {
  /** The listening port. */
  port: number;
  /** The process holding it, as the OS reports it. */
  command: string;
  pid: number;
}

/**
 * macOS and Linux daemons that listen on local ports, and browsers' own
 * debugging ports, are never a thing anyone wants to open in a browser. Everything else is shown: guessing which
 * of a developer's own processes counts as a "dev server" gets it wrong.
 */
const SYSTEM_PROCESSES = new Set([
  "rapportd",
  "ControlCe",
  "ControlCenter",
  "sharingd",
  "identitys",
  "remoted",
  "launchd",
  "mDNSRespo",
  "netbiosd",
  "AirPlayXP",
  "cupsd",
  "sshd",
  "Google Chrome",
  "Google Chrome Canary",
  "Chromium",
  "Microsoft Edge",
  "Brave Browser",
  // Windows, without the .exe.
  "System",
  "svchost",
  "lsass",
  "services",
  "wininit",
  "spoolsv",
  "chrome",
  "msedge",
]);

/** Ports whose usual programs do not speak HTTP. Asking one for a page leaves an error in its log, or upsets it. */
const NOT_WEB = new Set([22, 25, 53, 110, 143, 465, 587, 993, 995, 1433, 1521, 1883, 2181, 2379, 2380, 3306, 5432, 5433, 5672, 6379, 6380, 9042, 9092, 9229, 9230, 11211, 26379, 27017, 27018, 27019, 33060]);

/** Addresses that mean "this machine", including the IPv6 loopback. */
function isLocalAddress(address: string): boolean {
  const host = address.slice(0, address.lastIndexOf(":"));
  return (
    host === "*" ||
    host === "" ||
    host === "127.0.0.1" ||
    host === "localhost" ||
    host === "[::1]" ||
    host === "*:*" ||
    host === "[::]"
  );
}

/**
 * Parse `lsof -iTCP -sTCP:LISTEN -P -n -F pcn`.
 *
 * The -F form is line-prefixed and stable, unlike lsof's columnar default
 * which shifts with long process names: `p` sets the pid, `c` the command,
 * and each `n` is one address the current process is listening on.
 */
export function parseLsofPorts(output: string): ListeningPort[] {
  const seen = new Map<number, ListeningPort>();
  let pid = 0;
  let command = "";

  for (const raw of output.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const tag = line[0];
    const value = line.slice(1);
    if (tag === "p") {
      pid = Number(value) || 0;
      command = "";
      continue;
    }
    if (tag === "c") {
      /* lsof writes a space in a name as "\\x20" on some systems. */
      command = value.replaceAll("\\x20", " ");
      continue;
    }
    if (tag !== "n") continue;
    if (!isLocalAddress(value)) continue;
    const port = Number(value.slice(value.lastIndexOf(":") + 1));
    if (!Number.isInteger(port) || port <= 0 || port > 65535) continue;
    if (SYSTEM_PROCESSES.has(command)) continue;
    // One process can hold the same port on several descriptors.
    if (!seen.has(port)) {
      seen.set(port, { port, command, pid });
    }
  }

  return [...seen.values()].sort((a, b) => a.port - b.port);
}

/** Names by process id, from `tasklist /FO CSV /NH`. */
export function parseTasklist(output: string): Map<number, string> {
  const names = new Map<number, string>();
  for (const line of output.split(/\r?\n/)) {
    const match = /^"([^"]+)","(\d+)"/.exec(line.trim());
    if (match) names.set(Number(match[2]), match[1]!.replace(/\.exe$/i, ""));
  }
  return names;
}

/** Listeners from `netstat -ano`. The state is translated on some systems, so a far end of nothing is what says "listening". */
export function parseNetstatPorts(output: string, names: ReadonlyMap<number, string>): ListeningPort[] {
  const seen = new Map<number, ListeningPort>();
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*TCP\s+(\S+):(\d+)\s+(?:0\.0\.0\.0|\[::\]):0\s+.*?(\d+)\s*$/i.exec(line);
    if (!match) continue;
    const [, host, port, pid] = match;
    if (host !== "0.0.0.0" && !isLocalAddress(`${host}:${port}`)) continue;
    const entry = { port: Number(port), command: names.get(Number(pid)) ?? "", pid: Number(pid) };
    if (entry.port > 0 && entry.port <= 65535 && !SYSTEM_PROCESSES.has(entry.command) && !seen.has(entry.port)) seen.set(entry.port, entry);
  }
  return [...seen.values()].sort((a, b) => a.port - b.port);
}

function print(file: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, args, { encoding: "utf8", timeout: 4_000, windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => {
      // lsof exits 1 when nothing is listening; whatever it printed still counts. One that is missing or stopped says nothing about it.
      if (error && (typeof error.code === "string" || error.killed)) reject(new Error(`Capsule could not list what is running, because ${file} ${error.killed ? "took too long" : "could not be run"}.`));
      else resolve(stdout ?? "");
    });
  });
}

/** What is listening on this computer. Throws when that could not be read, which is not the same as nothing. */
export async function listListeningPorts(platform: NodeJS.Platform = process.platform): Promise<ListeningPort[]> {
  if (platform !== "win32") return parseLsofPorts(await print("lsof", ["-iTCP", "-sTCP:LISTEN", "-P", "-n", "-F", "pcn"]));
  // A server without its program's name is still worth listing.
  const [ports, names] = await Promise.all([print("netstat", ["-ano"]), print("tasklist", ["/FO", "CSV", "/NH"]).catch(() => "")]);
  return parseNetstatPorts(ports, parseTasklist(names));
}

export function parsePageTitle(html: string): string | undefined {
  const match = /<title[^>]*>([^<]+)<\/title>/i.exec(html);
  const title = match?.[1]?.replace(/\s+/g, " ").trim();
  return title ? title.slice(0, 100) : undefined;
}

function probe(
  candidate: ListeningPort,
  protocol: "http" | "https",
  timeoutMs: number,
): Promise<LocalServer | undefined> {
  const client = protocol === "https" ? https : http;
  return new Promise((resolve) => {
    /*
     * One settle, and a deadline over the whole exchange. A server that sent
     * its headers and then stalled (streamed SSR mid-compile) had its response
     * aborted by the socket timeout, which raises no error on the request and
     * never ends the response: the promise hung and the Launch pane spun.
     */
    let settled = false;
    const settle = (value: LocalServer | undefined) => {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      resolve(value);
    };
    const deadline = setTimeout(() => { request.destroy(); settle(undefined); }, timeoutMs * 2);
    deadline.unref?.();
    const request = client.get(
      {
        // Both loopbacks: a server may listen on IPv6 alone, as current Node does for "localhost".
        host: "localhost",
        port: candidate.port,
        path: "/",
        headers: { Accept: "text/html,*/*;q=0.8", Host: `localhost:${candidate.port}` },
        timeout: timeoutMs,
        ...(protocol === "https" ? { rejectUnauthorized: false } : {}),
      },
      (response) => {
        const contentType = String(response.headers["content-type"] ?? "").toLowerCase();
        const status = response.statusCode ?? 0;
        if (status < 200 || status >= 400 || (!contentType.includes("text/html") && status < 300)) {
          response.resume();
          settle(undefined);
          return;
        }
        let body = "";
        // A page that answered is a server even if its body never finishes.
        const found = () => settle({
          ...candidate,
          protocol,
          url: `${protocol}://localhost:${candidate.port}`,
          title: parsePageTitle(body),
        });
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => {
          if (body.length < 64_000) body += chunk.slice(0, 64_000 - body.length);
        });
        response.on("end", found);
        response.on("aborted", found);
        response.on("error", found);
        response.on("close", found);
      },
    );
    request.on("timeout", () => request.destroy());
    request.on("error", () => settle(undefined));
  });
}

export async function probeLocalServer(
  candidate: ListeningPort,
  timeoutMs = 700,
): Promise<LocalServer | undefined> {
  const plain = await probe(candidate, "http", timeoutMs);
  return plain ?? probe(candidate, "https", timeoutMs);
}

interface Asked { server?: LocalServer; tries: number; next: number }

/** What each listener answered, by process and port. A new process on the same port is asked again. */
const answers = new Map<string, Asked>();

/** Forgets what was answered, for a test or a person who asks again. */
export function forgetLocalServers(): void { answers.clear(); }

/**
 * Discover local HTTP applications, not merely every process with a socket.
 * Probes stay on loopback, are bounded, and return only endpoints that answer
 * like web servers, so databases and the OpenClaw Gateway do not become links.
 *
 * The list is read every few seconds, but a listener is asked once: each
 * question is a line in someone's server log. One that did not answer like a
 * site may still be starting, so it is asked a few more times, further apart.
 */
export async function listLocalServers({ timeoutMs = 700, again = false, list = listListeningPorts, now = Date.now }: { timeoutMs?: number; again?: boolean; list?: () => Promise<ListeningPort[]>; now?: () => number } = {}): Promise<LocalServer[]> {
  const candidates = (await list()).filter(({ port }) => !NOT_WEB.has(port)).slice(0, 80);
  const present = new Set(candidates.map(({ pid, port }) => `${pid}:${port}`));
  for (const key of answers.keys()) if (again || !present.has(key)) answers.delete(key);
  const servers = await Promise.all(candidates.map(async (candidate) => {
    const key = `${candidate.pid}:${candidate.port}`, before = answers.get(key);
    if (before && (before.server || now() < before.next)) return before.server;
    const server = await probeLocalServer(candidate, timeoutMs);
    const tries = (before?.tries ?? 0) + 1;
    answers.set(key, { server, tries, next: tries >= RETRIES ? Infinity : now() + 4_000 * 2 ** (tries - 1) });
    return server;
  }));
  return servers.filter((server): server is LocalServer => Boolean(server));
}
/** Asked at once, then about 4, 8, 16 and 32 seconds apart. */
const RETRIES = 5;
