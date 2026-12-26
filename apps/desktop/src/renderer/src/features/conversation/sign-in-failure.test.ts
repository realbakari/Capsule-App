import { expect, it } from "vitest";
import { needsSignIn } from "./sign-in-failure";

it.each([
  "Authentication required", "Failed to authenticate", "authentication_error: invalid x-api-key", "OAuth token expired", "invalid_auth", "Not authorized", "Unauthorised", "AuthError",
  "Please run /login", "You are not signed in.", "Sign in to continue", "Sign-in expired", "Log into your account", "needsLogin", "Could not read ~/.agent/auth.json", "Request failed with status 401",
])("offers the way to sign in for %j", (error) => expect(needsSignIn(error)).toBe(true));

it.each(["Author identity unknown", "The certificate authority is not known", "No authored changes", "Could not design in this mode", "The dialog in front was closed", "Signing failed", "exit code 4011"])(
  "does not for %j", (error) => expect(needsSignIn(error)).toBe(false));

it("does not read the conversation's own folder as a sign-in problem", () => {
  const gone = (folder: string) => `The conversation's folder is gone: ${folder}. Put it back or choose another folder, then send again.`;
  expect(needsSignIn(gone("/work/auth-service"), [undefined, "/work/auth-service"])).toBe(false);
  expect(needsSignIn(gone("C:\\work\\login-page"), ["C:\\work\\login-page"])).toBe(false);
  expect(needsSignIn("Not signed in. Folder: /work/auth-service", ["/work/auth-service"])).toBe(true);
});
