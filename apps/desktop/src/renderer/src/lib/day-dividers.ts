/** The day a turn began, shown once where the conversation crosses into it. */
export function dayLabel(value: string, now: number = Date.now()): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const day = (item: Date) => Date.UTC(item.getFullYear(), item.getMonth(), item.getDate()) / 86_400_000;
  const today = new Date(now);
  const ago = day(today) - day(date);
  if (ago <= 0) return "Today";
  if (ago === 1) return "Yesterday";
  return date.toLocaleDateString([], { weekday: "long", month: "long", day: "numeric", ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }) });
}

/** Turn ids that open a new day. The first loaded turn has none: what came before it may be unloaded. */
export function dayBreaks(turns: readonly { id: string; at?: string }[]): Map<string, string> {
  const breaks = new Map<string, string>();
  let previous: string | undefined;
  for (const turn of turns) {
    if (!turn.at) continue;
    const day = new Date(turn.at).toDateString();
    if (previous && day !== previous) breaks.set(turn.id, turn.at);
    previous = day;
  }
  return breaks;
}
