import { describe, expect, it } from "vitest";
import { compareAnalyses } from "./analysisComparison";
import { comparisonFixture } from "./analysisComparison.fixtures";

describe("durable static analysis comparison", () => {
  it("compares vulnerable and changed fixtures with new, retained and missing candidates across four types", () => {
    const before = comparisonFixture().analysis, after = comparisonFixture(true).analysis;
    const rows = compareAnalyses(before, after);
    expect(rows.map(row => row.kind)).toEqual(["SQL_INJECTION", "XSS", "IDOR", "AUTHORIZATION"]);
    const sql = rows[0];
    expect(sql.previous.candidates).toBe(2); expect(sql.current.candidates).toBe(2);
    expect(sql.changes.filter(c => c.state === "new").map(c => c.after!.filePath)).toEqual(["app/api/new/route.ts"]);
    expect(sql.changes.filter(c => c.state === "retained").map(c => c.after!.filePath)).toEqual(["app/api/retained/route.ts"]);
    expect(sql.changes.filter(c => c.state === "missing").map(c => c.before!.filePath)).toEqual(["app/api/search/route.ts"]);
    expect(sql.scopeChanged).toBe(false);
    expect(rows[1].previous.candidates).toBe(1); expect(rows[1].current.candidates).toBe(0);
    expect(rows[1].changes[0].state).toBe("missing");
    for (const row of rows.slice(2)) {
      expect(row.previous.candidates).toBeGreaterThan(0); expect(row.current.candidates).toBeGreaterThan(0);
      expect(row.changes.some(change => change.state === "retained" && change.evidenceChanged && change.codeChanged)).toBe(true);
    }
  });

  it("ignores shifted lines and regenerated finding/function IDs", () => {
    const before = comparisonFixture().analysis, moved = comparisonFixture(false, 12).analysis;
    const rows = compareAnalyses(before, moved);
    expect(rows.flatMap(row => row.changes).length).toBeGreaterThan(0);
    for (const change of rows.flatMap(row => row.changes)) {
      expect(change.state).toBe("retained"); expect(change.codeChanged).toBe(false);
      expect(change.after!.line).toBe(change.before!.line + 12);
    }
  });

  it("distinguishes failure, unsupported, partial and changed collection scope from disappearance", () => {
    const before = comparisonFixture().analysis;
    for (const status of ["failed", "unsupported", "partial"] as const) {
      const after = comparisonFixture(true).analysis;
      after.sqlInjection!.coverage!.status = status;
      const missing = compareAnalyses(before, after)[0].changes.find(c => c.state === "missing")!;
      expect(missing.uncertain).toContain({ failed: "분석 실패", unsupported: "미지원", partial: "분석 범위 불완전" }[status]);
    }
    const excluded = comparisonFixture(true).analysis;
    excluded.files = excluded.files.filter(file => file.path !== "app/api/search/route.ts");
    const missing = compareAnalyses(before, excluded)[0].changes.find(c => c.state === "missing")!;
    expect(missing.uncertain).toContain("분석 범위 또는 분석기 버전 변경");
    const revised = comparisonFixture(true).analysis; revised.scannerRevision = "different-scanner";
    expect(compareAnalyses(before, revised)[0].scopeChanged).toBe(true);
  });

  it("preserves multiplicity and does not guess correspondence for ambiguous changed operations", () => {
    const before = comparisonFixture().analysis, after = comparisonFixture(false, 1).analysis;
    const original = before.sqlInjection!.findings[0];
    before.sqlInjection!.findings = [original, { ...original, id: "second", line: original.line + 1 }];
    after.sqlInjection!.findings = [{ ...original, id: "shifted", line: original.line + 1 }];
    let changes = compareAnalyses(before, after)[0].changes;
    expect(changes.filter(c => c.state === "retained")).toHaveLength(1);
    expect(changes.filter(c => c.state === "missing")).toHaveLength(1);
    after.sqlInjection!.findings[0].code = "db.query(otherInput)";
    changes = compareAnalyses(before, after)[0].changes;
    expect(changes.filter(c => c.state === "new")).toHaveLength(1);
    expect(changes.filter(c => c.state === "missing")).toHaveLength(2);
  });

  it("requires snapshots of the same repository and different commits", () => {
    const before = comparisonFixture().analysis;
    expect(() => compareAnalyses(before, before)).toThrow();
    expect(() => compareAnalyses(before, { ...comparisonFixture(true).analysis, repository: "other/repo" })).toThrow();
  });
});
