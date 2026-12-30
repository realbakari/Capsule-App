import { readFileSync } from "node:fs";
import path from "node:path";
import type { Agent, CapsuleSettings, ConfigSnapshot, HarnessStatus, Project, Session } from "@capsule/shared";
import { HELP, parseArgs, UsageError, type Command } from "./args.js";
import { Chat } from "./chat.js";
import { CommandError, reach, type Client } from "./client.js";
import { layout, panel } from "./conversation.js";
import { agentChoices, chosenFolder, findAgent, findSession, isFolder, passedOver, usualAgent, type AgentChoice } from "./folder.js";
import { KeyReader, type Key } from "./keys.js";
import { list, status } from "./lists.js";
import { flow, FLOW_MS } from "./mark.js";
import { editInOwnEditor } from "./own-editor.js";
import { askTheme, colorDepth, palette, type Paint } from "./palette.js";
import { Picker } from "./picker.js";
import { EXIT, fullPrompt, runOnce } from "./run.js";
import { Screen } from "./screen.js";
import { cleanLine } from "./text.js";
import { homeOf, isIn, placeNote, severalProjects, tilde, type Home } from "./worktree.js";

/*
 * `capsule`, run from a terminal by the app's own executable as plain Node.
 * It holds no state and starts no agent: everything goes to the app over its
 * private socket, so the window, a phone and the terminal show one conversation.
 */

const profile = process.env.CAPSULE_PROFILE ?? "";
// What this starts, such as opening the app, must run as itself and not as Node.
delete process.env.ELECTRON_RUN_AS_NODE;
delete process.env.CAPSULE_PROFILE;

const { stdin, stdout, stderr } = process;
const still = Boolean(process.env.CAPSULE_REDUCED_MOTION || process.env.SSH_CONNECTION);
const plainPaint = (stream: NodeJS.WriteStream) => palette(stream.isTTY ? (colorDepth(process.env) === "none" ? "none" : "basic") : "none");

const version = () => { try { return (JSON.parse(readFileSync(path.join(__dirname, "../../package.json"), "utf8")) as { version: string }).version; } catch { return "unknown"; } };

async function pipedIn(): Promise<string> {
  if (stdin.isTTY) return "";
  let text = "";
  stdin.setEncoding("utf8");
  for await (const chunk of stdin) {
    text += chunk as string;
    if (text.length > 1024 * 1024) throw new CommandError("That is more than 1 MB to read. Save it to a file and name the file instead.");
  }
  return text;
}

/** The person's own standard agent and the agents they turned off, from settings. */
const agentSettings = async (client: Client) => (await client.call<Pick<CapsuleSettings, "defaultAgentId" | "agentOverrides"> | undefined>("getSettings").catch(() => undefined)) ?? {};

interface Where { project: Project; folder: string; session?: Session; agents: AgentChoice[]; agent: AgentChoice; note?: string; /** Where it runs, when that is not the folder it was started in. */ place?: string }

type Choose = (several: readonly Project[]) => Promise<Project>;
const tellSeveral: Choose = (several) => Promise.reject(new CommandError(cleanLine(severalProjects(several))));
const homeFor = (client: Client, projects: readonly Project[], folder: string, choose: Choose = tellSeveral) => homeOf(projects, () => client.call<Session[]>("listSessions"), folder, choose);
/** The latest conversation of a folder's project. In a worktree of it, one that works there comes first. */
function latestIn(sessions: readonly Session[], home: Home | undefined, folder: string): Session | undefined {
  const own = home?.worktree ? sessions.filter((item) => item.workingDirectory && isIn(folder, item.workingDirectory)) : [];
  return [...(own.length ? own : sessions)].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
}
/** Whether a new conversation gets a worktree of its own, read the way the app decides it. */
async function startsWorktree(client: Client, project: Project): Promise<boolean> {
  const config = await client.call<ConfigSnapshot | undefined>("configGetEffective", project.id).catch(() => undefined);
  return (project.defaultWorkspaceMode ?? (config?.project ?? config)?.settings.defaultWorkspaceMode) === "worktree";
}

/** Which conversation, or which project and agent a new one starts with. `add` decides what to do in a folder Capsule does not know, `choose` in one that several projects share. */
async function where(client: Client, options: Extract<Command, { kind: "chat" | "run" }>, add: (folder: string) => Promise<Project>, choose?: Choose): Promise<Where> {
  const [projects, coding, others, settings] = await Promise.all([client.call<Project[]>("listProjects"), client.call<HarnessStatus[]>("listHarnesses"), client.call<Agent[]>("listAgents"), agentSettings(client)]);
  const agents = agentChoices(coding, others, settings.agentOverrides);
  const folder = chosenFolder(options.folder);
  let session = options.session ? findSession(await client.call<Session[]>("listSessions"), options.session) : undefined;
  const home = session ? undefined : await homeFor(client, projects, folder, choose);
  const project = session ? projects.find((item) => item.id === session!.projectId) : home?.project ?? await add(folder);
  if (!project) throw new CommandError("That conversation’s project is no longer in Capsule.");
  const sessions = (await client.call<Session[]>("listSessions", project.id)).filter((item) => item.state === "active" && !item.temporary);
  if (options.continue) {
    session = latestIn(sessions, home, folder);
    if (!session) throw new CommandError("There is no conversation here to continue yet.");
  }
  if (session && options.agent && findAgent(agents, options.agent).id !== (session.harnessId ?? session.agentId)) throw new CommandError("A conversation keeps its agent. Start a new one to use another.");
  const agent = session ? agents.find((item) => item.id === (session!.harnessId ?? session!.agentId)) ?? agents[0]
    : options.agent ? findAgent(agents, options.agent) : usualAgent(agents, project, sessions, settings.defaultAgentId);
  if (!agent) throw new CommandError("No agent is ready yet. Open Capsule and set one up under Settings, Agents.");
  const place = home?.worktree ? placeNote(project, folder, session, !session && (options.worktree || await startsWorktree(client, project))) : undefined;
  return { project, place: place && cleanLine(place), folder: session?.workingDirectory ?? (home?.worktree ? project.workingDirectory : undefined) ?? folder, session, agents, agent, note: session || options.agent ? undefined : passedOver(agents, project, agent, settings.defaultAgentId) };
}

async function chat(command: Extract<Command, { kind: "chat" }>): Promise<number> {
  if (!stdin.isTTY || !stdout.isTTY) throw new CommandError('This needs a terminal. In a script, use: capsule run "message"');
  const depth = colorDepth(process.env);
  const screen = new Screen(stdout);
  let paint: Paint = palette(depth);
  const pressed: Key[] = [];
  let press: (key: Key) => void = (key) => { pressed.push(key); };
  const keys = new KeyReader((key) => press(key));
  const restore = () => { screen.stop(); keys.stop(); stdin.setRawMode(false); stdin.pause(); };
  const quit = (signal: NodeJS.Signals) => { restore(); process.exit(signal === "SIGHUP" ? 129 : signal === "SIGINT" ? 130 : 143); };
  stdin.setRawMode(true);
  stdin.setEncoding("utf8");
  stdin.resume();
  process.on("exit", () => screen.stop());
  process.on("SIGTERM", quit);
  process.on("SIGHUP", quit);
  process.on("SIGINT", quit);
  let typed = "";
  let client: Client | undefined;
  let waiting: ReturnType<typeof setInterval> | undefined;
  try {
    if (depth === "256" || depth === "full") {
      const asked = await askTheme(stdin, stdout);
      paint = palette(depth, asked.theme);
      ({ typed } = asked);
    }
    stdin.on("data", (chunk: string) => keys.push(chunk));
    // Ctrl+C while the app opens.
    press = (key) => { if (key.name === "interrupt") { restore(); process.exit(EXIT.interrupted); } pressed.push(key); };
    const opening = () => {
      const began = Date.now();
      screen.start();
      const tick = () => screen.paint({ lines: [...Array<string>(Math.floor((screen.rows - 1) / 2)).fill(""), `${" ".repeat(Math.max(0, Math.floor((screen.columns - 22) / 2)))}${flow(paint, Date.now() - began, still)}  ${paint.muted("Opening Capsule")}`] });
      tick();
      waiting = setInterval(tick, FLOW_MS);
    };
    client = await reach(profile, { events: true, onOpening: opening });
    clearInterval(waiting);
    const connected = client;
    const place = await where(connected, command, (folder) => askToAdd(connected, folder, screen, paint, (next) => { press = next; }), (several) => askWhich(several, screen, paint, (next) => { press = next; }));
    const conversation = new Chat({ client, project: place.project, folder: place.folder, agents: place.agents, agent: place.agent, note: place.note, place: place.place, model: command.model, worktree: command.worktree, session: place.session, prompt: command.prompt },
      screen, paint, { still, reconnect: () => reach(profile, { events: true, reconnect: true }), edit: async (text) => {
        lend();
        stdin.pause();
        try { return await editInOwnEditor(text); } finally { takeBack(); }
      } });
    stdout.on("resize", () => conversation.redraw());
    const over = conversation.open();
    // Ctrl+Z gives the terminal back to the shell, and fg draws it again.
    const lend = () => { screen.stop(); stdin.setRawMode(false); };
    const takeBack = () => { stdin.setRawMode(true); stdin.resume(); screen.start(); conversation.redraw(); };
    process.on("SIGCONT", takeBack);
    press = (key) => {
      if (key.name !== "suspend") { conversation.key(key); return; }
      lend();
      process.kill(process.pid, "SIGTSTP");
    };
    for (const key of pressed.splice(0)) press(key);
    if (typed) keys.push(typed);
    return await over;
  } finally {
    clearInterval(waiting);
    client?.close();
    restore();
  }
}

class Declined extends Error {}

/** A folder becomes a project only when the person says so. */
async function askToAdd(client: Client, folder: string, screen: Screen, paint: Paint, listen: (press: (key: Key) => void) => void): Promise<Project> {
  screen.start();
  const draw = () => {
    const at = layout(Math.min(screen.columns, 84));
    at.margin = Math.max(0, Math.floor((screen.columns - at.width) / 2));
    screen.paint({ lines: [...Array<string>(Math.max(0, Math.floor((screen.rows - 7) / 2))).fill(""), ...panel([paint.bold(`Work in ${cleanLine(path.basename(folder)) || folder}?`), paint.muted("Capsule does not know this folder yet. This adds it as a project."), "", `${paint.bold("enter")} ${paint.muted("Add")}   ${paint.bold("esc")} ${paint.muted("Leave")}`], at, paint), `${" ".repeat(at.margin + 2)}${paint.muted(tilde(folder))}`] });
  };
  draw();
  const resized = () => { screen.redraw(); draw(); };
  process.stdout.on("resize", resized);
  try {
    const yes = await new Promise<boolean>((resolve) => listen((key) => {
      if (key.name === "enter") resolve(true);
      else if (key.name === "escape" || key.name === "interrupt" || key.name === "end-of-input") resolve(false);
    }));
    if (!yes) throw new Declined();
  } finally { process.stdout.off("resize", resized); }
  return client.call<Project>("addFolder", folder);
}

/** Projects that share a repository also share its worktrees, so the person says which one they mean. */
async function askWhich(several: readonly Project[], screen: Screen, paint: Paint, listen: (press: (key: Key) => void) => void): Promise<Project> {
  screen.start();
  let done: (project: Project | undefined) => void = () => {};
  const chosen = new Promise<Project | undefined>((resolve) => { done = resolve; });
  const picker = new Picker<Project>({ title: "Which project is this worktree for?", items: several.map((project) => ({ value: project, label: project.name, detail: tilde(project.workingDirectory ?? "") })), empty: "", done: (project) => done(project) });
  const draw = () => screen.paint(picker.render(screen.columns, screen.rows, paint));
  const resized = () => { screen.redraw(); draw(); };
  draw();
  process.stdout.on("resize", resized);
  listen((key) => { picker.key(key); draw(); });
  try {
    const project = await chosen;
    if (!project) throw new Declined();
    return project;
  } finally { process.stdout.off("resize", resized); }
}

async function quick<T>(work: (client: Client) => Promise<T>, events = false): Promise<T> {
  const client = await reach(profile, { events, onOpening: () => { if (stderr.isTTY) stderr.write("Opening Capsule.\n"); } });
  try { return await work(client); } finally { client.close(); }
}

async function main(): Promise<number> {
  const command = parseArgs(process.argv.slice(2), isFolder);
  if (command.kind === "help") { stdout.write(`${HELP}\n`); return 0; }
  if (command.kind === "version") { stdout.write(`${version()}\n`); return 0; }
  if (!profile) throw new CommandError("Start this with the capsule command that Capsule installed.");
  const paint = plainPaint(stdout);
  switch (command.kind) {
    case "chat": return chat(command);
    case "run": {
      const prompt = fullPrompt(command.prompt, await pipedIn());
      return quick(async (client) => {
        const place = await where(client, command, () => Promise.reject(new UsageError("This folder is not a project in Capsule yet. Add it with: capsule add")));
        for (const note of [place.place, place.note]) if (note) stderr.write(`${note}.\n`);
        return runOnce({ client, ...place, model: command.model, worktree: command.worktree, prompt, json: command.json, wait: command.wait },
          { answer: (text) => stdout.write(text), note: (text) => stderr.write(text) }, (stop) => { process.on("SIGINT", stop); process.on("SIGTERM", stop); });
      }, true);
    }
    case "list": stdout.write(`${await quick((client) => list(client, { ...command, folder: process.cwd(), columns: stdout.columns || 100 }, paint))}\n`); return 0;
    case "status": stdout.write(`${await quick((client) => status(client, { ...command, columns: stdout.columns || 100 }, paint))}\n`); return 0;
    case "add": {
      const folder = chosenFolder(command.folder);
      const project = await quick((client) => client.call<Project>("addFolder", folder));
      const inside = !project.workingDirectory || isIn(folder, project.workingDirectory);
      stdout.write(`${inside ? `${cleanLine(project.name)} is in Capsule.` : `This folder is a worktree of ${cleanLine(project.name)}, which is in Capsule already.`} Start with: capsule\n`);
      return 0;
    }
    case "open": {
      const folder = command.folder ? chosenFolder(command.folder) : process.cwd();
      await quick(async (client) => {
        const home = await homeFor(client, await client.call<Project[]>("listProjects"), folder);
        if (command.folder && !home) throw new CommandError("That folder is not a project in Capsule yet. Add it with: capsule add");
        const latest = home ? latestIn((await client.call<Session[]>("listSessions", home.project.id)).filter((item) => item.state === "active"), home, folder) : undefined;
        await client.call("showInApp", latest?.id);
      });
      return 0;
    }
  }
}

// `capsule list | head` closing early is not a failure.
stdout.on("error", (error: NodeJS.ErrnoException) => { process.exit(error.code === "EPIPE" ? 0 : 1); });
main().then((code) => { process.exitCode = code; stdout.write("", () => process.exit(code)); }, (error: unknown) => {
  if (error instanceof Declined) process.exit(0);
  stderr.write(`capsule: ${error instanceof Error ? cleanLine(error.message) : String(error)}\n`);
  if (error instanceof UsageError && !/capsule add/u.test(error.message)) stderr.write("capsule help shows what it can do.\n");
  process.exit(error instanceof UsageError ? EXIT.usage : EXIT.failed);
});
