import { describe, expect, it } from "vitest";
import type { AcpConfigOption } from "@capsule/shared";
import { needsEveryRequest, ownReviewChange, type OwnReviewTarget } from "./own-review.js";

const permissions = (currentValue: string, ...values: string[]): AcpConfigOption[] => [{ id: "permissions", category: "permissions", name: "Permissions", currentValue, choices: values.map((value) => ({ value, name: value })) }];
const claude = (current: string) => permissions(current, "default", "acceptEdits", "bypassPermissions", "auto");
const rule = (value: string) => ({ value, source: { scope: "user" } });
const config = (more: object = {}) => ({ permissions: { allow: [], ask: [], deny: [] }, hooks: {}, disableAllHooks: false, ...more }) as unknown as OwnReviewTarget["config"];
const change = (more: Partial<OwnReviewTarget>) => ownReviewChange({ profile: "default", harnessId: "claude", options: claude("default"), config: config(), ...more });

describe("an agent's own review", () => {
  it("is on under Auto and off under Ask and Full", () => {
    expect(change({})).toBe("auto");
    expect(change({ options: claude("auto") })).toBeUndefined();
    for (const profile of ["strict", "approve-all"]) expect(change({ profile, options: claude("auto") })).toBe("default");
    expect(change({ harnessId: "codex", options: permissions("supervised", "supervised", "auto", "full-access") })).toBe("auto");
  });

  it("is off while a rule or a hook has to see each request", () => {
    const list = (more: object) => config({ permissions: { allow: [], ask: [], deny: [], ...more } });
    const codex = (held: OwnReviewTarget["config"], current: string) => change({ config: held, harnessId: "codex", options: permissions(current, "supervised", "auto", "full-access") });
    for (const held of [list({ deny: [rule("execute(git push *)")] }), list({ ask: [rule("edit(.env)")] }), config({ hooks: { PermissionRequest: [{}] } })]) {
      expect(needsEveryRequest(held)).toBe(true);
      expect(codex(held, "supervised")).toBeUndefined();
      expect(codex(held, "auto")).toBe("supervised");
      // Claude holds each step against the rules before it judges it, so only a hook takes the judging away.
      expect(change({ config: held })).toBe(held.hooks.PermissionRequest ? undefined : "auto");
      expect(change({ config: held, options: claude("auto") })).toBe(held.hooks.PermissionRequest ? "default" : undefined);
    }
    for (const free of [list({ allow: [rule("execute(ls *)")] }), config({ hooks: { TurnEnd: [{}] } }), config({ hooks: { PermissionRequest: [{}] }, disableAllHooks: true })]) expect(needsEveryRequest(free)).toBe(false);
  });

  it("leaves a value the person chose, one set outside Capsule, and an agent or model without a review", () => {
    expect(change({ chosen: "default" })).toBeUndefined();
    expect(change({ options: claude("acceptEdits") })).toBeUndefined();
    expect(change({ options: permissions("default", "default", "acceptEdits") })).toBeUndefined();
    expect(change({ harnessId: "grok", options: permissions("ask", "ask", "auto") })).toBeUndefined();
    expect(change({ options: undefined })).toBeUndefined();
  });
});
