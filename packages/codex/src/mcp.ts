import type { AcpMcpServer } from "@capsule/acp";

/*
 * Offered servers as thread configuration overrides. One dotted key per
 * server sets that server alone, so the person's own `mcp_servers` table in
 * their Codex configuration is kept rather than replaced.
 */
/**
 * Servers the person's own configuration already has under the same name but
 * reaches another way. Codex merges the two entries and then refuses a server
 * with both a command and an address, so theirs stands alone.
 */
export function clashingServers(servers: readonly AcpMcpServer[], configured: unknown): string[] {
  const own = configured && typeof configured === "object" ? configured as Record<string, unknown> : {};
  return servers.filter((server) => {
    const entry = Object.hasOwn(own, server.name) ? own[server.name] : undefined;
    if (!entry || typeof entry !== "object") return false;
    return "command" in server ? Boolean((entry as { url?: unknown }).url) : Boolean((entry as { command?: unknown }).command);
  }).map((server) => server.name);
}

export function codexMcpConfig(servers: readonly AcpMcpServer[]): Record<string, unknown> {
  return Object.fromEntries(servers.map((server) => [`mcp_servers.${server.name}`, "command" in server
    ? { command: server.command, args: server.args, env: Object.fromEntries(server.env.map((item) => [item.name, item.value])), ...(server.cwd ? { cwd: server.cwd } : {}) }
    : { url: server.url, http_headers: Object.fromEntries((server.headers ?? []).map((item) => [item.name, item.value])) }]));
}
