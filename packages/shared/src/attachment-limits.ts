import type { MessageAttachment } from "./types.js";

/** What a direct agent takes in one prompt: this much of a file, and this much of all of them with the text. */
export const DIRECT_FILE_BYTES = 2 * 1024 * 1024;
export const DIRECT_TOTAL_BYTES = 3 * 1024 * 1024 - 16384;

const SENT_AS_PICTURE = /^image\/(?:png|jpeg|gif|webp|avif)$/;
const CONVERTED_PICTURE = /^image\/hei[cf]$/;

/** A picture agents read as it is. */
export function isAgentPicture(mimeType: string | undefined): boolean {
  return SENT_AS_PICTURE.test(mimeType ?? "");
}

/** A picture that is turned into one agents read before it is sent. */
export function isConvertedPicture(mimeType: string | undefined): boolean {
  return CONVERTED_PICTURE.test(mimeType ?? "");
}

const size = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB` : `${Math.max(1, Math.ceil(bytes / 1024))} KB`;

/**
 * Why these files cannot go to a direct agent, or undefined when they can. A
 * large picture is made smaller on its way out, so only one this computer
 * cannot open, which has no thumbnail, stands in the way.
 */
export function directAttachmentProblem(files: readonly Pick<MessageAttachment, "name" | "size" | "mimeType" | "thumbnail">[]): string | undefined {
  let fixed = 0;
  for (const file of files) {
    const picture = isAgentPicture(file.mimeType), converted = isConvertedPicture(file.mimeType);
    if (converted && !file.thumbnail) return `${file.name} can’t be opened on this computer. Save it as a JPEG or PNG and attach that.`;
    if (picture || converted) {
      if (file.size > DIRECT_FILE_BYTES && !file.thumbnail) return `${file.name} is ${size(file.size)} and can’t be made smaller here. Attach a picture under 2 MB.`;
      continue;
    }
    if (file.size > DIRECT_FILE_BYTES) return `${file.name} is ${size(file.size)}. This agent takes files up to 2 MB. Put it in the project folder and mention it with @ instead.`;
    fixed += file.size;
  }
  return fixed > DIRECT_TOTAL_BYTES ? `These files come to ${size(fixed)}. This agent takes about 3 MB in one message, so send some of them in another.` : undefined;
}
