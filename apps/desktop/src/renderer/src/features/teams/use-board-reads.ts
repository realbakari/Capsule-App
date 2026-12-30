import { useEffect, useRef } from "react";
import { useWorkspace } from "../../lib/workspace";

const CHANGES = new Set(["teams-updated", "sessions-updated", "follow-ups-updated"]);

/** Read something kept on a board now, again when `key` changes, and whenever the board or a member's turn changes. */
export function useBoardReads<T>(read: () => Promise<T> | undefined, place: (value: T) => void, key?: unknown, failed?: (error: unknown) => void) {
  const { api } = useWorkspace();
  const latest = useRef({ read, place, failed });
  latest.current = { read, place, failed };
  useEffect(() => {
    let asked = 0, timer: ReturnType<typeof setTimeout> | undefined;
    const go = () => {
      const mine = ++asked;
      void latest.current.read()?.then((value) => { if (mine === asked) latest.current.place(value); }, (error: unknown) => { if (mine === asked) latest.current.failed?.(error); });
    };
    /* A turn announces itself many times a second; one read per burst is enough. */
    const soon = () => { clearTimeout(timer); timer = setTimeout(go, 150); };
    go();
    const offState = api.on("state", (payload) => { if (CHANGES.has((payload as { command?: string }).command ?? "")) soon(); });
    const offRun = api.on("run", soon);
    return () => { asked = -1; clearTimeout(timer); offState(); offRun(); };
  }, [api, key]);
}
