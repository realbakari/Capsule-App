import { useState } from "react";
import { useWorkspace } from "../../lib/workspace";

/** Shown beside a commit, push or pull while it runs. A hook or a remote can hold one for minutes. */
export function GitCancel({ className }: { className?: string }) {
  const { api, gitCancel } = useWorkspace();
  const [asked, setAsked] = useState<"stopping" | "late">();
  if (api.isDesktop === false) return null;
  return (
    <button type="button" className={className} disabled={Boolean(asked)} title={asked === "late" ? "It is too far along to stop. It will finish in a moment." : "Stop it and any hook it is running"}
      onClick={() => { setAsked("stopping"); void gitCancel().then((stopped) => { if (!stopped) setAsked("late"); }); }}>
      {asked === "stopping" ? "Stopping…" : asked === "late" ? "Finishing…" : "Cancel"}
    </button>
  );
}
