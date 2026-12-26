import type { ContextMenuParams, MenuItemConstructorOptions, WebContents } from "electron";
import { BrowserWindow, Menu, clipboard } from "electron";

type Params = Pick<ContextMenuParams, "misspelledWord" | "dictionarySuggestions" | "isEditable" | "editFlags" | "selectionText" | "linkURL" | "mediaType" | "hasImageContents">;

export interface TextMenuActions {
  replace(word: string): void;
  learn(word: string): void;
  copyImage(): void;
  copyLink(url: string): void;
  edit(command: "cut" | "copy" | "paste" | "selectAll"): void;
}

/** What a right-click offers where Capsule has no menu of its own: spelling, the clipboard, and the picture or link under it. */
export function textMenuTemplate(params: Params, actions: TextMenuActions): MenuItemConstructorOptions[] {
  const groups: MenuItemConstructorOptions[][] = [];
  if (params.isEditable && params.misspelledWord) {
    const suggestions = params.dictionarySuggestions.slice(0, 5);
    groups.push(suggestions.length ? suggestions.map((word) => ({ label: word, click: () => actions.replace(word) })) : [{ label: "No spelling suggestions", enabled: false }]);
    groups.push([{ label: "Add to dictionary", click: () => actions.learn(params.misspelledWord) }]);
  }
  if (params.mediaType === "image" && params.hasImageContents) groups.push([{ label: "Copy image", click: () => actions.copyImage() }]);
  if (/^(?:https?|mailto):/i.test(params.linkURL)) groups.push([{ label: "Copy link", click: () => actions.copyLink(params.linkURL) }]);
  if (params.isEditable) {
    groups.push([
      { label: "Cut", enabled: params.editFlags.canCut, click: () => actions.edit("cut") },
      { label: "Copy", enabled: params.editFlags.canCopy, click: () => actions.edit("copy") },
      { label: "Paste", enabled: params.editFlags.canPaste, click: () => actions.edit("paste") },
      { label: "Select all", enabled: params.editFlags.canSelectAll, click: () => actions.edit("selectAll") },
    ]);
  } else if (params.selectionText.trim()) groups.push([{ label: "Copy", enabled: params.editFlags.canCopy, click: () => actions.edit("copy") }]);
  return groups.flatMap((group, index) => index ? [{ type: "separator" as const }, ...group] : group);
}

/** Only a right-click the page left alone arrives here, so Capsule's own menus are never doubled. */
export function attachTextMenu(contents: WebContents): void {
  contents.on("context-menu", (_event, params) => {
    const template = textMenuTemplate(params, {
      replace: (word) => contents.replaceMisspelling(word),
      learn: (word) => void contents.session.addWordToSpellCheckerDictionary(word),
      copyImage: () => contents.copyImageAt(params.x, params.y),
      copyLink: (url) => clipboard.writeText(url),
      edit: (command) => contents[command](),
    });
    if (template.length) Menu.buildFromTemplate(template).popup({ window: BrowserWindow.fromWebContents(contents) ?? undefined });
  });
}
