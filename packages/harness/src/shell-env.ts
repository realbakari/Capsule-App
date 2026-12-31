import { execFile } from "node:child_process";
import path from "node:path";

/*
 * The PATH the user actually has.
 *
 * An app launched from the Dock inherits a minimal environment — roughly
 * /usr/bin:/bin:/usr/sbin:/sbin — because macOS never runs a login shell for
 * it. Capsule used to paper over that with a list of directories written into
 * the source: Homebrew, /usr/local, a couple of vendor folders. That list is a
 * guess about someone else's machine, and it was wrong on the first one it was
 * checked against: `grok` lives in ~/.grok/bin and `kimi` in ~/.kimi-code/bin,
 * and neither was on it.
 *
 * It matters twice over. Capsule has to find a CLI to know a harness is
 * installed, and every process it starts — the terminal, git, an agent in
 * direct mode — inherits this PATH. A missing entry there surfaces inside the
 * agent's own turn, as a command it cannot find, looking like the agent's
 * fault.
 *
 * So ask the shell. Once, at startup, and never on a path that blocks a turn.
 */

/**
 * Variables worth taking from the shell. PATH is the one that matters; the
 * rest say where tools live and how to reach a network or a signing agent.
 * Keys and tokens are left out on purpose: one such as ANTHROPIC_API_KEY can
 * quietly change who is billed for a turn.
 */
const WANTED = [
  "PATH", "MANPATH", "NODE_PATH", "GOPATH", "CARGO_HOME", "BUN_INSTALL", "PNPM_HOME", "NVM_DIR", "VOLTA_HOME",
  "JAVA_HOME", "ANDROID_HOME", "ANDROID_SDK_ROOT", "GOROOT", "RUSTUP_HOME", "PYENV_ROOT", "DEVELOPER_DIR", "DOCKER_HOST",
  "SSH_AUTH_SOCK", "GH_CONFIG_DIR", "XDG_CONFIG_HOME", "XDG_DATA_HOME",
  "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS", "REQUESTS_CA_BUNDLE", "CURL_CA_BUNDLE", "GIT_SSL_CAINFO",
  "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "all_proxy", "no_proxy",
];

/** The shell's own answer, even over one already set: macOS hands every app a signing agent that a password manager's replaces. */
export const SHELL_FIRST: ReadonlySet<string> = new Set(["SSH_AUTH_SOCK"]);

/** Capsule serves its tools to agents on this computer, and a proxy cannot reach them there. */
export function reachThisComputer(env: NodeJS.ProcessEnv): void {
  if (!["HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY"].some((name) => env[name] || env[name.toLowerCase()])) return;
  const listed = (env.NO_PROXY || env.no_proxy || "").split(",").map((item) => item.trim()).filter(Boolean);
  env.NO_PROXY = env.no_proxy = [...new Set([...listed, "localhost", "127.0.0.1", "::1"])].join(",");
}

const PROBE_TIMEOUT_MS = 5_000;

/**
 * Read one `NAME=value` per line, ignoring anything else the shell printed.
 *
 * A login shell runs the user's rc files, and those print things: version
 * managers, greetings, warnings. Only lines shaped like an assignment for a
 * variable we asked for are taken.
 */
export function parseShellEnvironment(stdout: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of stdout.split("\n")) {
    const at = line.indexOf("=");
    if (at <= 0) continue;
    const name = line.slice(0, at).trim();
    if (!WANTED.includes(name)) continue;
    const value = line.slice(at + 1).trim();
    if (value) out[name] = value;
  }
  return out;
}

/**
 * One PATH from several, in order, without repeats.
 *
 * The shell's own PATH comes first because it is the user's actual
 * configuration; the process PATH follows so nothing the launcher provided is
 * lost; the extras are a floor for the case where the shell could not be read
 * at all.
 */
export function mergePath(...paths: Array<string | undefined>): string {
  const seen = new Set<string>();
  const parts: string[] = [];
  for (const value of paths) {
    for (const entry of (value ?? "").split(path.delimiter)) {
      const trimmed = entry.trim();
      if (!trimmed || seen.has(trimmed)) continue;
      seen.add(trimmed);
      parts.push(trimmed);
    }
  }
  return parts.join(path.delimiter);
}

/**
 * Ask the login shell for its environment.
 *
 * `-ilc` is interactive and login: interactive because many people configure
 * PATH in .zshrc rather than .zprofile, login because others use .zprofile.
 * Returns nothing rather than guessing when the shell fails or is not there —
 * the caller keeps whatever it already had.
 */
export async function readLoginShellEnvironment(
  options: { shell?: string; platform?: NodeJS.Platform } = {},
): Promise<Record<string, string>> {
  const platform = options.platform ?? process.platform;
  if (platform === "win32") return {};
  const shell = options.shell ?? process.env.SHELL ?? "/bin/zsh";
  return namedEnvironment(shell, platform);
}

/** `printenv` without names prints NAME=value; asked for by name it prints bare values, which cannot be told apart from what an rc file prints. */
async function namedEnvironment(shell: string, platform: NodeJS.Platform): Promise<Record<string, string>> {
  const parsed = parseShellEnvironment(await output(shell, ["-ilc", "printenv"], PROBE_TIMEOUT_MS));
  if (parsed.PATH) return parsed;
  /*
   * launchctl holds the PATH the login session was given, which is what a
   * GUI app would have had if macOS had bothered. It is a weaker answer than
   * the shell's — it misses anything set in an rc file — but it beats the
   * hardcoded list.
   */
  if (platform !== "darwin") return {};
  const value = (await output("/bin/launchctl", ["getenv", "PATH"], 2_000)).trim();
  return value ? { PATH: value } : {};
}

/** What a program printed, or nothing when it failed or took too long. Never holds up the window meanwhile. */
function output(file: string, args: string[], timeout: number): Promise<string> {
  return new Promise((resolve) => {
    try {
      // An interactive shell can ignore a polite signal.
      const child = execFile(file, args, { encoding: "utf8", timeout, killSignal: "SIGKILL" }, (error, stdout) => resolve(error ? "" : stdout));
      // A profile that asks a question gets no answer rather than waiting for one.
      child.stdin?.end();
    } catch { resolve(""); }
  });
}
