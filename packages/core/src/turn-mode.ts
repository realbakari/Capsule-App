import {
  actModeValue,
  needsPlanInstruction,
  planModeSupport,
  type AcpConfigOption,
  type PlanModeSupport,
  type PlanRoute,
  type TurnMode,
} from "@capsule/shared";

/** What the engine knows about the agent carrying this turn, and how to change its mode. */
export interface TurnModeTarget {
  route: PlanRoute;
  harnessId?: string;
  harnessName?: string;
  /** Read only when a switch might be needed: on the Gateway it costs a status round trip. */
  readOptions(): Promise<{ options?: AcpConfigOption[]; reported: boolean }>;
  setMode(optionId: string, value: string): Promise<void>;
  /** Capsule switched this agent to plan for an earlier turn, so an Act turn must switch it back. */
  switchedToPlan: boolean;
  /** The mode to go back to for an Act turn: the one held before the plan, or the one the user saved. */
  savedActValue?(optionId: string): string | boolean | undefined;
}

/** The mode an agent was in when Capsule put it in plan. */
export interface HeldMode {
  optionId: string;
  value: string;
  planValue: string;
}

export interface CarriedTurnMode {
  support: PlanModeSupport;
  /** The prompt needs the plan instruction ahead of it. */
  instruction: boolean;
  /** The agent is left in its plan mode after this call. */
  inPlan: boolean;
  /** Set when this call took the agent out of a mode to plan. */
  heldMode?: HeldMode;
  /** A line for the run's event log, or undefined for an ordinary Act turn. */
  event?: { message: string; data: Record<string, unknown> };
}

/**
 * Put the agent in the right mode for this turn. A failed switch to plan falls
 * back to asking, and the event log says so, rather than running unplanned.
 */
export async function carryTurnMode(mode: TurnMode, target: TurnModeTarget): Promise<CarriedTurnMode> {
  const needOptions = target.route !== "mock" && (mode === "plan" || target.switchedToPlan || target.route === "direct");
  const read = needOptions ? await target.readOptions().catch(() => ({ options: undefined, reported: false })) : { options: undefined, reported: false };
  const support = planModeSupport({ harnessId: target.harnessId, harnessName: target.harnessName, route: target.route, options: read.options, reported: read.reported });
  const carrier = support.carrier;
  const option = carrier.kind === "agent-mode" ? read.options?.find((item) => item.id === carrier.optionId) : undefined;
  const data = { turnMode: mode, carrier: carrier.kind, enforced: support.enforced };
  if (mode === "plan") {
    let heldMode: HeldMode | undefined;
    if (carrier.kind === "agent-mode" && option && option.currentValue !== carrier.planValue) {
      const held = option.currentValue;
      try { await target.setMode(carrier.optionId, carrier.planValue); }
      catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        return { support, instruction: true, inPlan: false,
          event: { message: `Plan mode: could not switch ${target.harnessName ?? "the agent"} to its plan mode (${reason}). Asked it to plan instead; not enforced.`, data: { ...data, enforced: false, error: reason } } };
      }
      if (held) heldMode = { optionId: carrier.optionId, value: held, planValue: carrier.planValue };
    }
    return { support, instruction: needsPlanInstruction(support), inPlan: carrier.kind === "agent-mode", ...(heldMode ? { heldMode } : {}),
      event: { message: `Plan mode: ${support.label}`, data } };
  }
  const inPlan = option ? option.currentValue === (carrier.kind === "agent-mode" ? carrier.planValue : undefined) : target.switchedToPlan;
  if (carrier.kind === "agent-mode" && option && inPlan) {
    const value = actModeValue(option, carrier.planValue, target.savedActValue?.(carrier.optionId));
    if (value) {
      // Sent anyway, the prompt would be planned instead of done, so the turn stops here.
      try { await target.setMode(carrier.optionId, value); }
      catch (error) {
        throw new Error(`Could not switch ${target.harnessName ?? "the agent"} out of its plan mode, so your message wasn't sent: ${error instanceof Error ? error.message : String(error)}`);
      }
      return { support, instruction: false, inPlan: false, event: { message: `Act mode: switched ${target.harnessName ?? "the agent"} out of its plan mode`, data } };
    }
  }
  return { support, instruction: false, inPlan: false };
}
