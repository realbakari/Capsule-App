import { describe, expect, it } from "vitest";
import { matchesEveryWord, railAgents, shownModels } from "./model-picker";

const agent = (id: string, readiness?: string) => ({ id, name: id, readiness });

describe("the agents beside the model list", () => {
  it("puts the one in use first, then those that can start, whatever they are called", () => {
    const agents = [agent("codex", "missing_cli"), agent("claude", "missing_cli"), agent("grok", "missing_cli"), agent("gemini", "ready"), agent("opencode", "ready")];
    expect(railAgents(agents, "opencode").map((item) => item.id).slice(0, 2)).toEqual(["opencode", "gemini"]);
  });
  it("puts recently used ones first among equals", () => {
    const agents = [agent("a", "ready"), agent("b", "ready"), agent("c", "needs_login"), agent("d", "needs_login"), agent("e", "ready")];
    expect(railAgents(agents, "a", ["d", "e"]).map((item) => item.id)).toEqual(["a", "e", "b", "d"]);
  });
  it("keeps the agent in use when it cannot start, and holds four", () => {
    const agents = ["a", "b", "c", "d", "e"].map((id) => agent(id, "ready"));
    expect(railAgents([...agents, agent("z", "missing_cli")], "z").map((item) => item.id)).toEqual(["z", "a", "b", "c"]);
  });
  it("keeps the given order when nothing is known about readiness", () => {
    expect(railAgents([agent("a"), agent("b")], "b").map((item) => item.id)).toEqual(["b", "a"]);
  });
});

describe("finding a model", () => {
  const models = [
    { modelId: "vendor/large-5-20260101", name: "Large" },
    { modelId: "small-4", name: "Small 4", isLegacy: true },
    { modelId: "small-5", name: "Small 5" },
  ];
  const shown = (options: Partial<Parameters<typeof shownModels>[1]>) =>
    shownModels(models, { query: "", current: "small-5", favoritesOnly: false, showLegacy: false, favorite: () => false, ...options }).map((model) => model.modelId);
  it("looks for each word on its own, in any order", () => {
    expect(matchesEveryWord("Large vendor/large-5", "5  LARGE")).toBe(true);
    expect(matchesEveryWord("Large vendor/large-5", "large 6")).toBe(false);
    expect(shown({ query: "large 5" })).toEqual(["vendor/large-5-20260101"]);
  });
  it("leaves out older models until asked, but never the one in use", () => {
    expect(shown({})).toEqual(["vendor/large-5-20260101", "small-5"]);
    expect(shown({ current: "small-4" })).toEqual(["vendor/large-5-20260101", "small-4", "small-5"]);
    expect(shown({ query: "small" })).toEqual(["small-4", "small-5"]);
  });
  it("keeps favorites to favorites", () => {
    expect(shown({ current: "small-4", favoritesOnly: true, favorite: (id) => id === "small-5" })).toEqual(["small-5"]);
  });
});
