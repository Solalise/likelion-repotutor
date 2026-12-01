import { containsCredentialMaterial } from "@/lib/security-lab/manualAccess";

export function safeText(value: unknown, max = 220) {
  if (typeof value !== "string" || !value.trim() || value.length > max || containsCredentialMaterial(value)
    || /https?:|[\\/]|`|<[^>]*>|(?:\.[cm]?[jt]sx?\b)|:\d|@|javascript:|onerror|onload|union\s+select|curl|fetch\s*\(|document\.|우회|탈취|스크립트.{0,12}(?:삽입|생성)|(?:검사|필터).{0,6}(?:없습니다|없음|없거나)|이스케이프.{0,8}(?:미적용|미사용)|취약점.{0,8}확정(?:입니다|됐|되었|됩니다)/i.test(value.replace(/\bA\/B\b/g, "A B"))) throw new Error("UNSAFE_GUIDE_TEXT");
  const allowed = new Set(["SQL", "HTML", "DB", "API", "ORM", "JSX", "XSS", "IDOR", "MongoDB", "Mongoose", "FormData", "Next", "js", "React", "Prisma", "PostgreSQL", "MySQL", "SQLite", "TypeORM", "Sequelize", "Drizzle", "A", "B"]);
  if ((value.match(/[A-Za-z_$][A-Za-z0-9_$]*/g) ?? []).some(word => !allowed.has(word))) throw new Error("UNSUPPORTED_NAME");
  // Named service screens cannot be introduced in prose; actual labels are materialized below.
  if (/(?:결제|주문|장바구니|문의|게시판|관리자 페이지|관리자 화면)/.test(value)) throw new Error("INVENTED_FEATURE_NAME");
  return value.trim();
}
export function safeExplanationText(text: unknown) {
  const checked = safeText(text, 180);
  if (/안전(?:합니다|함)|차단(?:됩니다|됨)|검증(?:되었습니다|완료)|취약(?:합니다|함)|실행(?:되었습니다|됨)|현재 구현은/.test(checked)) throw new Error("UNCONFIRMED_SECURITY_CLAIM");
  return checked;
}
