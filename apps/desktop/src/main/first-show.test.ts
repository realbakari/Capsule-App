import { expect, it } from "vitest";
import { FirstShow } from "./first-show";

it.each([
  ["maximized", ["maximize", "show"]],
  ["full-screen", ["show", "setFullScreen"]],
  [undefined, ["show"]],
] as const)("puts a window back %s once, as it is first shown", (state, calls) => {
  const done: string[] = [];
  const window = { isDestroyed: () => false, maximize: () => done.push("maximize"), show: () => done.push("show"), setFullScreen: () => done.push("setFullScreen") };
  const first = new FirstShow<typeof window>();
  if (state) first.whenShown(window, state);
  expect(first.pending(window)).toBe(state);
  first.show(window);
  expect(done).toEqual(calls);
  expect(first.pending(window)).toBeUndefined();
  first.show(window);
  expect(done).toEqual([...calls, "show"]);
});
