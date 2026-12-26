import { afterEach, describe, expect, it, vi } from "vitest";
import { refreshTimeZone } from "./time-zone.js";

afterEach(() => vi.unstubAllEnvs());

describe("the computer's time zone", () => {
  it("is read again only when it changed, and leaves the environment as it was", () => {
    vi.stubEnv("TZ", undefined);
    const offset = new Date(0).getTimezoneOffset();
    refreshTimeZone(process.env, () => "zoneinfo/Asia/Tokyo");
    expect(refreshTimeZone(process.env, () => "zoneinfo/Asia/Tokyo")).toBe(false);
    expect(refreshTimeZone(process.env, () => "zoneinfo/America/Lima")).toBe(true);
    expect("TZ" in process.env).toBe(false);
    expect(new Date(0).getTimezoneOffset()).toBe(offset);
  });

  it("drops a zone the process was still holding", () => {
    const env = process.env;
    vi.stubEnv("TZ", "Pacific/Kiritimati");
    const held = new Date(0).getTimezoneOffset();
    expect(refreshTimeZone(env, () => "zoneinfo/Asia/Seoul")).toBe(false);
    expect(new Date(0).getTimezoneOffset()).toBe(held);
  });
});
