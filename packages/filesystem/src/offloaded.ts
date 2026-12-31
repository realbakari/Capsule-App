/* Files that a cloud folder keeps elsewhere, and what to tell someone whose Git data is among them. */

/** A file the system has offloaded to the cloud: reading it waits on a download that may never come. */
export function isOffloaded(info: { size: number; blocks: number; isFile(): boolean }, platform = process.platform): boolean {
  return platform === "darwin" && info.isFile() && info.size > 0 && info.blocks === 0;
}

export const OFFLOADED_DATABASE = "This repository's Git data is in iCloud and not downloaded to this Mac, so Git cannot read it. In Finder, Control-click the folder and choose Download Now.";
