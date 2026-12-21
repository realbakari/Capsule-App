import { describe, expect, it } from "vitest";
import { findStashes } from "./stash-search";

const projects = [{ id: "p", name: "Store" }];
const skills = [{ id: "s", name: "Release review" }];
const draft = { projectId: "p", id: "one", createdAt: "2026-01-01", prompt: "Fix\ncheckout", attachments: [{ name: "cart.ts", size: 4, path: "/private/cart.ts" }] };
const saved = { id: "two", createdAt: "2026-01-02", prompt: "", attachments: [], skillId: "s", temporary: true };

describe("prompt stash search", () => {
  it("matches across project, prompt and filenames without exposing paths", () => {
    expect(findStashes([saved, draft], "Cart STORE  checkout", projects, skills)).toEqual([
      { entry: draft, title: "Fix checkout", detail: "Store · cart.ts" },
    ]);
    expect(findStashes([draft], "private", projects, skills)).toEqual([]);
  });

  it("identifies a skill-only recovery and keeps newest-first order", () => {
    expect(findStashes([saved, draft], "REVIEW", projects, skills)).toEqual([
      { entry: saved, title: "Release review", detail: "Until the app closes" },
    ]);
    expect(findStashes([saved, draft], " ", projects, skills).map(row => row.entry)).toEqual([saved, draft]);
  });

  it("shows file names for an attachment-only stash even after the project is removed", () => {
    expect(findStashes([{ ...draft, prompt: "" }], "", [], [])[0]?.title).toBe("cart.ts");
  });
});
