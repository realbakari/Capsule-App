import { expect, it, vi } from "vitest";

vi.mock("electron", () => ({ BrowserWindow: {}, Menu: {}, clipboard: {} }));
import { textMenuTemplate } from "./text-menu";

const flags = { canUndo: false, canRedo: false, canCut: false, canCopy: false, canPaste: true, canDelete: false, canSelectAll: true, canEditRichly: false };
const params = (over: object) => ({ misspelledWord: "", dictionarySuggestions: [], isEditable: false, editFlags: flags, selectionText: "", linkURL: "", mediaType: "none" as const, hasImageContents: false, ...over });
const actions = () => ({ replace: vi.fn(), learn: vi.fn(), copyImage: vi.fn(), copyLink: vi.fn(), edit: vi.fn() });
const labels = (over: object) => textMenuTemplate(params(over), actions()).map((item) => item.label ?? "-");

it("corrects a misspelled word from the message box", () => {
  const run = actions();
  const menu = textMenuTemplate(params({ isEditable: true, misspelledWord: "teh", dictionarySuggestions: ["the", "tech"] }), run);
  expect(menu.map((item) => item.label ?? "-")).toEqual(["the", "tech", "-", "Add to dictionary", "-", "Cut", "Copy", "Paste", "Select all"]);
  (menu[0]!.click as () => void)();
  expect(run.replace).toHaveBeenCalledWith("the");
  expect(menu.filter((item) => item.enabled === false).map((item) => item.label)).toEqual(["Cut", "Copy"]);
});

it("says so when there is nothing to suggest", () => {
  expect(labels({ isEditable: true, misspelledWord: "zxqv" })[0]).toBe("No spelling suggestions");
});

it("copies selected text, a picture or a web link, and offers nothing on empty space", () => {
  expect(labels({ selectionText: "hello" })).toEqual(["Copy"]);
  expect(labels({ mediaType: "image", hasImageContents: true })).toEqual(["Copy image"]);
  expect(labels({ linkURL: "https://example.com/" })).toEqual(["Copy link"]);
  expect(labels({ linkURL: "file:///etc/hosts" })).toEqual([]);
  expect(labels({})).toEqual([]);
});
