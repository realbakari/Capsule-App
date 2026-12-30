import { useRef } from "react";
import { formatUserError } from "../../lib/errors";
import { PICTURE_TYPES, setProfilePicture, useProfilePicture } from "../../lib/profile-picture";
import { useWorkspace } from "../../lib/workspace";
import { XIcon } from "../shell/icons";
import { Face } from "./ChannelMessage";

/** The person, first among who is here, with the picture shown beside what they write. */
export function YourPicture() {
  const { setNotice } = useWorkspace();
  const picture = useProfilePicture();
  const field = useRef<HTMLInputElement>(null);
  const set = (file?: File) => void setProfilePicture(file).catch((error: unknown) => setNotice(formatUserError(error)));
  return <div className="channel-you">
    <Face name="you" members={[]} />
    <b>You</b>
    <button type="button" className="chip" onClick={() => field.current?.click()}>{picture ? "Change picture" : "Add a picture"}</button>
    {picture ? <button type="button" className="icon-btn" aria-label="Remove your picture" title="Remove your picture" onClick={() => set()}><XIcon size={13} /></button> : null}
    <input ref={field} type="file" hidden accept={PICTURE_TYPES} aria-label="Your picture" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) set(file); }} />
  </div>;
}
