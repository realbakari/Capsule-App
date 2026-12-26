import { expect, it, vi } from "vitest";
import { RemoteAccessLifecycle } from "./remote-access";

it("stops an in-flight startup when Off supersedes it", async () => {
  const stop = vi.fn(async () => {});
  let ready!: (value: { stop: typeof stop }) => void;
  const start = vi.fn(() => new Promise<{ stop: typeof stop }>((resolve) => { ready = resolve; }));
  const lifecycle = new RemoteAccessLifecycle(start, vi.fn());
  const on = lifecycle.set("network");
  await vi.waitFor(() => expect(start).toHaveBeenCalledOnce());
  const off = lifecycle.set("off");
  ready({ stop });
  await Promise.all([on, off]);
  expect(stop).toHaveBeenCalledOnce();
  expect(lifecycle.handle).toBeUndefined();
  expect(lifecycle.reach).toBe("off");
});

it("keeps ownership when stopping fails and supports a subsequent retry", async () => {
  const stop = vi.fn().mockRejectedValueOnce(new Error("busy")).mockResolvedValue(undefined);
  const lifecycle = new RemoteAccessLifecycle(async () => ({ stop }), vi.fn());
  await lifecycle.set("network");
  await lifecycle.set("off");
  expect(lifecycle.reach).toBe("network");
  expect(lifecycle.handle).toBeDefined();
  expect(lifecycle.error).toBe("busy");
  await lifecycle.set("off");
  expect(lifecycle.handle).toBeUndefined();
  expect(lifecycle.error).toBeUndefined();
});

it("keeps a command-line listener when an unrelated setting is saved", async () => {
  const stop = vi.fn(async () => {});
  const lifecycle = new RemoteAccessLifecycle(async () => ({ stop }), vi.fn());
  await lifecycle.follow("off");
  await lifecycle.set("loopback");
  await lifecycle.follow("off");
  expect(lifecycle.reach).toBe("loopback");
  expect(stop).not.toHaveBeenCalled();
  await lifecycle.follow("network");
  expect(lifecycle.reach).toBe("network");
  await lifecycle.follow("off");
  expect(lifecycle.reach).toBe("off");
  expect(stop).toHaveBeenCalledTimes(2);
});

it("retries a followed reach whose listener failed to start", async () => {
  const stop = vi.fn(async () => {});
  const start = vi.fn().mockRejectedValueOnce(new Error("port in use")).mockResolvedValue({ stop });
  const lifecycle = new RemoteAccessLifecycle(start, vi.fn());
  await lifecycle.follow("network");
  expect(lifecycle.handle).toBeUndefined();
  expect(lifecycle.error).toBe("port in use");
  await lifecycle.follow("network");
  expect(start).toHaveBeenCalledTimes(2);
  expect(lifecycle.reach).toBe("network");
  expect(lifecycle.handle).toBeDefined();
});

/** Phones paired with a listener, kept across starts the way the session file keeps them. */
function pairedPhones() {
  const stored = new Set<string>();
  const loaded: string[][] = [];
  const start = vi.fn(async () => { loaded.push([...stored]); return { stop: async () => {} }; });
  const forget = vi.fn(() => stored.clear());
  return { stored, loaded, forget, lifecycle: new RemoteAccessLifecycle(start, vi.fn(), forget) };
}

it("forgets paired phones when the setting is turned off, so turning it on again loads none", async () => {
  const { stored, loaded, forget, lifecycle } = pairedPhones();
  await lifecycle.follow("network");
  stored.add("phone");
  await lifecycle.follow("off");
  expect(forget).toHaveBeenCalledOnce();
  await lifecycle.follow("network");
  expect(loaded).toEqual([[], []]);
});

it("keeps paired phones across a start with access off, a change of reach, and quitting", async () => {
  const { stored, forget, lifecycle } = pairedPhones();
  stored.add("phone");
  await lifecycle.follow("off");
  await lifecycle.follow("loopback");
  await lifecycle.follow("network");
  await lifecycle.set("off");
  expect(forget).not.toHaveBeenCalled();
  expect(stored.has("phone")).toBe(true);
});

it("forgets paired phones even when Off is followed at once by On", async () => {
  const { stored, loaded, forget, lifecycle } = pairedPhones();
  await lifecycle.follow("network");
  stored.add("phone");
  await Promise.all([lifecycle.follow("off"), lifecycle.follow("network")]);
  expect(forget).toHaveBeenCalledOnce();
  expect(lifecycle.reach).toBe("network");
  expect(loaded).toEqual([[], []]);
});

it("forgets only once the listener has stopped, and says when it could not", async () => {
  const stop = vi.fn().mockRejectedValueOnce(new Error("busy")).mockResolvedValue(undefined);
  const forget = vi.fn().mockImplementationOnce(() => { throw new Error("disk full"); });
  const lifecycle = new RemoteAccessLifecycle(async () => ({ stop }), vi.fn(), forget);
  await lifecycle.follow("network");
  await lifecycle.follow("off");
  expect(forget).not.toHaveBeenCalled();
  expect(lifecycle.error).toBe("busy");
  await lifecycle.follow("off");
  expect(lifecycle.reach).toBe("off");
  expect(lifecycle.error).toBe("disk full");
  await lifecycle.follow("off");
  expect(forget).toHaveBeenCalledTimes(2);
  expect(lifecycle.error).toBeUndefined();
});

it("restarts for a new HTTPS address, and for nothing else in the settings", async () => {
  const stop = vi.fn(async () => {});
  const start = vi.fn(async () => ({ stop }));
  const lifecycle = new RemoteAccessLifecycle(start, vi.fn());
  await lifecycle.follow("loopback");
  await lifecycle.follow("loopback");
  expect(start.mock.calls).toEqual([["loopback", undefined]]);
  await lifecycle.follow("loopback", "https://capsule.example");
  await lifecycle.follow("loopback", "https://capsule.example");
  expect(stop).toHaveBeenCalledOnce();
  expect(start.mock.calls.slice(1)).toEqual([["loopback", "https://capsule.example"]]);
  await lifecycle.follow("loopback");
  expect(start).toHaveBeenCalledTimes(3);
  // The command line asks again for what is already running.
  await lifecycle.set("loopback");
  expect(start).toHaveBeenCalledTimes(3);
  expect(lifecycle.reach).toBe("loopback");
});

it("does not forget paired phones when only the address changes", async () => {
  const forget = vi.fn();
  const lifecycle = new RemoteAccessLifecycle(async () => ({ stop: async () => {} }), vi.fn(), forget);
  await lifecycle.follow("loopback");
  await lifecycle.follow("loopback", "https://capsule.example");
  expect(forget).not.toHaveBeenCalled();
});
