import type { GitPullRequestStack, GitPullRequestStackLayer } from "./types.js";

export function stackLayerState(state: string): "open" | "merged" | "closed" {
  const value = state.trim().toLowerCase();
  if (value === "merged") return "merged";
  if (value === "closed") return "closed";
  return "open";
}

/** Every layer from the base through `number`, which is what a stack merge lands: all open and none a draft, or nothing. */
export function mergeLayersThrough(
  stack: GitPullRequestStack,
  number: number,
): GitPullRequestStackLayer[] | undefined {
  const index = stack.layers.findIndex((layer) => layer.number === number);
  if (index < 0) return undefined;
  const slice = stack.layers.slice(0, index + 1);
  if (slice.some((layer) => stackLayerState(layer.state) !== "open" || layer.isDraft)) {
    return undefined;
  }
  return slice;
}
