import { isValidElement, type ReactNode } from "react";
import { expect, it, vi } from "vitest";
const state = vi.hoisted(() => ({ kind: "SQL_INJECTION" }));
vi.mock("react", async original => ({ ...await original<typeof import("react")>(),
  useState: (initial: unknown) => [initial === "SQL_INJECTION" ? state.kind : typeof initial === "function" ? initial() : initial, () => {}],
  useContext: () => null,
  useCallback: (callback: unknown) => callback,
}));
import { AnalysisSummary } from "@/components/repository/AnalysisSummary";
import { ReviewGuide } from "./ProjectSecurityReview";
import type { RepositoryAnalysis } from "@/types/analysis";
import type { SqlInjectionFinding } from "@/types/security";
import { SqlInjectionFindings } from "@/components/repository/SqlInjectionFindings";
import { AccessStaticFindings } from "@/components/repository/AccessStaticFindings";

function assertUniqueSiblingKeys(node: ReactNode): void {
  if (Array.isArray(node)) {
    const keys = node.filter(isValidElement).map(element => element.key).filter(key => key !== null);
    expect(new Set(keys).size).toBe(keys.length);
    node.forEach(assertUniqueSiblingKeys);
  } else if (isValidElement<{ children?: ReactNode }>(node)) assertUniqueSiblingKeys(node.props.children);
}

it("renders repeated redacted values from existing DB snapshots with unique sibling keys", () => {
  const hidden = "[비공개 정보 생략]";
  const analysis: RepositoryAnalysis = { repository: "org/app", source: "github", files: [], nodes: [], edges: [], stats: { files: 0, functions: 0, relations: 0 },
    technology: { frameworks: [], databases: [], persistence: [], evidence: [], notes: [hidden, hidden] },
    collection: { source: "github", discoveredFiles: 0, collectedFiles: 0, totalBytes: 0, durationMs: 0, partial: false,
      manifest: [{ path: hidden, bytes: 1 }, { path: hidden, bytes: 2 }] },
    sqlInjection: { version: "sqli-static-v1", findings: [], truncated: false, limitations: [hidden, hidden] },
    savedReviewGuides: { origin: "fallback", guides: [{ kind: "SQL_INJECTION", applicability: "inconclusive", summary: "guide", features: [],
      sources: [1, 2].map(() => ({ id: hidden, location: hidden, code: "", reason: hidden })),
      steps: [1, 2].map(() => ({ id: hidden, action: "review", explanation: "review", expected: "review", observe: "review", sourceIds: [] })) }] } };
  assertUniqueSiblingKeys(AnalysisSummary({ analysis }));
  assertUniqueSiblingKeys(ReviewGuide({ analysis, kind: "SQL_INJECTION" }));
  // The fix must not delete or rewrite saved observations to silence display warnings.
  expect(analysis.collection!.manifest).toHaveLength(2);
  expect(analysis.sqlInjection!.limitations).toEqual([hidden, hidden]);
});

it("keeps selected SQL/XSS source and record keys distinct and checks IDOR/authorization siblings", () => {
  const finding: SqlInjectionFinding = { id: "candidate", type: "SQL_INJECTION", filePath: "src/query.ts", line: 1, endLine: 1,
    sink: "db.query", code: "db.query(input)", severity: "HIGH", confidence: "HIGH", relationship: "suspected",
    evidence: [], reason: "Static fixture", remediation: "Review binding", limitations: [], runtimeExploitation: "not-tested" };
  const analysis: RepositoryAnalysis = { repository: "org/app", files: [], nodes: [], edges: [], stats: { files: 0, functions: 0, relations: 0 },
    sqlInjection: { version: "sqli-static-v1", findings: [finding], truncated: false, limitations: [] },
    xss: { version: "xss-static-v1", findings: [{ ...finding, type: "XSS", environment: "server", sinkKind: "server-html", disposition: "candidate", protection: "unverified", inputSources: [] }], truncated: false, limitations: [] },
    accessControl: { version: "access-control-static-v1", status: "completed", boundaries: [], truncated: false, limitations: [],
      findings: (["IDOR", "AUTHORIZATION"] as const).map(type => ({ ...finding, type, ownerFunctionId: "fn", functionName: "GET", api: null,
        operationRelation: "confirmed", reviewState: "UNCONFIRMED", inputSources: [], checks: [], callPath: [], manualChecks: [], assessment: "STATIC_REVIEW_ONLY" })) },
  };
  function keys(node: ReactNode): string[] {
    if (Array.isArray(node)) return node.flatMap(keys);
    return isValidElement<{ children?: ReactNode }>(node) ? [String(node.key), ...keys(node.props.children)] : [];
  }
  for (const kind of ["SQL_INJECTION", "XSS"]) {
    state.kind = kind;
    const tree = SqlInjectionFindings({ analysis });
    assertUniqueSiblingKeys(tree);
    expect(keys(tree)).toContain("source:candidate");
    expect(keys(tree)).toContain("records:candidate");
  }
  for (const kind of ["IDOR", "AUTHORIZATION"] as const) assertUniqueSiblingKeys(AccessStaticFindings({ analysis, kind }));
  expect(analysis.sqlInjection!.findings[0]).toBe(finding);
});
