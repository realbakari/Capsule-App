export interface PathOpener {
  openExternal(url: string): Promise<void>;
  /** Resolves with a message when it failed, and with "" when it worked. */
  openPath(path: string): Promise<string>;
}

/** Opens a web link, or a file or folder in its usual app. Fails out loud when it is missing. */
export async function openLocation(location: string, opener: PathOpener): Promise<void> {
  if (!location) return;
  if (/^https?:\/\//i.test(location)) {
    await opener.openExternal(location);
    return;
  }
  const failure = await opener.openPath(location);
  if (failure) throw new Error(failure);
}
