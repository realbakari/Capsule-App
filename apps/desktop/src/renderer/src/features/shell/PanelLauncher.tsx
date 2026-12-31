import { useRef, type KeyboardEvent } from "react";
import { delegatedTasks } from "@capsule/shared";
import { shortcutLabel } from "../../lib/keybindings";
import { workingRun } from "../../lib/side-chats";
import { useWorkspace } from "../../lib/workspace";
import { useSideChat } from "../side-chat/use-side-chat";
import { useTeams } from "../teams/Teams";
import { LineCounts } from "./LineCounts";
import { surfaceFact, type InspectorTool, type Surface, type SurfaceFacts, type SurfaceState } from "./surfaces";
import "./launcher.css";

/**
 * The panel with nothing chosen: a contents page. Each entry names a panel and
 * says what is in it now, so a look here often answers the question. The
 * letter that opens it is underlined in its name.
 */
export function PanelLauncher({ surfaces, state, lastFile, onOpen }: {
  surfaces: readonly Surface[];
  state: SurfaceState;
  lastFile?: string;
  onOpen: (tool: InspectorTool) => void;
}) {
  const { session, sessions = [], git, gitError, browserUrl, activeRun, events = [], harnessStatuses, keyBindings } = useWorkspace();
  const teams = useTeams();
  const side = useSideChat(session?.id);
  const list = useRef<HTMLDivElement>(null);
  const tasks = activeRun ? delegatedTasks(activeRun, events) : [];
  const own = new Set(tasks.flatMap((task) => [task.title, task.role]));
  const background = session ? (harnessStatuses?.[session.id]?.parsed?.background ?? []).filter((task) => !own.has(task.name)) : [];
  const facts: SurfaceFacts = {
    git, gitError, browserUrl, lastFile, simulatorAttached: state.simulatorAttached,
    side: { working: Boolean(workingRun(side)), questions: side.messages.filter((message) => message.role === "user").length },
    agentsWorking: tasks.filter((task) => task.status === "pending" || task.status === "running").length + background.length,
    compared: session?.groupId ? sessions.filter((item) => item.groupId === session.groupId && !item.forkedFrom).length : 0,
    teamMembers: teams.of(session?.id)?.team.members.length,
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const rows = Array.from(list.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
    const at = rows.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "ArrowDown" ? at + 1 : event.key === "ArrowUp" ? at - 1 : event.key === "Home" ? 0 : event.key === "End" ? -1 : undefined;
    if (next === undefined || at < 0) return;
    event.preventDefault();
    rows.at(next % rows.length)?.focus();
  };

  return (
    <div className="panel-launcher">
      <div className="panel-launcher-list" ref={list} onKeyDown={onKeyDown}>
        {surfaces.map((surface) => {
          const blocked = surface.blockedBy(state);
          const keys = surface.command ? shortcutLabel(surface.command, keyBindings) : undefined;
          const fact = blocked ?? surfaceFact(surface, facts);
          /* The row already says what an empty panel is for, so its tooltip only adds the shortcut. */
          const said = surface.detail.startsWith(fact);
          const changed = surface.tool === "review" && !blocked && !gitError && git?.dirty;
          return (
            <button
              key={surface.tool}
              type="button"
              className="panel-launcher-row"
              disabled={Boolean(blocked)}
              aria-keyshortcuts={blocked ? undefined : surface.key.toUpperCase()}
              title={blocked || (said && !keys) ? undefined : `${said ? surface.label : surface.detail}${keys ? ` (${keys})` : ""}`}
              onClick={() => onOpen(surface.tool)}
            >
              <PanelName label={surface.label} letter={blocked ? undefined : surface.key} />
              <span className="panel-launcher-fact">
                <span className="panel-launcher-now">{fact}</span>
                {changed ? <LineCounts added={git.added} removed={git.removed} /> : null}
              </span>
            </button>
          );
        })}
      </div>
      <p className="panel-launcher-hint" aria-hidden>Press an <u>underlined</u> letter to open a panel.</p>
    </div>
  );
}

/** The name whole for a screen reader, which would otherwise read the underlined letter apart. */
function PanelName({ label, letter }: { label: string; letter?: string }) {
  const at = letter ? label.toLowerCase().indexOf(letter) : -1;
  if (at < 0) return <span className="panel-launcher-name">{label}</span>;
  return (
    <span className="panel-launcher-name">
      <span className="sr-only">{label}</span>
      <span aria-hidden>{label.slice(0, at)}<u>{label[at]}</u>{label.slice(at + 1)}</span>
    </span>
  );
}
