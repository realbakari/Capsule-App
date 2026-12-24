import { expect, it } from "vitest";
import { dayBreaks, dayLabel } from "./day-dividers";

const at = (day: number, hour: number) => new Date(2026, 4, day, hour).toISOString();
it("marks only the turns that cross into a day", () => {
  const breaks = dayBreaks([{ id: "a", at: at(1, 9) }, { id: "b", at: at(1, 23) }, { id: "c", at: at(2, 0) }, { id: "d" }, { id: "e", at: at(2, 5) }]);
  expect([...breaks.keys()]).toEqual(["c"]);
});
it("names near days", () => {
  const now = new Date(2026, 4, 10, 1).getTime();
  expect(dayLabel(at(10, 0), now)).toBe("Today");
  expect(dayLabel(at(9, 23), now)).toBe("Yesterday");
  expect(dayLabel(at(3, 12), now)).toContain("3");
  expect(dayLabel("nope", now)).toBe("");
});
