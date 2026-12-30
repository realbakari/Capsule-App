import { describe, expect, it } from "vitest";
import { answerBeforeSignOff, isAgentCommand, trimMessage } from "./message-text.js";

describe("what a message is", () => {
  it("tells a command from a path", () => {
    for (const text of ["/compact", "  /plan the work", "/team:review now"]) expect(isAgentCommand(text)).toBe(true);
    for (const text of ["/Users/me/app is the folder", "/tmp/a.log fails", "/", "see /compact"]) expect(isAgentCommand(text)).toBe(false);
  });

  it("keeps the indent of pasted code and nothing else around it", () => {
    expect(trimMessage("\n \n    if (ready) {\n      go();\n    }\n\n")).toBe("    if (ready) {\n      go();\n    }");
    expect(trimMessage("   one line  ")).toBe("one line");
    expect(trimMessage(" \n ")).toBe("");
  });

  it("finds the answer a short last line would hide", () => {
    const note = { content: "Looking at the cart." }, answer = { content: "a".repeat(700) }, done = { content: "Done." };
    expect(answerBeforeSignOff([note, answer], done)).toBe(answer);
    expect(answerBeforeSignOff([note], done)).toBeUndefined();
    expect(answerBeforeSignOff([answer], { content: "b".repeat(300) })).toBeUndefined();
  });
});
