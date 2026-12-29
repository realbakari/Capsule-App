import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { FilePreview } from "@capsule/shared";
import { MediaPreview } from "../features/shell/MediaPreview";

/** The file preview's own player beside a message box, for a check that holds the real file. */
Object.assign(window, { showMedia: (address: string, doc: FilePreview) => {
  window.testWorkspace = { projectId: "p", api: { mediaAddress: async () => address } } as never;
  flushSync(() => createRoot(document.getElementById("root")!).render(<><textarea aria-label="Message" defaultValue="draft" /><MediaPreview doc={doc} folder="/work" /></>));
} });
