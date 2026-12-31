import { describe, expect, it } from "vitest";
import {
  APPROVAL_PRESETS,
  approvalCarrier,
  approvalOptionDetail,
  approvalPreset,
  directApprovalDecision,
} from "./approval-presets.js";
import { HARNESS_PERMISSION_PROFILES, PRESET_HARNESSES } from "./harness.js";
import { isInsideFolder } from "./paths.js";

describe("approval presets", () => {
  it("labels every stored profile, in Ask, Auto, Full order", () => {
    expect(APPROVAL_PRESETS.map((preset) => preset.label)).toEqual(["Ask", "Auto", "Full"]);
    expect(APPROVAL_PRESETS.map((preset) => preset.id).sort()).toEqual([...HARNESS_PERMISSION_PROFILES].sort());
  });

  it("reads an unknown or missing profile as Auto", () => {
    expect(approvalPreset(undefined).label).toBe("Auto");
    expect(approvalPreset("deny-all").label).toBe("Auto");
  });

  it("gives every harness a decision on every route", () => {
    for (const harness of PRESET_HARNESSES) {
      for (const route of ["direct", "gateway", "mock"] as const) {
        for (const preset of APPROVAL_PRESETS) {
          const carrier = approvalCarrier(preset.id, { route, harnessId: harness.id });
          expect(carrier.detail.length, `${harness.id} ${route} ${preset.label}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it("says plainly that the Gateway refuses rather than asks, and that Auto runs commands there", () => {
    expect(approvalCarrier("strict", { route: "gateway", harnessId: "claude" })).toMatchObject({ carry: "approximated" });
    expect(approvalCarrier("strict", { route: "gateway" }).detail).toMatch(/refuses what needs approval/);
    expect(approvalCarrier("default", { route: "gateway" }).detail).toMatch(/commands run without asking too/);
    expect(approvalCarrier("approve-all", { route: "gateway" }).carry).toBe("enforced");
  });

  it("enforces direct presets for Claude Code and names its matching modes", () => {
    expect(approvalCarrier("strict", { route: "direct", harnessId: "claude" })).toMatchObject({ carry: "enforced", agentMode: "default" });
    expect(approvalCarrier("default", { route: "direct", harnessId: "claude" })).toMatchObject({ carry: "enforced", agentMode: "auto" });
    expect(approvalCarrier("approve-all", { route: "direct", harnessId: "claude" })).toMatchObject({ carry: "enforced", agentMode: "bypassPermissions" });
  });

  it("enforces every preset for Codex, which works inside a sandbox under Auto", () => {
    expect(approvalCarrier("strict", { route: "direct", harnessId: "codex" })).toMatchObject({ carry: "enforced", agentMode: "supervised" });
    expect(approvalCarrier("default", { route: "direct", harnessId: "codex" })).toMatchObject({ carry: "enforced", agentMode: "auto", detail: expect.stringMatching(/sandbox around the folder/) });
    expect(approvalCarrier("approve-all", { route: "direct", harnessId: "codex" })).toMatchObject({ carry: "enforced", agentMode: "full-access" });
  });

  it("approximates Ask and Auto for agents whose modes Capsule does not know", () => {
    const carrier = approvalCarrier("default", { route: "direct", harnessId: "grok" });
    expect(carrier.carry).toBe("approximated");
    expect(carrier.agentMode).toBeUndefined();
  });

  it("does not claim the demo runtime carries a preset", () => {
    expect(approvalCarrier("approve-all", { route: "mock" }).carry).toBe("not-carried");
    expect(approvalOptionDetail("approve-all", { route: "mock" })).toMatch(/^Nothing asks\..*Not carried here:/);
    expect(approvalOptionDetail("strict", { route: "direct", harnessId: "grok" })).toMatch(/^Every edit and command asks first\. The agent’s own mode decides/);
  });

  it("keeps an enforced row to the summary, without the agent's mode id", () => {
    expect(approvalOptionDetail("approve-all", { route: "direct", harnessId: "claude" }))
      .toBe("Nothing asks. The agent edits and runs commands on its own.");
  });
});

describe("direct approval decisions", () => {
  const root = "/work/app";

  it("asks for everything under Ask and allows everything under Full", () => {
    expect(directApprovalDecision("strict", { kind: "read", locations: ["/work/app/a.ts"] }, root)).toBe("ask");
    expect(directApprovalDecision("approve-all", { kind: "execute", locations: [] }, root)).toBe("allow");
    expect(directApprovalDecision("approve-all", { locations: ["/etc/hosts"] }, undefined)).toBe("allow");
    // The agent itself stopped at this one, though it was told to ask nothing.
    expect(directApprovalDecision("approve-all", { kind: "execute", locations: [], wipes: true }, root)).toBe("ask");
  });

  it("allows reads and edits inside the workspace under Auto", () => {
    expect(directApprovalDecision("default", { kind: "read", locations: ["/work/app/src/a.ts"] }, root)).toBe("allow");
    for (const file of [".env", ".env.local", "certs/site.pem", "id_ed25519"]) for (const kind of ["read", "edit"]) expect(directApprovalDecision("default", { kind, locations: [`${root}/${file}`] }, root), file).toBe("ask");
    for (const file of [".env.example", ".env.local.sample", "src/env.ts"]) expect(directApprovalDecision("default", { kind: "read", locations: [`${root}/${file}`] }, root), file).toBe("allow");
    for (const [command, decision] of [["cat .env", "ask"], ["cp .env x", "ask"], ["cat .env.example", "allow"], ["grep '.env' README.md", "allow"]] as const) expect(directApprovalDecision("default", { kind: "execute", locations: [], command }, root), command).toBe(decision);
    expect(directApprovalDecision("default", { kind: "think", locations: [] }, root)).toBe("allow");
    expect(directApprovalDecision("default", { kind: "edit", locations: ["/work/app/src/a.ts", "src/b.ts"] }, root)).toBe("allow");
    expect(directApprovalDecision("default", { kind: "move", locations: ["/work/app/a", "/work/app/b"] }, root)).toBe("allow");
  });

  it("reads the project's other folders under Auto, and asks before changing them", () => {
    const answer = (kind: string, ...locations: string[]) => directApprovalDecision("default", { kind, locations }, root, ["/work/docs"]);
    expect(["read", "search"].map((kind) => answer(kind, "/work/docs/a.md", "src/b.ts"))).toEqual(["allow", "allow"]);
    for (const [kind, location] of [["edit", "/work/docs/a.md"], ["delete", "/work/docs/a.md"], ["read", "/work/docs/.env"], ["read", "/work/docs/../other/a.md"], ["read", "/work/docs-old/a.md"]] as const) expect(answer(kind, location), `${kind} ${location}`).toBe("ask");
    expect(directApprovalDecision("strict", { kind: "read", locations: ["/work/docs/a.md"] }, root, ["/work/docs"])).toBe("ask");
    // A relative path is the agent's own folder's: this one is /work/docs/a.md, not /data/docs/a.md.
    expect(directApprovalDecision("default", { kind: "read", locations: ["../docs/a.md"] }, root, ["/data/docs"])).toBe("ask");
  });

  it("asks under Auto for commands, fetches, unknown kinds and anything outside the workspace", () => {
    expect(directApprovalDecision("default", { kind: "execute", locations: ["/work/app"] }, root)).toBe("ask");
    expect(directApprovalDecision("default", { kind: "fetch", locations: [] }, root)).toBe("ask");
    expect(directApprovalDecision("default", { locations: ["/work/app/a.ts"] }, root)).toBe("ask");
    expect(directApprovalDecision("default", { kind: "read", locations: ["/work/other/a.ts"] }, root)).toBe("ask");
    expect(directApprovalDecision("default", { kind: "edit", locations: ["/work/app/../secrets"] }, root)).toBe("ask");
    expect(directApprovalDecision("default", { kind: "edit", locations: ["/work/app/a.ts", "/tmp/x"] }, root)).toBe("ask");
  });

  it("runs everyday commands and opens plain pages under Auto, and asks about the rest", () => {
    const run = (command: string, more = {}) => directApprovalDecision("default", { kind: "execute", locations: [root], command, ...more }, root);
    expect([run("pnpm test"), run("rm -rf build"), run("pnpm test", { locations: ["/tmp"] })]).toEqual(["allow", "ask", "ask"]);
    expect(directApprovalDecision("default", { kind: "fetch", locations: [], url: "https://example.com/docs" }, root)).toBe("allow");
    expect(directApprovalDecision("default", { kind: "fetch", locations: [], url: "https://example.com/?q=a" }, root)).toBe("ask");
    expect(directApprovalDecision("strict", { kind: "execute", locations: [], command: "ls" }, root)).toBe("ask");
  });

  it("asks under Auto to delete, to change what runs later, while planning, and when the agent insists", () => {
    const decide = (ask: object) => directApprovalDecision("default", { kind: "edit", locations: ["/work/app/a.ts"], ...ask }, root);
    expect(decide({})).toBe("allow");
    expect(decide({ kind: "delete" })).toBe("ask");
    expect(decide({ locations: ["/work/app/.git/hooks/pre-commit"] })).toBe("ask");
    expect(decide({ planning: true })).toBe("ask");
    expect(decide({ insists: true })).toBe("ask");
    expect(decide({ kind: "read", planning: true })).toBe("allow");
    // Looking at the work is what planning and reviewing are; running it is not.
    const run = (command: string) => decide({ kind: "execute", locations: [], command, planning: true });
    expect([run("git diff HEAD~1"), run("rg total src"), run("pnpm test"), run("cat ../other/a.ts"), run("touch a")]).toEqual(["allow", "allow", "ask", "ask", "ask"]);
  });

  it("uses Capsule's own board and notes without asking, and no other server's tools", () => {
    const tool = (profile: string, ownTool: string, more = {}) => directApprovalDecision(profile, { kind: "other", locations: [], ownTool, ...more }, root);
    for (const read of ["capsule-team/list_team", "capsule-team/read_messages", "capsule-notes/read_notes", "capsule-notes/read_guide"]) expect([tool("default", read), tool("strict", read)]).toEqual(["allow", "allow"]);
    for (const write of ["capsule-team/post_message", "capsule-notes/remember"]) expect([tool("default", write, { planning: true }), tool("strict", write)]).toEqual(["allow", "ask"]);
    // Talking in a channel is not an action on the computer, so it never waits. Only Capsule's own server counts.
    expect(["channel_post", "channel_finish_task"].map((name) => tool("strict", `capsule-channel/${name}`))).toEqual(["allow", "allow"]);
    expect([tool("strict", "other/channel_post"), tool("strict", "capsule-channel/run"), tool("strict", "capsule-channel/channel_post", { insists: true })]).toEqual(["ask", "ask", "ask"]);
    expect([tool("default", "tracker/read_notes"), tool("default", "capsule-browser/open"), tool("default", "capsule-team/other"), tool("default", "capsule-team/list_team", { insists: true })]).toEqual(["ask", "ask", "ask", "ask"]);
  });

  it("keeps a plan from changing anything unasked, even under Full", () => {
    const decide = (more: object) => directApprovalDecision("approve-all", { kind: "execute", locations: [], planning: true, ...more }, root);
    for (const change of [{ kind: "edit", locations: [`${root}/a.ts`] }, { kind: "delete" }, { kind: "other" }, { command: "touch a" }, { command: "pnpm test" }, {}]) expect(decide(change), JSON.stringify(change)).toBe("ask");
    for (const look of [{ kind: "read", locations: ["/etc/hosts"] }, { kind: "fetch", url: "https://example.com/?q=a" }, { command: "git log --oneline | head" }]) expect(decide(look), JSON.stringify(look)).toBe("allow");
  });

  it("asks under Auto about a read that names no file", () => {
    expect(directApprovalDecision("default", { kind: "read", locations: [] }, root)).toBe("ask");
    expect(directApprovalDecision("default", { kind: "search", locations: [] }, root)).toBe("allow");
  });

  it("leaves the browser to the grant the person gives it, except for changes while planning", () => {
    const tool = (profile: string, name: string, more = {}) => directApprovalDecision(profile, { kind: "other", locations: [], ownTool: `capsule-browser/${name}`, ...more }, root);
    for (const name of ["browser_navigate", "browser_snapshot", "browser_click", "browser_type"]) expect([tool("default", name), tool("strict", name)]).toEqual(["allow", "allow"]);
    expect(["browser_navigate", "browser_screenshot", "browser_click", "browser_type"].map((name) => tool("default", name, { planning: true }))).toEqual(["allow", "allow", "ask", "ask"]);
    // The agent's own settings say a person must answer.
    expect(tool("default", "browser_click", { insists: true })).toBe("ask");
  });

  it("asks under Auto for an edit that names no file, or with no workspace", () => {
    expect(directApprovalDecision("default", { kind: "edit", locations: [] }, root)).toBe("ask");
    expect(directApprovalDecision("default", { kind: "read", locations: ["/work/app/a.ts"] }, undefined)).toBe("ask");
  });
});

describe("isInsideFolder", () => {
  it("does not treat a sibling with the same prefix as inside", () => {
    expect(isInsideFolder("/work/app-old/a", "/work/app")).toBe(false);
    expect(isInsideFolder("/work/app", "/work/app/")).toBe(true);
    expect(isInsideFolder("./a/../b", "/work/app")).toBe(true);
    expect(isInsideFolder("/anything", "relative")).toBe(false);
  });
});
