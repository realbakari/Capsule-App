import { stat } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { FileTooLargeError, pictureShape, readBoundedFile } from "@capsule/filesystem";
import { DIRECT_FILE_BYTES, DIRECT_TOTAL_BYTES, isAgentPicture, isConvertedPicture, type AgentCapabilityReport, type AgentPromptBlock, type MessageAttachment } from "@capsule/shared";

/**
 * Pixels on a picture's longer side. Claude refuses a request that holds more
 * than 20 pictures when one is larger, and every picture of a conversation is
 * sent again with each message, so one large picture can stop it for good.
 */
export const PICTURE_SIDE = 2000;

/** The host's picture decoder: the file as a picture of at most `limit` bytes and `side` pixels, or undefined when it cannot be one. */
export type ShrinkPicture = (file: string, limit: number, side: number) => Promise<{ mimeType: string; bytes: Buffer } | undefined>;

async function readNamed(attachment: MessageAttachment, limit: number): Promise<Buffer> {
  try { return await readBoundedFile(attachment.path, limit); }
  catch (error) {
    if (!(error instanceof FileTooLargeError)) throw error;
    throw new Error(`${attachment.name} is too large to send with this message. Attach a smaller file, or send it on its own.`, { cause: error });
  }
}

/**
 * Materialize only explicitly attached files, without persisting binary prompt
 * data. A picture over what is left is sent smaller; its file stays as it was.
 * `context` goes in front as a piece of its own, for a text that must start the way it does.
 */
export async function prepareDirectPrompt(text: string, attachments: readonly MessageAttachment[], capabilities?: AgentCapabilityReport, shrink?: ShrinkPicture, context = ""): Promise<AgentPromptBlock[]> {
  const blocks: AgentPromptBlock[] = Array.from({ length: attachments.length });
  const pictures: Array<{ attachment: MessageAttachment; index: number; size: number }> = [];
  let retained = Buffer.byteLength(context) + Buffer.byteLength(text);
  const room = () => Math.max(0, DIRECT_TOTAL_BYTES - retained);
  for (const [index, attachment] of attachments.entries()) {
    const mimeType = attachment.mimeType ?? "application/octet-stream";
    const image = isAgentPicture(mimeType) || isConvertedPicture(mimeType);
    if (image && capabilities?.images !== true) throw new Error(`This agent does not accept native image prompts (${attachment.name}). Remove it or select an image-capable agent.`);
    if (!image && capabilities?.embeddedContext !== true) throw new Error(`This agent does not accept embedded resources (${attachment.name}). Remove it or select a compatible agent.`);
    if (image) { pictures.push({ attachment, index, size: (await stat(attachment.path)).size }); continue; }
    const bytes = await readNamed(attachment, Math.min(DIRECT_FILE_BYTES, room()));
    retained += bytes.length;
    const uri = pathToFileURL(attachment.path).href;
    // Decode only valid UTF-8 without NULs. PDFs and unknown binary files
    // retain their exact bytes instead of silently becoming broken text.
    let content: string | undefined;
    try {
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      if (!bytes.includes(0) && mimeType !== "application/pdf" && mimeType !== "application/zip") content = decoded;
    } catch { /* Binary resource. */ }
    blocks[index] = { type: "resource", resource: content === undefined
      ? { uri, mimeType, blob: bytes.toString("base64") }
      : { uri, mimeType: mimeType === "application/octet-stream" ? "text/plain" : mimeType, text: content } };
  }
  // Smallest first, each up to an equal share of what is left: a small picture goes as it is and leaves its rest to the others.
  pictures.sort((a, b) => a.size - b.size);
  for (const [done, { attachment, index, size }] of pictures.entries()) {
    const limit = Math.min(DIRECT_FILE_BYTES, Math.floor(room() / (pictures.length - done)));
    const converted = isConvertedPicture(attachment.mimeType);
    const original = !converted && size <= limit ? await readNamed(attachment, limit) : undefined;
    const shape = original && pictureShape(original);
    const smaller = !original || shape && Math.max(shape.width, shape.height) > PICTURE_SIDE ? await shrink?.(attachment.path, limit, PICTURE_SIDE) : undefined;
    if (smaller && smaller.bytes.length > limit) throw new Error(`${attachment.name} is too large to send with this message. Attach a smaller picture.`);
    if (converted && !smaller) throw new Error(`${attachment.name} can’t be opened on this computer. Save it as a JPEG or PNG and attach that.`);
    const bytes = smaller?.bytes ?? original ?? await readNamed(attachment, limit);
    retained += bytes.length;
    blocks[index] = { type: "image", mimeType: smaller?.mimeType ?? attachment.mimeType!, data: bytes.toString("base64") };
  }
  return [...(context ? [{ type: "text" as const, text: context }] : []), { type: "text", text }, ...blocks];
}
