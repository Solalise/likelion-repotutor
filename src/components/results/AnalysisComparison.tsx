import type { RepositoryAnalysis } from "@/types/analysis";
import { compareAnalyses, type CandidateChange } from "@/lib/results/analysisComparison";
import { securityRecordLabels } from "@/types/securityTestRecord";
import type { SecurityRecordKind } from "@/types/securityTestRecord";
import { scanStatusLabels } from "@/types/scanCoverage";
import { SourceCodeViewer } from "@/components/repository/SourceCodeViewer";

const labels = { new: "신규 후보", retained: "유지된 후보", missing: "더 이상 관찰되지 않는 후보" };
function CandidateEvidence({ title, finding }: { title: string; finding?: CandidateChange["before"] }) {
  if (!finding) return <p>{title}: 대응 후보 없음</p>;
  const points = [...finding.evidence, ...("checks" in finding ? finding.checks : []), ...("inputSources" in finding ? finding.inputSources : [])];
  return <section><h5>{title} · {finding.filePath}:{finding.line}</h5>
    <SourceCodeViewer sourceCode={finding.code} startLine={finding.line}/>
    <p>판단 근거: {finding.reason}</p><p>정적 관계: {finding.relationship} · 신뢰도: {finding.confidence}</p>
    {"reviewState" in finding && <p>검사 관찰 상태: {finding.reviewState}</p>}
    {points.map((point, i) => <details key={i}><summary>{point.filePath}:{point.line} · {point.description}</summary>
      <SourceCodeViewer sourceCode={point.code} startLine={point.line}/>{"control" in point && <p>{point.kind} · {point.control} · {point.relation}</p>}</details>)}
  </section>;
}
function Snapshot({ label, analysis }: { label: string; analysis: RepositoryAnalysis }) {
  return <p>{label}: <code>{analysis.collection?.commitSha}</code> · 분석 일시: {analysis.analyzedAt
    ? <time dateTime={analysis.analyzedAt}>{new Date(analysis.analyzedAt).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })}</time> : "미확인"}</p>;
}
function RelatedEvidence({ analysis, kind, filePath }: { analysis: RepositoryAnalysis; kind: SecurityRecordKind; filePath: string }) {
  const points = kind === "SQL_INJECTION" ? analysis.sqlInjection?.coverage?.sinks : kind === "XSS" ? analysis.xss?.coverage?.sinks : analysis.accessControl?.boundaries;
  const related = points?.filter(point => point.filePath === filePath) ?? [];
  return <section><p>대응 후보가 없는 쪽의 동일 파일 수집 근거입니다. 동일 작업이나 방어 성공의 증거로 자동 연결하지 않습니다.</p>
    {related.slice(0, 3).map((point, i) => <details key={i}><summary>{point.filePath}:{point.line} · {point.description}</summary><SourceCodeViewer sourceCode={point.code} startLine={point.line}/></details>)}
    {!related.length && <p>이 파일의 추가 코드 근거가 영구 저장 결과에 없습니다. 코드 삭제·수정이나 해결 여부를 추측하지 않습니다.</p>}
    {related.length > 3 && <p>동일 파일의 대표 근거 3개만 표시합니다.</p>}
  </section>;
}
export function AnalysisComparison({ before, after, unavailable }: { before?: RepositoryAnalysis; after?: RepositoryAnalysis; unavailable?: string }) {
  return <section className="vl-card" aria-label="수정 전후 분석 비교"><h2>수정 전후 분석 비교</h2>
    <p>최근 성공 분석과 직전 다른 커밋의 성공 분석을 비교합니다. 현재 분석은 최신 코드 반영 여부와 별개인 마지막 성공 결과입니다. 새 커밋 감지·재분석은 내 웹서비스에서 진행하세요.</p>
    {before && <Snapshot label="이전 성공 분석" analysis={before}/>}{after && <Snapshot label="현재 성공 분석" analysis={after}/>}
    <p>후보가 사라져도 취약점 해결을 확정하지 않습니다. 수동 기록은 커밋·환경별로 별도 보존하며 비교 결과로 변경하지 않습니다.</p>
    {before && after ? <>
      <p>줄 번호와 후보 ID는 동일성 판단에서 제외합니다. 동일 파일·함수·작업의 코드가 일치하면 유지로 분류하며, 유일한 작업끼리는 코드가 바뀌어도 대응합니다. 파일·함수 이름 변경, 중복 작업, 저장 시 생략된 리터럴은 정확한 대응에 한계가 있습니다.</p>
      {compareAnalyses(before, after).map(row => <article key={row.kind}><h3>{securityRecordLabels[row.kind]}</h3>
        <p>이전 후보 {row.previous.candidates}개 · {scanStatusLabels[row.previous.status]} → 현재 후보 {row.current.candidates}개 · {scanStatusLabels[row.current.status]}</p>
        <p>신규 후보 {row.changes.filter(c => c.state === "new").length}개 · 유지된 후보 {row.changes.filter(c => c.state === "retained").length}개 · 더 이상 관찰되지 않는 후보 {row.changes.filter(c => c.state === "missing").length}개</p>
        {row.scopeChanged && <p>분석 범위 또는 분석기 버전이 달라 직접적인 증감 판단에 제한이 있습니다.</p>}
        {row.changes.map((change, i) => <details key={i}><summary>{labels[change.state]} · {(change.after ?? change.before)!.filePath} · {(change.after ?? change.before)!.sink}</summary>
          {!!change.uncertain.length && <p>비교 제한: {change.uncertain.join(" · ")}. 후보의 실제 추가·제거 여부는 판단할 수 없습니다.</p>}
          {change.state === "missing" && !change.uncertain.length && <p>현재 정적 분석에서 대응 후보를 관찰하지 못했습니다. 실제 방어 동작과 해결 여부는 별도 확인이 필요합니다.</p>}
          {change.state === "retained" && <p>{change.codeChanged ? "동일 함수·작업의 코드 변경" : "후보 코드 유지"} · {change.evidenceChanged ? "판단 근거 변경" : "판단 근거 유지"}{change.before!.line !== change.after!.line ? " · 줄 위치 변경" : ""}</p>}
          <CandidateEvidence title="이전 근거" finding={change.before}/><CandidateEvidence title="현재 근거" finding={change.after}/>
          {!change.after && <RelatedEvidence analysis={after} kind={row.kind} filePath={change.before!.filePath}/>}
          {!change.before && <RelatedEvidence analysis={before} kind={row.kind} filePath={change.after!.filePath}/>}
        </details>)}
        {!row.changes.length && <p>두 분석에서 표시할 후보가 없습니다. 분석 상태를 함께 확인하세요.</p>}
      </article>)}
    </> : <p role="status">{unavailable ?? "서로 다른 커밋의 성공 분석 2개가 필요합니다. 이전 분석 또는 저장된 근거가 없어 비교할 수 없습니다."}</p>}
  </section>;
}
