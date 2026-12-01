import { loadServiceSummaries } from "./serviceSummaries";
import type { ReviewOutcome } from "@/lib/security-lab/projectReview";
import type { SecurityRecordKind } from "@/types/securityTestRecord";

export type DashboardData = {
  signedIn: boolean; failed: boolean; partial: boolean; recordCount: number;
  services: { id: string; repository: string; status: string; recorded: number | null; percent: number | null }[];
  recent: { id: string; connectionId: string; repository: string; kind: SecurityRecordKind; outcome: ReviewOutcome; updatedAt: string; commit: string; current: boolean }[];
};
export async function loadDashboard(userId?: string): Promise<DashboardData> {
  const data: DashboardData = { signedIn: Boolean(userId), failed: false, partial: false, recordCount: 0, services: [], recent: [] };
  if (!userId) return data;
  try {
    const result = await loadServiceSummaries(userId);
    data.partial = result.partial;
    for (const item of result.services) {
      const { connection, summary, progress } = item;
      data.services.push({ id: connection.id, repository: connection.repository.fullName,
        status: item.failed ? "\uC870\uD68C \uC2E4\uD328" : item.status, recorded: item.failed ? null : progress.recorded, percent: item.failed ? null : progress.percent });
      if (item.failed) continue;
      data.recordCount += item.recordCount;
      if (summary.excluded) data.partial = true;
      data.recent.push(...summary.records.map(record => ({ id: record.row.id, connectionId: connection.id, repository: connection.repository.fullName,
        kind: record.row.kind, outcome: record.outcome, updatedAt: record.row.updatedAt, commit: record.row.commitSha,
        current: record.row.commitSha === item.commit && record.currentEnvironment })));
    }
    data.recent.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id));
    data.recent = data.recent.slice(0, 5);
  } catch { data.failed = true; }
  return data;
}
