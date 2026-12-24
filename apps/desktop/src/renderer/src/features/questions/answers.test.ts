import { describe, expect, it } from "vitest";
import type { AgentQuestion } from "@capsule/shared";
import { answersFromDrafts } from "./QuestionCard";

const single: AgentQuestion = { id: "db", question: "Which?", options: [{ label: "A" }, { label: "B" }], multiSelect: false, allowOther: true, secret: false };
const many: AgentQuestion = { ...single, id: "checks", multiSelect: true };

describe("question card answers", () => {
  it("sends whichever a single choice used last, and joins typed text to several choices", () => {
    expect(answersFromDrafts([single, many], { db: { picked: ["A"], other: " mine " }, checks: { picked: ["A", "B"], other: "C" } }))
      .toEqual({ db: ["A"], checks: ["A", "B", "C"] });
    expect(answersFromDrafts([single], { db: { picked: [], other: " mine " } })).toEqual({ db: ["mine"] });
    expect(answersFromDrafts([single], {})).toEqual({ db: [] });
  });
});
