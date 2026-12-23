/** Prefer the native Windows launcher when npm also installs a Unix shim. */
export function firstExecutablePath(output: string, platform: NodeJS.Platform): string | undefined {
  const candidates = output.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (platform === "win32") {
    return candidates.find((candidate) => /\.(?:exe|com|cmd|bat)$/i.test(candidate)) ?? candidates[0];
  }
  return candidates[0];
}

/**
 * The binary a login shell's `command -v` named. The shell runs the user's rc
 * files first, so a greeting may come before the answer, and a CLI that is
 * only an alias answers with the alias. Neither can be launched.
 */
export function shellReportedPath(output: string, isExecutable: (file: string) => boolean): string | undefined {
  return output.split(/\r?\n/).map((line) => line.trim()).find((line) => line.startsWith("/") && isExecutable(line));
}
