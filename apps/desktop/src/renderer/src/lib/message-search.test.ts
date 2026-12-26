import { describe, expect, it } from "vitest";
import { keepsHits } from "./message-search";

const asked = (needle: string, within = "") => ({ needle, within });

describe("keepsHits", () => {
  it("keeps the last results while the same words are being typed or taken back", () => {
    expect(keepsHits(asked("payl"), asked("payload"))).toBe(true);
    expect(keepsHits(asked("payload"), asked("payl"))).toBe(true);
    expect(keepsHits(asked("Pay"), asked("payload"))).toBe(true);
  });

  it("drops results of another question", () => {
    expect(keepsHits(asked("payload"), asked("login"))).toBe(false);
    expect(keepsHits(asked("payload"), asked("load"))).toBe(false);
    expect(keepsHits(asked("payload", "alpha"), asked("payload"))).toBe(false);
    expect(keepsHits(asked("payload", "alpha"), asked("payload", "beta"))).toBe(false);
  });
});
