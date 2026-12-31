import { approvalPreset, OWN_REVIEW, type AcpConfigOption, type EffectiveExtendedConfig } from "@capsule/shared";

/** What decides whether an agent judges its own actions this turn. */
export interface OwnReviewTarget {
  profile: string | undefined;
  harnessId?: string;
  options?: readonly AcpConfigOption[];
  /** The value the person picked for this conversation in Agent settings, which nothing here changes. */
  chosen?: string | boolean;
  config: Pick<EffectiveExtendedConfig, "permissions" | "hooks" | "disableAllHooks">;
}

/**
 * An agent that judges its own actions never sends the ones it allows, so a
 * rule or hook that would have stopped one could not. With any of those, the
 * agent asks about everything and Capsule answers. One that checks each step
 * against the rules needs that only for a hook.
 */
export function needsEveryRequest(config: OwnReviewTarget["config"], heedsRules = false): boolean {
  return !heedsRules && (config.permissions.deny.length > 0 || config.permissions.ask.length > 0)
    || (!config.disableAllHooks && (config.hooks.PermissionRequest ?? []).length > 0);
}

/** The agent's `permissions` value this turn needs, or undefined when it already has it or is not Capsule's to set. */
export function ownReviewChange({ profile, harnessId, options, chosen, config }: OwnReviewTarget): string | undefined {
  const review = harnessId && Object.hasOwn(OWN_REVIEW, harnessId) ? OWN_REVIEW[harnessId] : undefined;
  const option = review && options?.find((item) => item.id === "permissions");
  if (!review || !option || chosen !== undefined) return undefined;
  const offered = option.choices.some((choice) => choice.value === review.reviews);
  const wanted = approvalPreset(profile).id === "default" && offered && !needsEveryRequest(config, review.heedsRules) ? review.reviews : review.asks;
  // Any other value was set outside Capsule, such as in the agent's own settings file.
  return option.currentValue !== wanted && (option.currentValue === review.asks || option.currentValue === review.reviews) ? wanted : undefined;
}
