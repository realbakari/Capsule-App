import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

const MAX_OPENED = 500;

/**
 * What the reader has opened or closed, by message, turn or tool. A turn far
 * from the view is unmounted, and without this it came back closed. Kept in
 * memory only, for the conversation that is open.
 */
export class OpenedRows {
  private readonly rows = new Map<string, boolean>();
  private scope: string | undefined;

  /** Starts over when another conversation opens. */
  enter(scope: string | undefined): void {
    if (scope === this.scope) return;
    this.scope = scope;
    this.rows.clear();
  }
  get(key: string): boolean | undefined { return this.rows.get(key); }
  set(key: string, open: boolean): void {
    this.rows.delete(key);
    this.rows.set(key, open);
    if (this.rows.size > MAX_OPENED) this.rows.delete(this.rows.keys().next().value!);
  }
}

export const openedRows = new OpenedRows();

/**
 * `useState` for a disclosure that keeps its place while its turn is unmounted.
 * One that goes on to show something else, as the live line does with each
 * step, starts from what is known about the new one.
 */
export function useOpened(key: string | undefined, initial = false): [boolean, Dispatch<SetStateAction<boolean>>] {
  const known = () => (key ? openedRows.get(key) : undefined) ?? initial;
  const [start, setStart] = useState(() => ({ key, open: known() }));
  const [open, setOpen] = useState(start.open);
  const moved = start.key !== undefined && start.key !== key;
  const shown = moved ? known() : open;
  if (moved) { setStart({ key, open: shown }); setOpen(shown); }
  else if (start.key !== key) setStart({ key, open: start.open });
  useEffect(() => {
    if (key && start.key === key && (shown !== start.open || openedRows.get(key) !== undefined)) openedRows.set(key, shown);
  }, [key, shown, start]);
  return [shown, setOpen];
}
