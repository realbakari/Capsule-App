/*
 * "auth" covers an agent's own words and codes for it, such as "OAuth" or
 * "authentication_error", but not "author" or "authority". Signing in counts
 * as words of its own, so "design in" and "dialog in" do not.
 */
const SIGN_IN = /(?<![a-z])(?:sign(?:ed)?[\s_-]?in|log[\s_-]in)(?:to)?(?![a-z])|login|auth(?!or(?!i[sz]))|\b401\b/i;

/** Whether an error is about being signed out. Folders it may name are left out, since one can be called "auth-service". */
export function needsSignIn(error: string, folders: ReadonlyArray<string | undefined> = []): boolean {
  return SIGN_IN.test(folders.reduce<string>((text, folder) => (folder ? text.replaceAll(folder, "") : text), error));
}
