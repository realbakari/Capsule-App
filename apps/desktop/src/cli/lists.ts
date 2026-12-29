import type { ApprovalRequest, Project, Run, Session } from "@capsule/shared";
import { sessionItems } from "./chat.js";
import { CommandError, type Client } from "./client.js";
import { isWorking, shortId } from "./folder.js";
import type { Paint } from "./palette.js";
import { ago, cleanLine, pad, truncate, width } from "./text.js";
import { homeOf, severalProjects } from "./worktree.js";

const read = async (client: Client) => {
  const [projects, sessions, runs, pending] = await Promise.all([client.call<Project[]>("listProjects"), client.call<Session[]>("listSessions"), client.call<Run[]>("listLatestRuns"), client.call<ApprovalRequest[]>("listApprovals", "pending")]);
  return { projects, sessions: sessions.filter((session) => session.state === "active" && !session.temporary), runs, pending };
};
const state = (session: Session, runs: readonly Run[], pending: readonly ApprovalRequest[]) => pending.some((item) => item.sessionId === session.id) ? "waiting" : isWorking(runs.find((run) => run.sessionId === session.id)?.status) ? "working" : runs.find((run) => run.sessionId === session.id)?.status ?? "new";
const asJson = (session: Session, projects: readonly Project[], runs: readonly Run[], pending: readonly ApprovalRequest[]) => ({
  id: session.id, title: session.title, project: projects.find((project) => project.id === session.projectId)?.name, folder: session.workingDirectory ?? projects.find((project) => project.id === session.projectId)?.workingDirectory,
  agent: session.harnessId ?? session.agentId, status: state(session, runs, pending), updatedAt: session.updatedAt,
});

function rows(sessions: readonly Session[], runs: readonly Run[], pending: readonly ApprovalRequest[], columns: number, paint: Paint): string[] {
  return sessionItems(sessions, runs, pending).map(({ value, label, note = "", tone }) => {
    const right = (tone ? paint[tone] : paint.muted)(note);
    const size = Math.min(100, columns) - 14 - width(note);
    return `  ${paint.muted(shortId(value.id))}  ${pad(truncate(cleanLine(label), size), size)}  ${right}`;
  });
}

export async function list(client: Client, options: { all: boolean; json: boolean; folder: string; columns: number }, paint: Paint): Promise<string> {
  const { projects, sessions, runs, pending } = await read(client);
  const here = options.all ? undefined : (await homeOf(projects, () => client.call<Session[]>("listSessions"), options.folder, (several) => Promise.reject(new CommandError(cleanLine(severalProjects(several))))))?.project;
  const shown = here ? sessions.filter((session) => session.projectId === here.id) : options.all ? sessions : [];
  if (options.json) return JSON.stringify([...shown].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((session) => asJson(session, projects, runs, pending)), null, 2);
  if (!options.all && !here) return "This folder is not a project in Capsule yet. capsule add adds it, and capsule list --all shows every project.";
  if (!shown.length) return "No conversations here yet. Start one with capsule.";
  const groups = (options.all ? projects : [here!]).map((project) => ({ project, sessions: shown.filter((session) => session.projectId === project.id) })).filter((group) => group.sessions.length);
  return ["", ...groups.flatMap(({ project, sessions: own }) => [`  ${paint.bold(cleanLine(project.name))}`, "", ...rows(own, runs, pending, options.columns, paint), ""]), `  ${paint.muted("Open one with")} capsule -s <id>`, ""].join("\n");
}

export async function status(client: Client, options: { json: boolean; columns: number }, paint: Paint): Promise<string> {
  const { projects, sessions, runs, pending } = await read(client);
  const active = sessions.filter((session) => ["waiting", "working"].includes(state(session, runs, pending)));
  if (options.json) return JSON.stringify({ version: client.version, conversations: active.map((session) => asJson(session, projects, runs, pending)) }, null, 2);
  if (!active.length) return `\n  ${paint.green("⠿")} Nothing is running, and nothing waits for you.\n`;
  const waiting = active.filter((session) => state(session, runs, pending) === "waiting").length;
  const working = active.length - waiting;
  const summary = [waiting ? paint.yellow(`${waiting} waiting for you`) : "", working ? paint.green(`${working} working`) : ""].filter(Boolean).join(paint.muted(" · "));
  return ["", `  ${summary}`, "", ...sessionItems(active, runs, pending).map(({ value, label, note = "", tone }) => {
    const project = cleanLine(projects.find((item) => item.id === value.projectId)?.name ?? "");
    const age = ago(runs.find((run) => run.sessionId === value.id)?.createdAt ?? value.updatedAt);
    return `  ${paint.muted(shortId(value.id))}  ${truncate(cleanLine(label), Math.min(60, options.columns - 40))}  ${paint.muted(project)}  ${(tone ? paint[tone] : paint.muted)(`${note} ${age}`)}`;
  }), ""].join("\n");
}
