import { expect, it } from "vitest";
import { parseGatewayUrl } from "./discovery.js";

it.each([
  ["wss://gateway.example", "gateway.example", 443, "wss://gateway.example"],
  ["wss://gateway.example:443/path", "gateway.example", 443, "wss://gateway.example:443/path"],
  ["https://gateway.example", "gateway.example", 443, "https://gateway.example"],
  ["ws://gateway.example", "gateway.example", 18789, "ws://gateway.example:18789"],
  ["ws://gateway.example:80", "gateway.example", 80, "ws://gateway.example:80"],
  ["gateway.example", "gateway.example", 18789, "ws://gateway.example:18789"],
  ["ws://[::1]:18789", "::1", 18789, "ws://[::1]:18789"],
  ["ws://127.0.0.1:19000", "127.0.0.1", 19000, "ws://127.0.0.1:19000"],
])("reads %s as the address the client dials", (input, host, port, url) => {
  expect(parseGatewayUrl(input)).toEqual({ host, port, url });
});
