import type { ContentSearchOptions, ContentSearchResult, FileEntry, PopupMenuItem, PopupMenuRequest } from "@capsule/shared";

type CapsuleApi = typeof window.capsule;

function api(): CapsuleApi {
  return window.capsule;
}

function isFn(value: unknown): value is (...args: never[]) => unknown {
  return typeof value === "function";
}

export async function searchProjectFiles(
  projectId: string,
  query = "",
  root?: string,
): Promise<FileEntry[]> {
  return api().searchFiles(projectId, query, root);
}

export async function searchProjectContents(projectId: string, query: string, sessionId?: string, options?: ContentSearchOptions): Promise<ContentSearchResult> {
  return api().searchContents(projectId, query, sessionId, options);
}

/** Preload does not hot-reload; missing showContextMenu falls back to the in-app menu. */
export async function showNativeContextMenu(
  items: PopupMenuItem[],
  position: { x: number; y: number },
): Promise<string | null | "unavailable"> {
  const capsule = api() as CapsuleApi & Record<string, unknown>;
  if (!isFn(capsule.showContextMenu)) return "unavailable";
  const request: PopupMenuRequest = {
    items: items.map((item) => ({
      id: item.id,
      label: item.label,
      enabled: item.enabled,
      destructive: item.destructive,
      separatorBefore: item.separatorBefore,
      children: item.children,
    })),
    x: position.x,
    y: position.y,
  };
  try {
    const picked = await capsule.showContextMenu(request);
    return typeof picked === "string" ? picked : null;
  } catch {
    return "unavailable";
  }
}
