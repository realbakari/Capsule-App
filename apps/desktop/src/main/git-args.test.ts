import { IpcArgumentError } from "@capsule/contracts";
import { expect, it } from "vitest";
import { pullRequestAction } from "./git-args";

it("takes a pull request action only with the commit it was asked about", () => {
  const action = { kind: "close", url: "https://github.com/acme/web/pull/7", number: 7, headCommit: "a".repeat(40) };
  expect(pullRequestAction({ ...action, extra: true }, "git", 1)).toEqual(action);
  for (const wrong of [undefined, { ...action, kind: "delete" }, { ...action, headCommit: undefined }, { ...action, headCommit: "--admin" }, { ...action, number: "7" }, { ...action, url: 7 }]) {
    expect(() => pullRequestAction(wrong, "git", 1)).toThrow(IpcArgumentError);
  }
});
