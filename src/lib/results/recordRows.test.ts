import { expect, it } from "vitest";
import { savedRecordRows } from "./recordRows";
it("converts only record timestamps and preserves drafts without making a large JSON copy", () => {
  const draft = { memo: "private observation", targetSnapshot: { details: { environmentVersion: "7" } } };
  const rows = savedRecordRows([{ id: "record", repositoryFullName: "org/app", commitSha: "a".repeat(40), recordKey: "scope", kind: "XSS", revision: 1, draft, updatedAt: new Date("2026-11-24T00:00:00Z") }]);
  expect(rows[0].draft).toBe(draft);
  expect(rows[0].updatedAt).toBe("2026-11-24T00:00:00.000Z");
  expect(rows[0].draft.targetSnapshot?.details?.environmentVersion).toBe("7");
});
