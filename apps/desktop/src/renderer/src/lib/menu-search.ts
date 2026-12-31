import { foldText } from "@capsule/shared";

/** Words as someone types them: “fix login”, “fix-login” and “fix/login” are the same words. */
const words = (text: string) => foldText(text).replace(/[\s\-_/]+/g, " ").trim();

/** Whether `text` holds what was typed, for any searchable menu. */
export function matchesSearch(text: string, query: string): boolean {
  const typed = words(query);
  return typed ? words(text).includes(typed) : foldText(text).includes(foldText(query.trim()));
}

/** The name that was typed: exactly, else the first that differs only in how its words are joined. */
export function namedBy(names: readonly string[], query: string): string | undefined {
  const typed = query.trim().toLowerCase();
  if (!typed) return undefined;
  return names.find((name) => name.toLowerCase() === typed) ?? names.find((name) => words(name) !== "" && words(name) === words(query));
}
