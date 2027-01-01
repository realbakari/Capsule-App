import { formatDuration, type ApprovalRequest, type LogNote, type RemoteAccess, type Run, type UpdateCheck } from "@capsule/shared";

interface Devices { reach?: RemoteAccess; devices?: ReadonlyArray<{ id: string; label: string }> }
/** As Settings names them. */
const REACH: Record<RemoteAccess, string | undefined> = { off: undefined, loopback: "This computer", network: "This network" };
const APPROVAL_ENDED = { approved_once: "Allowed once", approved_session: "Allowed for the conversation", denied: "Denied", cancelled: "Withdrawn" } as const;
const TURN_ENDED: Partial<Record<Run["status"], { said: string; level?: LogNote["level"] }>> = {
  completed: { said: "finished" }, failed: { said: "failed", level: "error" }, cancelled: { said: "was stopped" },
};

/**
 * Writes what happens in Capsule as sentences: who did what, how long it took and why it failed.
 * What was asked, answered or run is left out, because the log goes into bug reports.
 */
export class ActivityLog {
  private readonly turns = new Set<string>();
  private readonly approvals = new Set<string>();
  /** Paired devices by id, once somebody has listed them. */
  private known?: Map<string, string>;
  private updating = "";
  private reach: string | undefined;

  constructor(private readonly write: (note: LogNote) => void, private readonly nameOf: (agentId: string) => string) {}

  turn(run: Run): void {
    const about = { area: "turn", sessionId: run.sessionId } as const;
    const ended = TURN_ENDED[run.status];
    if (!ended) {
      if (run.status !== "running" || this.turns.has(run.id)) return;
      this.turns.add(run.id);
      this.write({ ...about, text: `${this.nameOf(run.agentId)} started a turn${run.model ? ` with ${run.model}` : ""}` });
    } else if (this.turns.delete(run.id)) {
      const took = Date.parse(run.completedAt ?? run.updatedAt) - Date.parse(run.createdAt);
      this.write({ ...about, level: ended.level ?? "info", text: `${this.nameOf(run.agentId)} ${ended.said} ${took < 1000 ? "at once" : `after ${formatDuration(took)}`}`, detail: run.status === "failed" ? run.error : undefined });
    }
  }

  approval({ id, status, agentName, action, sessionId }: ApprovalRequest, inSession = sessionId): void {
    const about = { area: "approval", sessionId: inSession } as const;
    if (status === "pending") {
      if (this.approvals.has(id)) return;
      this.approvals.add(id);
      this.write({ ...about, text: `${agentName} asked for approval`, detail: action });
    } else if (this.approvals.delete(id)) this.write({ ...about, text: `${APPROVAL_ENDED[status]}: ${agentName}’s request` });
  }

  update({ state, latest, detail, waiting, retry }: UpdateCheck): void {
    const now = [state, latest, waiting, detail].join("\n");
    if (now === this.updating || ["checking", "unknown", "up-to-date", "no-releases"].includes(state)) return;
    // Progress is not news, and a check that could not reach the internet says nothing about this computer.
    const quiet = state === "unreachable" && retry !== "check";
    this.updating = now;
    if (quiet) return;
    const version = latest ? `Capsule ${latest}` : "The update";
    const failed = retry && detail ? { text: `Could not ${{ check: "check for updates", download: `download ${version}`, install: `restart to install ${version}` }[retry]}`, detail } : undefined;
    const said: Partial<Record<UpdateCheck["state"], string>> = {
      "update-available": `${version} is available`, downloading: `Downloading ${version}`, installing: `Restarting to install ${version}`,
      "ready-to-install": waiting ? `${version} installs when ${waiting}` : `${version} is ready to install`,
    };
    const text = said[state];
    if (failed ?? text) this.write({ area: "update", ...(failed ?? { text: text! }) });
  }

  /** Without `devices` nobody could say which are paired, as when other devices cannot connect. That removes none. */
  devices({ reach = "off", devices }: Devices): void {
    const first = this.reach === undefined;
    if (this.reach !== reach && !(first && reach === "off")) this.write({ area: "device", text: reach === "off" ? "Remote access turned off" : "Remote access turned on", detail: REACH[reach] });
    this.reach = reach;
    if (!devices) return;
    const before = this.known;
    this.known = new Map(devices.map(({ id, label }) => [id, label]));
    if (!before) return;
    for (const [id, label] of this.known) if (!before.has(id)) this.write({ area: "device", text: `${label} was paired` });
    for (const [id, label] of before) if (!this.known.has(id)) this.write({ area: "device", text: `${label} was removed` });
  }

  /** Something the window asked for that did not work. `channel` is what it asked, as code. */
  refused(channel: string, error: unknown): void {
    this.write({ area: "window", level: "warn", text: `Did not work: ${channel.replace(/^.*:/u, "").replace(/([a-z])([A-Z])/gu, "$1 $2").toLowerCase()}`, detail: error instanceof Error ? error.message : String(error) });
  }
}
