import { describe, expect, it } from "vitest";
import type { TeamMember } from "@capsule/shared";
import { give, isGiven } from "./given.js";

const member = (more: Partial<TeamMember> = {}): TeamMember => ({ sessionId: "one", name: "claude", harnessId: "claude", readTo: 3, ...more });

describe("messages given to a channel member", () => {
  it("joins numbers that touch, and changes nothing it was handed", () => {
    const me = member({ given: [[0, 3], [8, 9]] });
    expect(give(me, [7, 4, 12, 9])).toEqual([[0, 4], [7, 9], [12, 12]]);
    expect(me.given).toEqual([[0, 3], [8, 9]]);
  });

  it("starts a member saved before from where it had read", () => {
    const me = member({ seen: [6] });
    expect([3, 4, 6].map((seq) => isGiven(me, seq))).toEqual([true, false, true]);
    expect(give(me, [5])).toEqual([[0, 3], [5, 6]]);
  });
});
