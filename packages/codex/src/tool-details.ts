import { changeBetween, changeFromPatch, readToolActivityDetails, type ToolActivityDetails } from "@capsule/shared";
import { object } from "./transport.js";

/** Keep displayable operation facts; never stringify binary or opaque provider output. */
export function nativeToolDetails(item: Record<string, unknown>): ToolActivityDetails {
  if (item.type === "commandExecution") return readToolActivityDetails({
    rawInput: item.command, rawOutput: item.aggregatedOutput, exitCode: item.exitCode,
  });
  if (item.type === "fileChange" && Array.isArray(item.changes)) {
    const changes = item.changes.slice(0, 8).map(object);
    return readToolActivityDetails({
      locations: changes,
      changes: changes.flatMap((change) => {
        if (typeof change.path !== "string" || typeof change.diff !== "string") return [];
        const kind = object(change.kind).type;
        // A created or deleted file arrives as its whole text, a changed one as a patch.
        if (kind === "add" && !/^@@ /mu.test(change.diff)) return [changeBetween(change.path, "", change.diff)];
        if (kind === "delete" && !/^@@ /mu.test(change.diff)) return [{ ...changeBetween(change.path, change.diff, ""), status: "deleted" as const }];
        return [changeFromPatch(change.path, change.diff, kind === "add" ? "added" : kind === "delete" ? "deleted" : undefined)];
      }),
      payloadTruncated: item.changes.length > 8,
    });
  }
  if (item.type === "mcpToolCall") {
    const result = object(item.result);
    const error = object(item.error);
    const content = Array.isArray(result.content) ? result.content : undefined;
    return readToolActivityDetails({
      content: typeof error.message === "string" ? undefined : content?.slice(0, 32).map((content) => ({ type: "content", content })),
      rawOutput: typeof error.message === "string" ? error.message : undefined,
      payloadTruncated: content !== undefined && content.length > 32,
    });
  }
  return {};
}
