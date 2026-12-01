import ts from "typescript";
import type { RepositoryAnalysis } from "@/types/analysis";
import type { SqlInjectionFinding, XssFinding, AccessControlFinding } from "@/types/security";
import type { SecurityRecordKind } from "@/types/securityTestRecord";
import { reviewKinds } from "@/lib/security-lab/projectReview";
import { scanPresentation } from "@/lib/repository/scanPresentation";

type Finding = SqlInjectionFinding | XssFinding | AccessControlFinding;
export type CandidateChange = {
  before?: Finding; after?: Finding; state: "new" | "retained" | "missing";
  codeChanged: boolean; evidenceChanged: boolean; uncertain: string[];
};

function tokens(code: string) {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.JSX, code);
  const result: string[] = [];
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) result.push(scanner.getTokenText());
  return JSON.stringify(result);
}
function candidates(analysis: RepositoryAnalysis, kind: SecurityRecordKind): Finding[] {
  const report = kind === "SQL_INJECTION" ? analysis.sqlInjection : kind === "XSS" ? analysis.xss : analysis.accessControl;
  return (report?.findings ?? []).filter(f => f.type === kind && !(f.type === "XSS" && f.disposition === "protected"));
}
function anchor(analysis: RepositoryAnalysis, finding: Finding) {
  const owners = analysis.files.find(file => file.path === finding.filePath)?.functions
    .filter(fn => fn.line <= finding.line && fn.endLine >= finding.line)
    .sort((a, b) => a.endLine - a.line - (b.endLine - b.line));
  const owner = "functionName" in finding ? finding.functionName : owners?.[0]?.name;
  return JSON.stringify([finding.type, finding.filePath, owner ?? "", finding.sink]);
}
function evidence(finding: Finding) {
  const points = [...finding.evidence, ...("checks" in finding ? finding.checks : []), ...("inputSources" in finding ? finding.inputSources : [])];
  return JSON.stringify({ reason: finding.reason, relationship: finding.relationship, severity: finding.severity,
    confidence: finding.confidence, reviewState: "reviewState" in finding ? finding.reviewState : undefined,
    points: points.map(p => ({ file: p.filePath, code: tokens(p.code), description: p.description,
      ...("control" in p ? { control: p.control, relation: p.relation, kind: p.kind } : {}) })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  });
}
function scope(analysis: RepositoryAnalysis) {
  return JSON.stringify({ scanner: analysis.scannerRevision ?? null,
    files: analysis.files.map(file => file.path).sort(),
    manifest: analysis.collection?.manifest?.map(file => [file.path, file.status, file.reason ?? null]).sort(),
    sql: analysis.sqlInjection?.version, xss: analysis.xss?.version, access: analysis.accessControl?.version,
  });
}

/** Comparison of persisted static facts only. Never infer a fix or copy manual verdicts. */
export function compareAnalyses(before: RepositoryAnalysis, after: RepositoryAnalysis) {
  if (before.repository !== after.repository || !before.collection?.commitSha || !after.collection?.commitSha
    || before.collection.commitSha === after.collection.commitSha) throw new Error("DIFFERENT_COMMIT_SNAPSHOTS_REQUIRED");
  const scopeChanged = scope(before) !== scope(after);
  return reviewKinds.map(kind => {
    const previous = scanPresentation(before, kind), current = scanPresentation(after, kind);
    const old = candidates(before, kind), next = candidates(after, kind);
    const unmatched = new Set(old.map((_, i) => i));
    const matched = new Map<number, number>();
    // Exact code matches first; IDs and line numbers deliberately do not participate.
    next.forEach((finding, i) => {
      const index = [...unmatched].find(j => anchor(before, old[j]) === anchor(after, finding) && tokens(old[j].code) === tokens(finding.code));
      if (index !== undefined) { matched.set(i, index); unmatched.delete(index); }
    });
    // A unique operation in the same named function may retain its identity as its code changes.
    // Ambiguous multiple operations are left separate rather than guessing correspondence.
    next.forEach((finding, i) => {
      if (matched.has(i)) return;
      const key = anchor(after, finding);
      const possible = [...unmatched].filter(j => anchor(before, old[j]) === key);
      if (possible.length === 1 && next.filter((f, j) => !matched.has(j) && anchor(after, f) === key).length === 1) {
        matched.set(i, possible[0]); unmatched.delete(possible[0]);
      }
    });
    const uncertain: string[] = [];
    if (previous.status === "failed" || current.status === "failed") uncertain.push("분석 실패");
    if (previous.status === "unsupported" || current.status === "unsupported") uncertain.push("미지원");
    if (previous.status === "partial" || current.status === "partial") uncertain.push("분석 범위 불완전");
    if (scopeChanged) uncertain.push("분석 범위 또는 분석기 버전 변경");
    const changes: CandidateChange[] = next.map((finding, i) => {
      const index = matched.get(i), prior = index === undefined ? undefined : old[index];
      return { before: prior, after: finding, state: prior ? "retained" : "new", codeChanged: !!prior && tokens(prior.code) !== tokens(finding.code),
        evidenceChanged: !!prior && evidence(prior) !== evidence(finding), uncertain: prior ? [] : uncertain };
    });
    for (const i of unmatched) changes.push({ before: old[i], state: "missing", codeChanged: false, evidenceChanged: false, uncertain });
    return { kind, previous, current, scopeChanged, changes };
  });
}
