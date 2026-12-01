import { safeExplanationText } from "@/lib/ai/guideValidation";
import { isDeepStrictEqual } from "node:util";
import ts from "typescript";
import { createHash } from "node:crypto";
import type { RepositoryAnalysis } from "@/types/analysis";
import type { GuideBundle } from "@/lib/security-lab/reviewGuide";
import { buildReviewGuides } from "@/lib/security-lab/reviewGuide";
import { presentGuideBundle } from "@/lib/ai/guideDisplaySteps";
import { containsCredentialMaterial } from "@/lib/security-lab/manualAccess";
import { analysisStageSync } from "./analysisDiagnostics";

export const ANALYSIS_STORAGE_VERSION = 1;

/** Keep bounded evidence, never literal values, comments or environment access. */
export function storedCode(code: string): string {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, false, ts.LanguageVariant.JSX, code.slice(0, 1800));
  const hidden = new Set([ts.SyntaxKind.StringLiteral, ts.SyntaxKind.NoSubstitutionTemplateLiteral,
    ts.SyntaxKind.TemplateHead, ts.SyntaxKind.TemplateMiddle, ts.SyntaxKind.TemplateTail,
    ts.SyntaxKind.NumericLiteral, ts.SyntaxKind.JsxText, ts.SyntaxKind.RegularExpressionLiteral,
    ts.SyntaxKind.SingleLineCommentTrivia, ts.SyntaxKind.MultiLineCommentTrivia]);
  let result = "";
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
    const text = scanner.getTokenText();
    result += hidden.has(token) ? text.replace(/[^\r\n]/g, " ").replace(/^ +/, "[비공개 값 생략]") : text;
  }
  return safeText(result);
}

function safeText(value: string): string {
  return containsCredentialMaterial(value)
    || /\b(?:process\.env|import\.meta\.env|Deno\.env)|\b(?:gh[pousr]_[\w]+|github_pat_[\w]+|gsk_[\w]+|sk-[\w-]+|AKIA[\w]+)|-----BEGIN .*PRIVATE KEY-----/i.test(value)
    ? "[비공개 정보 생략]" : value;
}

/** Only server-produced structures enter this function. Strip all complete source copies. */
function clean(value: unknown, key = ""): unknown {
  if (typeof value === "string") {
    if (key === "sourceCode") return "";
    if (/^(?:code|evidence|expression|query)$|Expression$/.test(key)) return storedCode(value);
    const safe = safeText(value);
    // References must keep equality across IDs, edge endpoints and guide citations.
    // Never turn distinct sensitive identities into a shared display placeholder.
    if (safe !== value && /^(?:id|path|filePath|location|source|target)$|Ids?$/.test(key)) {
      return `private-ref:${createHash("sha256").update(value).digest("hex")}`;
    }
    return safe;
  }
  if (Array.isArray(value)) return value.map(item => clean(item, key));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value)
    .filter(([name]) => !["packageManifests", "savedReviewGuides", "analyzedAt"].includes(name))
    .map(([name, item]) => [name, clean(item, name)]));
  return value;
}

export function storedGuide(bundle: GuideBundle): GuideBundle {
  return clean(bundle) as GuideBundle;
}

export function serializeAnalysis(analysis: RepositoryAnalysis) {
  return { version: ANALYSIS_STORAGE_VERSION, analysis: clean(analysis) as RepositoryAnalysis,
    baseGuide: analysisStageSync("guide.generate", () => storedGuide(presentGuideBundle({ guides: buildReviewGuides(analysis), origin: "fallback", reason: "저장된 기본 가이드" }))) };
}

/** Saved AI may add validated prose only; every source and static decision must match. */
export function validateStoredGuide(value: unknown, baseline: GuideBundle): GuideBundle | null {
  try {
    const bundle = JSON.parse(JSON.stringify(value)) as GuideBundle;
    if (bundle.origin !== "ai" || !Array.isArray(bundle.guides) || bundle.guides.length !== baseline.guides.length) return null;
    const checked = bundle.guides.map((guide, index) => {
      const base = baseline.guides[index];
      if (guide.sources.length !== base.sources.length || guide.steps.length !== base.steps.length) throw new Error("GUIDE_MISMATCH");
      const prose = (value: string, original: string, markers: string[], roleObserved: boolean) => {
        if (value === original) return original;
        const marker = markers.find(marker => value.startsWith(original + marker));
        if (!marker) throw new Error("GUIDE_MISMATCH");
        const text = safeExplanationText(value.slice(original.length + marker.length));
        if (!roleObserved && /관리자|관리 역할/.test(text)) throw new Error("UNOBSERVED_ROLE");
        return original;
      };
      return { ...guide,
        sources: guide.sources.map((source, i) => ({ ...source, reason: prose(source.reason, base.sources[i].reason, ["\nAI 코드 설명: "], base.sources[i].role === "role") })),
        steps: guide.steps.map((step, i) => ({ ...step, explanation: prose(step.explanation, base.steps[i].explanation, ["\nAI 참고 설명: ", "\n참고: "], base.sources.some(source => source.role === "role")) })),
      };
    });
    if (!isDeepStrictEqual(checked, JSON.parse(JSON.stringify(baseline.guides)))) return null;
    return { guides: bundle.guides, origin: "ai" };
  } catch { return null; }
}

export function restoreAnalysis(run: { analysisResult?: unknown; reviewGuide?: unknown; completedAt?: Date | null; commitSha?: string | null }, repository: string): RepositoryAnalysis | null {
  const stored = run.analysisResult as ReturnType<typeof serializeAnalysis> | null;
  if (!stored || stored.version !== ANALYSIS_STORAGE_VERSION) return null;
  const analysis = stored.analysis;
  if (!analysis || analysis.repository !== repository || analysis.source !== "github" || !run.commitSha
    || analysis.collection?.commitSha !== run.commitSha || !Array.isArray(analysis.files)
    || !Array.isArray(analysis.nodes) || !Array.isArray(analysis.edges) || !analysis.stats) return null;
  return { ...analysis, analyzedAt: run.completedAt?.toISOString(), savedReviewGuides: validateStoredGuide(run.reviewGuide, stored.baseGuide) ?? stored.baseGuide };
}
