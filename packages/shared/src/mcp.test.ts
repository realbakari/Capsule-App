import { describe, expect, it } from "vitest";
import { mcpServerFromDraft, expandMcpSecrets, isMcpServerPatch, mcpDelivery, mcpServerStatus } from "./mcp.js";

const context = { home: "/Users/me", env: { TOKEN: "s3cret" } as Record<string, string | undefined> };

describe("mcpServerStatus", () => {
  it("offers an enabled server everywhere when it names no projects", () => {
    expect(mcpServerStatus("docs", { command: "docs-mcp" }, context)).toEqual({ state: "offered" });
  });

  it("keeps a turned-off server off", () => {
    expect(mcpServerStatus("docs", { command: "docs-mcp", enabled: false }, context).state).toBe("off");
  });

  it("matches projects globs against the project folder, with ~ for home", () => {
    const server = { url: "https://db.example/mcp", projects: ["~/work/*"] };
    expect(mcpServerStatus("db", server, { ...context, root: "/Users/me/work/api" })).toEqual({ state: "offered" });
    expect(mcpServerStatus("db", server, { ...context, root: "/Users/me/play/api" })).toMatchObject({ state: "off", reason: "project" });
    expect(mcpServerStatus("db", server, context)).toMatchObject({ state: "off", reason: "project" });
  });

  it("honours a profile's mcp list", () => {
    expect(mcpServerStatus("db", { command: "x" }, { ...context, profileMcp: ["docs"] })).toMatchObject({ state: "off", reason: "profile" });
    expect(mcpServerStatus("docs", { command: "x" }, { ...context, profileMcp: ["docs"] })).toEqual({ state: "offered" });
  });

  it("holds a server whose secret variable is not set", () => {
    expect(mcpServerStatus("db", { url: "https://x", headers: { Authorization: "Bearer ${env:MISSING}" } }, context)).toEqual({ state: "needs-env", missing: ["MISSING"] });
  });

  it("refuses a name an agent's configuration could not hold", () => {
    expect(mcpServerStatus("my.server", { command: "x" }, context)).toMatchObject({ state: "off", reason: "name" });
  });
});

describe("expandMcpSecrets", () => {
  it("expands env and headers values only", () => {
    expect(expandMcpSecrets({ command: "run ${env:TOKEN}", env: { KEY: "${env:TOKEN}" } }, context.env).config)
      .toEqual({ command: "run ${env:TOKEN}", env: { KEY: "s3cret" } });
    expect(expandMcpSecrets({ url: "https://x", headers: { Authorization: "Bearer ${env:TOKEN}" } }, context.env).config)
      .toEqual({ url: "https://x", headers: { Authorization: "Bearer s3cret" } });
  });
});

describe("mcpDelivery", () => {
  it("answers per harness and route", () => {
    expect(mcpDelivery("claude", "gateway")).toMatchObject({ stdio: "not-carried", http: "not-carried" });
    expect(mcpDelivery("claude", "direct")).toMatchObject({ stdio: "carried", http: "carried" });
    expect(mcpDelivery("codex", "direct")).toMatchObject({ stdio: "carried", http: "carried" });
    expect(mcpDelivery("grok", "direct")).toMatchObject({ stdio: "carried", http: "if-reported" });
    expect(mcpDelivery("muse", "direct")).toMatchObject({ stdio: "not-carried" });
    expect(mcpDelivery("cline", "direct")).toMatchObject({ stdio: "not-carried", http: "not-carried" });
  });

  it("tells a patch from a definition", () => {
    expect(isMcpServerPatch({ enabled: false })).toBe(true);
    expect(isMcpServerPatch({ url: "https://x" })).toBe(false);
  });
});

describe("a server typed into the form", () => {
  it("reads a command line as words, and an address as an address", () => {
    expect(mcpServerFromDraft({ name: "docs", target: `npx -y docs-mcp --root "/My Files/docs" ''` })).toEqual({ ok: true, input: { name: "docs", server: { command: "npx", args: ["-y", "docs-mcp", "--root", "/My Files/docs", ""] } } });
    expect(mcpServerFromDraft({ name: "tracker", target: " https://mcp.example.com/mcp " })).toEqual({ ok: true, input: { name: "tracker", server: { url: "https://mcp.example.com/mcp" } } });
  });

  it("writes the name of a token's variable, never a token", () => {
    expect(mcpServerFromDraft({ name: "docs", target: "docs-mcp", tokenVariable: "DOCS_TOKEN" })).toMatchObject({ input: { server: { env: { DOCS_TOKEN: "${env:DOCS_TOKEN}" } } } });
    expect(mcpServerFromDraft({ name: "docs", target: "https://x.test", tokenVariable: "DOCS_TOKEN" })).toMatchObject({ input: { server: { headers: { Authorization: "Bearer ${env:DOCS_TOKEN}" } } } });
    expect(mcpServerFromDraft({ name: "docs", target: "docs-mcp", tokenVariable: "sk-123" })).toMatchObject({ ok: false, field: "tokenVariable" });
    expect(mcpServerFromDraft({ name: "docs", target: "https://me:secret@x.test" })).toMatchObject({ ok: false, field: "target" });
  });

  it("says which field to change", () => {
    expect(mcpServerFromDraft({ name: "my docs", target: "x" })).toMatchObject({ ok: false, field: "name" });
    expect(mcpServerFromDraft({ name: "docs", target: "x" }, ["docs"])).toMatchObject({ ok: false, field: "name" });
    expect(mcpServerFromDraft({ name: "docs", target: " " })).toMatchObject({ ok: false, field: "target" });
    expect(mcpServerFromDraft({ name: "docs", target: 'run "half' })).toMatchObject({ ok: false, field: "target" });
    expect(mcpServerFromDraft({ name: "docs", target: "ftp://x.test" })).toMatchObject({ ok: false, field: "target" });
  });
});

it("says what is wrong with an empty first word and with an open quote", () => {
  const message = (target: string) => { const made = mcpServerFromDraft({ name: "docs", target }); return made.ok ? undefined : made.message; };
  expect(message("''")).toBe("Enter a command or an address.");
  expect(message('"" --flag')).toBe("Enter a command or an address.");
  expect(message('run "half')).toBe("A quote in the command is not closed.");
});
