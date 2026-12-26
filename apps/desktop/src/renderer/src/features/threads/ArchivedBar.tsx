import { useState } from "react";
import { useWorkspace } from "../../lib/workspace";
import "./threads.css";

/** Where the composer would be in an archived conversation: it reads as it was left until someone restores it. */
export function ArchivedBar() {
  const { api, session, restoreSession, deleteSession } = useWorkspace();
  const [restoring, setRestoring] = useState(false);
  if (!session) return null;
  const readOnly = api.isDesktop === false && api.remoteMode !== "control";
  const restore = async () => {
    setRestoring(true);
    await restoreSession(session.id);
    setRestoring(false);
  };
  return <div className="archived-bar">
    <div>
      <p role="status">This conversation is archived.{readOnly ? "" : " Restore it to continue."}</p>
      {readOnly ? null : <>
        {/* Deleting stays on the computer; a paired device is always refused. */}
        {api.isDesktop !== false && <button type="button" className="chip" onClick={() => deleteSession(session.id)}>Delete…</button>}
        <button type="button" className="chip" disabled={restoring} onClick={() => void restore()}>Restore</button>
      </>}
    </div>
  </div>;
}
