import { describe, expect, it } from "vitest";
import { answersWithFiles, readQuestionFiles, readRequestQuestions, readToolQuestions, requestAnswerPayload, toolAnswerPayload, validateQuestionAnswers } from "./agent-question.js";

const tool = readToolQuestions({ questions: [
  { question: "Which library?", header: "Library", multiSelect: false, options: [{ label: "date-fns", description: "Small" }, { label: "luxon", description: "Zones" }] },
  { question: "Which checks?", header: "Checks", multiSelect: true, options: [{ label: "Lint" }, { label: "Types" }] },
] });

describe("agent questions", () => {
  it("reads the tool form and answers by question text, joining several choices", () => {
    expect(tool.map((question) => [question.id, question.multiSelect, question.allowOther])).toEqual([["q0", false, true], ["q1", true, true]]);
    const answers = validateQuestionAnswers(tool, { q0: ["luxon"], q1: ["Lint", "Types"] });
    expect(toolAnswerPayload(tool, answers)).toEqual({ "Which library?": "luxon", "Which checks?": "Lint, Types" });
  });

  it("reads the request form, keeps ids, and treats a question with no options as free text", () => {
    const request = readRequestQuestions({ questions: [
      { id: "db", header: "DB", question: "Which?", options: [{ label: "SQLite", description: "" }], isOther: false },
      { id: "name", header: "Name", question: "Project name?", options: null },
      { id: "", question: "dropped" },
    ] });
    expect(request.map((question) => [question.id, question.allowOther])).toEqual([["db", false], ["name", true]]);
    expect(requestAnswerPayload({ db: ["SQLite"] })).toEqual({ db: { answers: ["SQLite"] } });
  });

  it("keeps two questions under one id apart, and answers both under it", () => {
    const twice = readRequestQuestions({ questions: [{ id: "db", question: "Which?" }, { id: "db", question: "Which version?" }, { id: "db-2", question: "Where?" }] });
    expect(new Set(twice.map((question) => question.id)).size).toBe(3);
    const answers = validateQuestionAnswers(twice, Object.fromEntries(twice.map((question, index) => [question.id, [`answer ${index}`]])));
    expect(requestAnswerPayload(answers, twice)).toEqual({ db: { answers: ["answer 0", "answer 1"] }, "db-2": { answers: ["answer 2"] } });
  });

  it("refuses missing answers, two answers to one choice, and choices that were not offered", () => {
    const strict = readRequestQuestions({ questions: [{ id: "db", header: "DB", question: "Which?", options: [{ label: "SQLite", description: "" }] }] });
    expect(() => validateQuestionAnswers(tool, { q0: ["luxon"] })).toThrow(/Checks/);
    expect(() => validateQuestionAnswers(tool, { q0: ["luxon", "date-fns"], q1: ["Lint"] })).toThrow(/one answer/);
    expect(() => validateQuestionAnswers(strict, { db: ["MySQL"] })).toThrow(/offered/);
    expect(validateQuestionAnswers(tool, { q0: ["  my own  "], q1: ["Lint"] }).q0).toEqual(["my own"]);
  });

  it("strips control and bidi characters from agent text", () => {
    const [question] = readToolQuestions({ questions: [{ question: "Pick‮ one?", options: [] }] });
    expect(question!.question).toBe("Pick one?");
  });

  it("takes files with an answer or as the answer, never with a secret", () => {
    const shot = { name: "shot.png", path: "/shots/shot.png", size: 3, mimeType: "image/png" };
    const files = readQuestionFiles(tool, { q0: [shot], q1: [] });
    expect(files).toEqual({ q0: [{ name: "shot.png", path: "/shots/shot.png", size: 0 }] });
    const valid = validateQuestionAnswers(tool, { q0: [], q1: ["Lint"] }, files);
    expect(answersWithFiles(valid, { q0: [shot] })).toEqual({ q0: ['Attached image "shot.png": "/shots/shot.png"'], q1: ["Lint"] });
    const secret = readRequestQuestions({ questions: [{ id: "key", question: "Key?", isSecret: true, options: null }] });
    expect(() => readQuestionFiles(secret, { key: [shot] })).toThrow(/secret/);
    expect(() => readQuestionFiles(tool, { gone: [shot] })).toThrow(/Attach them again/);
    expect(() => readQuestionFiles(tool, { q0: Array.from({ length: 5 }, () => shot), q1: Array.from({ length: 4 }, () => shot) })).toThrow(/up to 8/);
  });
});
