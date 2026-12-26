import { describe, expect, it } from "vitest";

import { droppedSettings } from "./dropped-settings.js";

const model = { id: "model", name: "Model", category: "model", currentValue: "default", choices: [{ value: "default", name: "Default" }, { value: "small", name: "Small" }] };

describe("settings an agent did not take back", () => {
  it("says nothing when every saved setting was accepted", () => {
    expect(droppedSettings("Example", { model: "small" }, { model: "small" }, [model])).toBeUndefined();
    expect(droppedSettings("Example", undefined, undefined, [model])).toBeUndefined();
  });
  it("names the choice that is gone and what is used instead", () => {
    expect(droppedSettings("Example", { model: "large", effort: "high" }, { effort: "high" }, [model]))
      .toBe("Example no longer offers large. Using Default instead.");
  });
  it("says when a choice still listed was refused, or a setting is gone", () => {
    expect(droppedSettings("Example", { model: "small" }, {}, [model])).toBe("Example didn't accept Small. Using Default instead.");
    expect(droppedSettings("Example", { effort: "high" }, {}, [model])).toBe("Example no longer has the effort setting (high), so its default is used.");
    expect(droppedSettings("Example", { model: "large", effort: "high" }, {}, [{ ...model, currentValue: undefined }]))
      .toBe("Example no longer offers large. Using its default instead. Example no longer has the effort setting (high), so its default is used.");
  });
});
