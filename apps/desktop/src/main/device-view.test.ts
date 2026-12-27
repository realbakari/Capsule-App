import { DEFAULT_CAPSULE_SETTINGS, type CapsuleSettings, type ConfigDiagnostics, type ConfigSnapshot } from "@capsule/shared";
import { expect, it } from "vitest";
import { deviceView } from "./device-view";

const settings: CapsuleSettings = { ...DEFAULT_CAPSULE_SETTINGS, agentOverrides: {
  claude: { env: { SERVICE_KEY: "fixture-secret" }, args: ["--key", "fixture-secret"], binaryPath: "/opt/claude" }, codex: { enabled: false },
} };

it("tells a paired device which variables and arguments an agent has, never what they are", () => {
  const seen = deviceView("getSettings", settings) as CapsuleSettings;
  expect(JSON.stringify(seen)).not.toContain("fixture-secret");
  expect(seen.agentOverrides?.claude).toMatchObject({ binaryPath: "/opt/claude", env: { SERVICE_KEY: expect.any(String) } });
  expect(seen.agentOverrides?.codex).toEqual({ enabled: false });
  expect(settings.agentOverrides?.claude?.env).toEqual({ SERVICE_KEY: "fixture-secret" });
});

it("leaves the secret parts out of the settings snapshot and its servers", () => {
  const source = { scope: "user", path: "/settings.json" } as const;
  const server = (name: string, transport: "http" | "stdio", detail: string) => ({ name, transport, detail, source, enabled: true, status: { state: "offered" } });
  const snapshot = { settings, project: { settings }, mcpServers: [
    server("docs", "http", "https://user:fixture-secret@docs.example.test/mcp/fixture-secret?token=fixture-secret#fixture-secret"),
    server("local", "stdio", "npx -y server --token fixture-secret"),
    server("odd", "http", "${env:HOST}/fixture-secret"),
  ] } as unknown as ConfigSnapshot;
  const seen = deviceView("configGetEffective", snapshot) as ConfigSnapshot;
  expect(JSON.stringify(seen)).not.toContain("fixture-secret");
  expect(seen.mcpServers.map((item) => item.detail)).toEqual(["https://docs.example.test", "npx", "Address hidden on this device"]);
});

it("leaves the secret parts out of the diagnostics", () => {
  const hook = (value: object) => ({ value: { hooks: [value] }, source: { scope: "user", path: "/settings.json" } });
  const diagnostics = { hooks: { TurnEnd: [
    hook({ type: "http", url: "https://hooks.example.test/in?key=fixture-secret", headers: { Authorization: "fixture-secret" } }), hook({ type: "command", command: "make notify" }),
  ] }, trust: { root: "/p", trusted: false, pending: [{ kind: "mcp-server", detail: "docs: https://docs.example.test/mcp?token=fixture-secret", path: "/p" }] },
  runs: [{ id: "r", command: "make notify", stderr: "fixture-secret" }] } as unknown as ConfigDiagnostics;
  const seen = deviceView("configGetDiagnostics", diagnostics) as ConfigDiagnostics;
  expect(JSON.stringify(seen)).not.toContain("fixture-secret");
  expect(JSON.stringify(seen)).toContain("make notify");
  expect(seen.trust?.pending[0]?.detail).toBe("docs: https://docs.example.test");
});

it("changes nothing else", () => {
  const projects = [{ id: "p" }];
  expect(deviceView("listProjects", projects)).toBe(projects);
  expect(deviceView("getSettings", undefined)).toBeUndefined();
});
