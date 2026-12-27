import { record } from "./values.js";

/** A picture kept from a step. The file is named by what is in it, and is read only through this id. */
export interface ToolPicture {
  id: string;
  width: number;
  height: number;
}

/** A picture on its way from an agent: its bytes as text, or the file it is in. */
export interface ReturnedPicture { data?: string; path?: string }

/** What an agent sends of its pictures beside a step. */
export interface ReturnedPictures {
  pictures?: ReturnedPicture[];
  /** The step's work was to make them, so they belong with the answer. */
  madePictures?: boolean;
}

export const PICTURE_ID = /^[a-f0-9]{64}\.(?:png|jpg|gif|webp)$/u;
/** Pictures kept of one step. */
export const STEP_PICTURES = 8;

/** The pictures among a tool result's blocks, in either shape agents send them. */
export function returnedPictures(content: unknown): ReturnedPicture[] {
  if (!Array.isArray(content)) return [];
  return content.slice(0, 64).flatMap((item) => {
    const outer = record(item);
    const block = outer.type === "content" ? record(outer.content) : outer;
    if (block.type !== "image") return [];
    const data = typeof block.data === "string" ? block.data : record(block.source).type === "base64" ? record(block.source).data : undefined;
    // One that cannot be read here is still one the agent was given.
    return [typeof data === "string" ? { data } : {}];
  });
}

export function readToolPictures(value: unknown): ToolPicture[] {
  return (Array.isArray(value) ? value : []).slice(0, STEP_PICTURES).map(record).flatMap(({ id, width, height }) =>
    typeof id === "string" && PICTURE_ID.test(id) && typeof width === "number" && typeof height === "number" ? [{ id, width, height }] : []);
}
