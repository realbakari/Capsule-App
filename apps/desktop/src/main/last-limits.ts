import { readFileSync, writeFileSync } from "node:fs";
import { readSavedSubscriptionUsage, type ProviderSubscriptionUsage, type ProviderUsageSource } from "@capsule/shared";

/** The newest report from each agent. A report goes with the conversation that made it, and the limits are looked at when none is running. */
export class LastLimits {
  private readonly byAgent = new Map<string, ProviderSubscriptionUsage>();

  constructor(private readonly file: string) {
    try {
      for (const saved of JSON.parse(readFileSync(file, "utf8")) as unknown[]) {
        const report = readSavedSubscriptionUsage(saved);
        if (report) this.byAgent.set(report.providerId, report);
      }
    } catch { /* None yet, or not readable: the next report starts it again. */ }
  }

  see(reports: readonly ProviderUsageSource[]): ProviderSubscriptionUsage[] {
    let news = false;
    for (const { report } of reports) {
      if (report.observedAtMs <= (this.byAgent.get(report.providerId)?.observedAtMs ?? -1)) continue;
      this.byAgent.set(report.providerId, report);
      news = true;
    }
    const all = [...this.byAgent.values()].sort((a, b) => a.providerId.localeCompare(b.providerId));
    if (news) try { writeFileSync(this.file, JSON.stringify(all), "utf8"); } catch { /* Still shown until Capsule quits. */ }
    return all;
  }
}
