import type { SavedRecord } from "@/components/results/RecordPersistence";

export const savedRecordSelect = { id: true, repositoryFullName: true, commitSha: true, recordKey: true,
  kind: true, draft: true, revision: true, updatedAt: true } as const;

/** Prisma JSON drafts are already JSON values. Do not serialize/parse every draft again. */
export function savedRecordRows(rows: readonly { id: string; repositoryFullName: string; commitSha: string; recordKey: string;
  kind: string; draft: unknown; revision: number; updatedAt: Date | string }[]): SavedRecord[] {
  return rows.map(row => ({ id: row.id, repositoryFullName: row.repositoryFullName, commitSha: row.commitSha,
    recordKey: row.recordKey, kind: row.kind, draft: row.draft, revision: row.revision,
    updatedAt: row.updatedAt instanceof Date ? row.updatedAt.toISOString() : row.updatedAt,
  })) as SavedRecord[];
}
