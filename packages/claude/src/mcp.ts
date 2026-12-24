import type { McpServerConfig } from "@anthropic-ai/claude-agent-sdk";
import type { AcpMcpServer, AcpStdioMcpServer } from "@capsule/acp";

/** Offered servers in the SDK's shape. They join the agent's own servers. */
export function claudeMcpServers(servers: readonly AcpMcpServer[]): Record<string, McpServerConfig> {
  return Object.fromEntries(servers.map((server): [string, McpServerConfig] => "command" in server
    ? [server.name, { type: "stdio", ...launch(server), env: Object.fromEntries(server.env.map((item) => [item.name, item.value])) }]
    : [server.name, { type: "http", url: server.url, headers: Object.fromEntries((server.headers ?? []).map((item) => [item.name, item.value])) }]));
}

/**
 * The SDK's stdio config has no `cwd`, so a shell enters the folder and then
 * becomes the server. The folder, command and arguments are passed as
 * positional parameters, so nothing in them is read as shell text. Windows has
 * no such shell; there the server starts in the conversation's folder.
 */
function launch({ command, args, cwd }: AcpStdioMcpServer): { command: string; args: string[] } {
  if (!cwd || process.platform === "win32") return { command, args };
  return { command: "/bin/sh", args: ["-c", 'CDPATH= cd -- "$1" && shift && exec "$@"', "capsule-mcp", cwd, command, ...args] };
}
