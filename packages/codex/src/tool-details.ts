import { changeBetween, changeFromPatch, changesAsText, formatResetTime, readToolActivityDetails, returnedPictures, structuredResult, type ReturnedPictures, type ToolActivityDetails, type ToolFileChange } from "@capsule/shared";
import { object } from "./transport.js";

function fileChange({ path, diff, kind: given }: Record<string, unknown>): ToolFileChange | undefined {
  if (typeof path !== "string" || typeof diff !== "string") return undefined;
  const kind = object(given).type;
  // A created or deleted file arrives as its whole text, a changed one as a patch.
  if (kind === "add" && !/^@@ /mu.test(diff)) return changeBetween(path, "", diff);
  if (kind === "delete" && !/^@@ /mu.test(diff)) return { ...changeBetween(path, diff, ""), status: "deleted" };
  return changeFromPatch(path, diff, kind === "add" ? "added" : kind === "delete" ? "deleted" : undefined);
}

/** What a request to change files shows. A change that cannot be read as lines, such as a move, is shown as Codex sent it. */
export function proposedChanges(value: unknown): string {
  const changes = (Array.isArray(value) ? value : []).map((item) => fileChange(object(item)));
  return changes.every((change): change is ToolFileChange => Boolean(change?.patch || change?.status))
    ? changesAsText(changes) || changes.map(({ path }) => path).join("\n") : JSON.stringify(value);
}

/** Keep displayable operation facts; never stringify binary or opaque provider output. */
export function nativeToolDetails(item: Record<string, unknown>): ToolActivityDetails {
  if (item.type === "commandExecution") return readToolActivityDetails({
    rawInput: item.command, rawOutput: item.aggregatedOutput, exitCode: item.exitCode,
  });
  if (item.type === "fileChange" && Array.isArray(item.changes)) {
    const changes = item.changes.slice(0, 8).map(object);
    return readToolActivityDetails({
      locations: changes,
      changes: changes.flatMap((change) => fileChange(change) ?? []),
      payloadTruncated: item.changes.length > 8,
    });
  }
  if (item.type === "mcpToolCall") {
    const result = object(item.result);
    const error = object(item.error);
    const given = Array.isArray(result.content) ? result.content : undefined;
    // Codex's own services say only that something was done; what was done is in the data beside it.
    const { message } = structuredResult(result);
    const content = given?.length === 1 && object(given[0]).text === "Action completed." && typeof message === "string" && message.trim() ? [{ type: "text", text: message }] : given;
    return readToolActivityDetails({
      content: typeof error.message === "string" ? undefined : content?.slice(0, 32).map((content) => ({ type: "content", content })),
      rawOutput: typeof error.message === "string" ? error.message : undefined,
      payloadTruncated: content !== undefined && content.length > 32,
    });
  }
  if (item.type === "webSearch") return readToolActivityDetails({ rawInput: searched(item) });
  if (item.type === "imageView") return readToolActivityDetails({ locations: [item.path] });
  if (item.type === "imageGeneration") {
    return readToolActivityDetails({ rawInput: item.revisedPrompt, rawOutput: item.failure ? pictureFailure(object(item.failure)) : undefined });
  }
  return {};
}

function pictureFailure({ type, message, resetsAt }: Record<string, unknown>): string {
  if (type === "usageLimitExceeded") return `The plan's limit for making images is reached.${typeof resetsAt === "number" ? ` It resets ${formatResetTime(new Date(resetsAt * 1000))}.` : ""}`;
  return typeof message === "string" ? message : "Codex could not make the image.";
}

/** What Codex's own steps are called, where it names them only by their type: the names other agents' tools have for the same thing. */
export function itemTitle(item: Record<string, unknown>): string | undefined {
  if (item.type === "webSearch") return typeof object(item.action).url === "string" ? "WebFetch" : "WebSearch";
  if (item.type === "imageGeneration") return "Generate image";
  if (item.type === "imageView") return "Read";
  if (typeof item.type !== "string" || item.type === "fileChange") return undefined;
  // A step this build does not know: "enteredReviewMode" is a name for programs.
  const words = item.type.replace(/([a-z])([A-Z])/gu, "$1 $2").toLowerCase();
  return `${words[0]?.toUpperCase() ?? ""}${words.slice(1)}`;
}

/** The tool that was called. Codex's hosted services name theirs "service.action". */
export function toolTitle({ tool, server }: Record<string, unknown>): string | undefined {
  if (typeof tool !== "string") return undefined;
  const hosted = server === "codex_apps" ? /^(\w+)\.(\w+)$/u.exec(tool) : undefined;
  return !hosted || hosted[1] === "automations" ? tool : `${hosted[1]!.replace(/_/gu, " ")}: ${hosted[2]!.replace(/_/gu, " ")}`;
}

/** What was searched for, or the page that was opened and the words looked for in it. Codex may know only once it has finished. */
function searched({ query, action }: Record<string, unknown>): string | undefined {
  const { url, pattern, query: asked, queries } = object(action);
  const parts = typeof url === "string" ? [url, pattern] : [asked, ...(Array.isArray(queries) ? queries.slice(0, 8) : [])];
  const words = [...new Set(parts.filter((part): part is string => typeof part === "string" && part.trim() !== ""))];
  return words.length ? words.join("\n") : typeof query === "string" && query.trim() ? query : undefined;
}

/** Pictures a finished step gave back: looked at, returned by a server's tool, or made. */
export function nativePictures(item: Record<string, unknown>): ReturnedPictures {
  if (item.type === "imageView") return typeof item.path === "string" ? { pictures: [{ path: item.path }] } : {};
  if (item.type === "mcpToolCall") { const pictures = returnedPictures(object(item.result).content); return pictures.length ? { pictures } : {}; }
  if (item.type !== "imageGeneration" || item.failure) return {};
  const made = typeof item.savedPath === "string" ? { path: item.savedPath } : typeof item.result === "string" && item.result ? { data: item.result } : undefined;
  return made ? { pictures: [made], madePictures: true } : {};
}
