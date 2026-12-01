import { cache } from "react";
import { db } from "@/lib/db";
import { measure } from "@/lib/performance";
import { checkRepositoryConnection } from "@/lib/github/repositoryAccess";
import { createInstallationPermissionReader } from "@/lib/github/installations";
import { savedRecordRows, savedRecordSelect } from "./recordRows";
import { summarizeManualRecords, summaryProgress } from "./reviewSummary";

type ServiceRow = {
  id: string; repositoryId: string; deploymentVersion: number; vercelUrl: string | null;
  installationUserId: string; installationGithubId: string;
  githubRepositoryId: string; fullName: string; name: string; htmlUrl: string; defaultBranch: string;
  status: string | null; commitSha: string | null;
};

export const loadServiceSummaries = cache(async function loadServiceSummaries(userId: string) {
  const started = performance.now();
  let stage = "connections-and-heads";
  try {
    const permissions = createInstallationPermissionReader(userId);
    // Both DB reads are scoped to the authenticated user and independent of one another.
    void permissions.primeToken().catch(() => {});
    // LATERAL selects one head per repository in ONE round trip; never read result/stats JSON.
    const rows = await measure("summary.db.connections-and-heads", () => db.$queryRaw<ServiceRow[]>`
      SELECT ur.id, ur.repository_id AS "repositoryId", ur.deployment_version AS "deploymentVersion", ur.vercel_url AS "vercelUrl",
        i.user_id AS "installationUserId", i.installation_id AS "installationGithubId",
        r.github_repository_id AS "githubRepositoryId", r.full_name AS "fullName", r.name, r.html_url AS "htmlUrl", r.default_branch AS "defaultBranch",
        latest.status::text AS status, completed.commit_sha AS "commitSha"
      FROM user_repositories ur
      JOIN repositories r ON r.id = ur.repository_id
      JOIN github_installations i ON i.id = ur.installation_id
      LEFT JOIN LATERAL (SELECT ar.status FROM analysis_runs ar
        WHERE ar.repository_id = ur.repository_id AND ar.requested_by_user_id = ${userId} AND ar.source = 'CONNECTED_REPOSITORY'
        ORDER BY ar.started_at DESC, ar.id DESC LIMIT 1) latest ON true
      LEFT JOIN LATERAL (SELECT ar.commit_sha FROM analysis_runs ar
        WHERE ar.repository_id = ur.repository_id AND ar.requested_by_user_id = ${userId} AND ar.source = 'CONNECTED_REPOSITORY'
          AND ar.status = 'COMPLETED' AND ar.commit_sha IS NOT NULL
        ORDER BY ar.completed_at DESC, ar.id DESC LIMIT 1) completed ON true
      WHERE ur.user_id = ${userId} AND ur.active = true AND ur.removed_at IS NULL
      ORDER BY ur.connected_at DESC, ur.id DESC
    `).catch(error => {
      const code = typeof error?.code === "string" && /^P\d{4}$/.test(error.code) ? error.code : undefined;
      const databaseCode = typeof error?.meta?.code === "string" && /^[A-Z0-9]{5}$/.test(error.meta.code) ? error.meta.code : undefined;
      console.warn(`[navigation-data.failed] ${JSON.stringify({ stage: "connections-and-heads", code, databaseCode, durationMs: Math.round(performance.now() - started) })}`);
      throw error;
    });
    stage = "authorization";
    let contentsCalls = 0, contentsMs = 0;
    const authorized = await Promise.all(rows.map(async row => {
      const connection = { id: row.id, repositoryId: row.repositoryId, removedAt: null, deploymentVersion: row.deploymentVersion, vercelUrl: row.vercelUrl,
        installation: { userId: row.installationUserId, installationId: row.installationGithubId },
        repository: { githubRepositoryId: row.githubRepositoryId, fullName: row.fullName, name: row.name, htmlUrl: row.htmlUrl, defaultBranch: row.defaultBranch } };
      try { return { row, connection: await checkRepositoryConnection(userId, connection, permissions, durationMs => { contentsCalls++; contentsMs += durationMs; }) }; }
      catch { return null; }
    }));
    const allowed = authorized.filter(item => item !== null);
    stage = "records";
    let recordsFailed = false;
    const records = allowed.length ? await measure("summary.db.records", () => db.securityTestRecord.findMany({
      select: savedRecordSelect,
      where: { userId, source: "MANUAL", OR: allowed.map(({ row }) => ({ repositoryFullName: row.fullName, analysisRun: { requestedByUserId: userId, repositoryId: row.repositoryId } })) },
      orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    })).catch(() => { recordsFailed = true; return []; }) : [];
    const grouped = new Map<string, typeof records>();
    for (const record of records) {
      const group = grouped.get(record.repositoryFullName) ?? []; group.push(record); grouped.set(record.repositoryFullName, group);
    }
    stage = "summary";
    console.info(`[navigation-data] ${JSON.stringify({ durationMs: Math.round(performance.now() - started),
      dbBatchReads: 1 + (allowed.length ? 1 : 0), userTokenLookups: 1,
      githubCalls: permissions.metrics.githubCalls + contentsCalls, githubMs: Math.round(permissions.metrics.githubMs + contentsMs), contentsChecks: contentsCalls,
    })}`);
    return { connectionCount: rows.length, partial: allowed.length < rows.length || recordsFailed,
      services: allowed.map(({ row, connection }) => {
        const rows = grouped.get(row.fullName) ?? [];
        const summary = summarizeManualRecords(savedRecordRows(rows), { connectionId: row.id, repository: row.fullName, environmentVersion: row.deploymentVersion, site: row.vercelUrl });
        const current = summary.records.filter(record => record.row.commitSha === row.commitSha && record.currentEnvironment);
        return { connection, status: row.status ?? "NONE", commit: row.commitSha, summary, current, progress: summaryProgress(current), recordCount: rows.length, failed: recordsFailed };
      }),
    };
  } catch (error) {
    const kind = error instanceof TypeError ? "TypeError" : error instanceof RangeError ? "RangeError" : "Error";
    console.warn(`[navigation-data.failed] ${JSON.stringify({ stage, kind, durationMs: Math.round(performance.now() - started) })}`);
    throw error;
  }
});
