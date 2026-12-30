import { createRoot } from "react-dom/client";
import type { MenuBarApi } from "@capsule/shared";
import { MenuBar } from "./MenuBar";

const api = (window as { menuBar?: MenuBarApi }).menuBar;
if (api) createRoot(document.getElementById("root")!).render(<MenuBar api={api} />);
