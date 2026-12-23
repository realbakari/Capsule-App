import type { ThemeImportResult, ThemeSelection } from "@capsule/shared";

/** Chooses a theme that was just imported and says what happened. Nothing when the person closed the file dialog. */
export async function chooseImportedTheme(result: ThemeImportResult, write: (change: (current: ThemeSelection) => ThemeSelection) => Promise<unknown>): Promise<string | undefined> {
  if (!result.imported) return undefined;
  await write((current) => ({ ...current, [result.appearance]: result.id }));
  return [`Imported ${result.name} and chose it for ${result.appearance}.`, ...result.problems.map((problem) => problem.message)].join(" ");
}
