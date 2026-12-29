import { afterEach, expect, it, vi } from "vitest";
import { KeptMap } from "./kept-map";

const words = (value: unknown): value is string => typeof value === "string";
const KEY = "capsule.fixture";
afterEach(() => { vi.unstubAllGlobals(); });

function storage(store = new Map<string, string>()) {
  vi.stubGlobal("localStorage", { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); } });
  return () => JSON.parse(store.get(KEY) ?? "[]") as [string, string][];
}

it("keeps a draft another tab wrote or cleared while this one was open", () => {
  const saved = storage();
  new KeptMap(KEY, 10, words).set("old", "gone soon");
  const first = new KeptMap(KEY, 10, words), second = new KeptMap(KEY, 10, words);
  second.set("b", "theirs");
  second.set("old", undefined);
  first.set("a", "mine");
  expect(saved()).toEqual([["b", "theirs"], ["a", "mine"]]);
  expect(first.get("b")).toBe("theirs");
  expect(first.get("old")).toBeUndefined();
});

it("drops the oldest once there are too many", () => {
  const saved = storage();
  const kept = new KeptMap(KEY, 2, words);
  for (const name of ["a", "b", "c"]) kept.set(name, name);
  kept.set("b", "again");
  expect(saved()).toEqual([["c", "c"], ["b", "again"]]);
});

it("still works for the window when nothing can be saved", () => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => { throw new Error("full"); } });
  const kept = new KeptMap(KEY, 10, words);
  kept.set("a", "one");
  kept.set("b", "two");
  expect([kept.get("a"), kept.get("b")]).toEqual(["one", "two"]);
});
