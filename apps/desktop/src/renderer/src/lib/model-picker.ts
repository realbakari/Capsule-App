/** How many agents sit beside the model list; the rest are under "…". */
const RAIL_AGENTS = 4;

/** The agent in use, then the ones that can start, the recently used first among each. */
export function railAgents<T extends { id: string; readiness?: string }>(agents: readonly T[], current: string, recent: readonly string[] = []): T[] {
  const rank = (item: T): number => item.id === current ? 0 : item.readiness === "ready" ? 1 : 2;
  const used = (item: T): number => { const at = recent.indexOf(item.id); return at < 0 ? recent.length : at; };
  return [...agents].sort((a, b) => rank(a) - rank(b) || used(a) - used(b)).slice(0, RAIL_AGENTS);
}

export function matchesEveryWord(text: string, query: string): boolean {
  const haystack = text.toLowerCase();
  return query.toLowerCase().split(/\s+/u).every((word) => haystack.includes(word));
}

/** The models to list. An older model stays out until it is asked for, unless it is the one in use. */
export function shownModels<T extends { modelId: string; name: string; isLegacy?: boolean }>(models: readonly T[], view: {
  query: string; current: string; favoritesOnly: boolean; showLegacy: boolean; favorite: (id: string) => boolean;
}): T[] {
  const query = view.query.trim();
  return models.filter((model) => (!view.favoritesOnly || view.favorite(model.modelId))
    && (!model.isLegacy || view.showLegacy || Boolean(query) || model.modelId === view.current)
    && matchesEveryWord(`${model.name} ${model.modelId}`, query));
}
