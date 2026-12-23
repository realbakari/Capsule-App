import { runApprovalRegressions } from "./approval-regressions";
import { runSettingsRegressions } from "./settings-regressions";

declare global { interface Window { runControlRegressions: () => Promise<string>; } }

window.runControlRegressions = async () => {
  const host = document.getElementById("root")!;
  await runApprovalRegressions(host);
  await runSettingsRegressions(host);
  return "Control regressions passed";
};
