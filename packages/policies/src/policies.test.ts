import { describe, expect, it } from "vitest";
import { decidePolicy, DEFAULT_POLICIES } from "./index.js";

describe("policies", () => {
  it("requires approval for filesystem writes", () => {
    expect(decidePolicy(DEFAULT_POLICIES, "filesystem", "write").decision).toBe("approval");
  });
});
