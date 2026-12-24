import { expect, it } from "vitest";
import { localVoice } from "./read-aloud";

const voice = (name: string, lang: string, localService: boolean, isDefault = false) => ({ name, lang, localService, default: isDefault, voiceURI: name });
it("never picks a voice that sends the text away", () => {
  expect(localVoice([voice("Cloud", "en-US", false, true), voice("Here", "en-GB", true)], "en-US")?.name).toBe("Here");
  expect(localVoice([voice("Cloud", "en-US", false, true)], "en-US")).toBeUndefined();
});
it("prefers the computer's own default, then the reader's language", () => {
  expect(localVoice([voice("A", "fr-FR", true), voice("B", "en-US", true, true)], "fr-FR")?.name).toBe("B");
  expect(localVoice([voice("A", "de-DE", true), voice("B", "fr-CA", true)], "fr-FR")?.name).toBe("B");
});
