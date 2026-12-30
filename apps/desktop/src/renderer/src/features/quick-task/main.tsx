import { createRoot } from "react-dom/client";
import type { QuickTaskApi } from "@capsule/shared";
import { QuickTask } from "./QuickTask";

const api = (window as { quickTask?: QuickTaskApi }).quickTask;
if (api) createRoot(document.getElementById("root")!).render(<QuickTask api={api} />);
