import { realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { agentEnabled, harnessCanStart, type Agent, type AgentOverrides, type HarnessStatus, type Project, type RunStatus, type Session } from "@capsule/shared";
import { CommandError } from "./client.js";

const real = (folder: string) => { try { return realpathSync(folder); } catch { return path.resolve(folder); } };
export const isFolder = (value: string) => { try { return statSync(value).isDirectory(); } catch { return false; } };

/** The project a folder is in: the deepest one, so a project inside another wins. */
export function projectFor(projects: readonly Project[], folder: string): Project | undefined {
  const target = real(folder);
  let best: { project: Project; length: number } | undefined;
  for (const project of projects) {
    for (const root of [project.workingDirectory, ...(project.extraFolders ?? [])]) {
      if (!root) continue;
      const base = real(root);
      if (target !== base && !target.startsWith(base.endsWith(path.sep) ? base : base + path.sep)) continue;
      if (!best || base.length > best.length) best = { project, length: base.length };
    }
  }
  return best?.project;
}

export function chosenFolder(named: string | undefined): string {
  const folder = path.resolve(named ?? process.cwd());
  if (!isFolder(folder)) throw new CommandError(`There is no folder at ${folder}.`);
  return folder;
}

export const tilde = (folder: string) => { const home = homedir(); return folder === home ? "~" : folder.startsWith(home + path.sep) ? `~${folder.slice(home.length)}` : folder; };

/** The short name a conversation goes by here: enough of its id to be the only one. */
export const shortId = (id: string) => id.replace(/^[a-z]+_/iu, "").replaceAll("-", "").slice(0, 8);
export function findSession(sessions: readonly Session[], wanted: string): Session {
  const needle = wanted.toLowerCase();
  const found = sessions.filter((session) => session.id === wanted || (needle.length >= 4 && session.id.replace(/^[a-z]+_/iu, "").replaceAll("-", "").toLowerCase().startsWith(needle)));
  if (found.length === 1) return found[0]!;
  throw new CommandError(found.length ? `More than one conversation starts with ${wanted}. Use more of the id.` : `There is no conversation ${wanted}. capsule list shows them.`);
}

/** One agent a conversation can start with. `why` says what stops one that is not ready. */
export interface AgentChoice { id: string; name: string; ready: boolean; why?: string }
export const isReady = (agent: AgentChoice) => agent.ready;

/** Coding agents first, then the others the app knows. */
export function agentChoices(coding: readonly HarnessStatus[], others: readonly Pick<Agent, "id" | "name">[], overrides?: AgentOverrides): AgentChoice[] {
  const known = new Set(coding.map((agent) => agent.id as string));
  return [
    ...coding.map((agent) => ({ id: agent.id, name: agent.name, ready: harnessCanStart(agent) && agentEnabled(overrides, agent.id), why: !agentEnabled(overrides, agent.id) ? "Turned off in Settings" : agent.readiness === "needs_login" ? "Sign in first" : agent.readiness === "gateway_offline" ? "Gateway is offline" : "Not set up" })),
    ...others.filter((agent) => !known.has(agent.id)).map((agent) => ({ id: agent.id, name: agent.name, ready: true })),
  ];
}

/** An agent by the name a person would type: its id, its command or its label. */
export function findAgent(agents: readonly AgentChoice[], wanted: string): AgentChoice {
  const plain = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/gu, "");
  const needle = plain(wanted);
  const exact = agents.find((agent) => plain(agent.id) === needle || plain(agent.name) === needle);
  const close = exact ? [exact] : agents.filter((agent) => plain(agent.name).startsWith(needle) || plain(agent.id).startsWith(needle));
  const found = close.length === 1 ? close[0] : undefined;
  if (!found) throw new CommandError(`${close.length ? `More than one agent matches ${wanted}` : `There is no agent named ${wanted}`}. Ready to use: ${agents.filter(isReady).map((agent) => agent.id).join(", ") || "none yet"}.`);
  if (!isReady(found)) throw new CommandError(`${found.name} is not ready: ${(found.why ?? "not set up").toLowerCase()}. Capsule’s settings, under Agents, has the steps.`);
  return found;
}

/** The agent for a new conversation: the project's own, the one used last here, then the first that is ready. */
export function usualAgent(agents: readonly AgentChoice[], project: Project, sessions: readonly Session[], standard?: string): AgentChoice | undefined {
  const ready = agents.filter(isReady);
  const last = [...sessions].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  for (const id of [project.defaultAgentId, standard, ...last.map((session) => session.harnessId ?? session.agentId)]) {
    const found = ready.find((agent) => agent.id === id);
    if (found) return found;
  }
  return ready[0];
}

/** What to say when a new conversation does not start with the agent chosen for this project, or in Settings. */
export function passedOver(agents: readonly AgentChoice[], project: Project, used: AgentChoice, standard?: string): string | undefined {
  const wanted = agents.find((agent) => agent.id === (project.defaultAgentId ?? standard));
  return wanted && wanted.id !== used.id && !isReady(wanted) ? `${wanted.name} is not ready: ${(wanted.why ?? "not set up").toLowerCase()}. Using ${used.name}` : undefined;
}

const WORKING: ReadonlySet<RunStatus> = new Set<RunStatus>(["queued", "running", "waiting", "approval_required"]);
export const isWorking = (status: RunStatus | undefined) => status !== undefined && WORKING.has(status);
