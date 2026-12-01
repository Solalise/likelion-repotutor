import { analyzeSourceFiles } from "@/lib/ast/analyzer";
import { serializeAnalysis, restoreAnalysis } from "@/lib/repository/persistedAnalysis";

const pool = 'import { Pool } from "pg"; const db = new Pool();';
/** Synthetic vulnerable/changed code, using the real analyzer and durable storage format. */
function buildFixture(fixed = false, leadingLines = 0) {
  const sql = (body: string) => `${pool}\nexport function GET(req) {\nconst id = new URL(req.url).searchParams.get("id");\n${body}\n}`;
  const sources = [
    { path: "app/api/search/route.ts", content: sql(fixed ? 'return db.query("SELECT * FROM items WHERE id=$1", [id]);' : 'return db.query("SELECT * FROM items WHERE id=" + id);') },
    { path: "app/api/retained/route.ts", content: sql('return db.query("SELECT * FROM items WHERE id=" + id);') },
    { path: "app/api/new/route.ts", content: sql(fixed ? 'return db.query("SELECT * FROM items WHERE id=" + id);' : 'return Response.json({id});') },
    { path: "app/api/html/route.ts", content: `export function GET(req) { ${fixed ? 'return Response.json({value:req.url});' : 'return new Response(req.url,{headers:{"Content-Type":"text/html"}});'} }` },
    { path: "app/api/admin/docs/route.ts", content: `import { PrismaClient } from "@prisma/client";
import { getServerSession } from "next-auth";
const prisma = new PrismaClient();
export async function GET(req) {
  const id = new URL(req.url).searchParams.get("id");
  const session = await getServerSession();
  ${fixed ? 'if(session.user.role !== "admin") throw new Error("Denied");' : ''}
  const doc = await prisma.document.findUnique({where:{id${fixed ? ',ownerId:session.user.id' : ''}}});
  ${fixed ? '' : 'if(session.user.role !== "admin") throw new Error("Denied");'}
  return Response.json(doc);
}` },
  ].map(source => ({ ...source, content: "\n".repeat(leadingLines) + source.content }));
  const sha = (fixed ? "b" : leadingLines ? "c" : "a").repeat(40);
  const analysis = { ...analyzeSourceFiles(sources, "org/app"), source: "github" as const,
    collection: { source: "github" as const, commitSha: sha, discoveredFiles: sources.length, collectedFiles: sources.length, totalBytes: 0, durationMs: 0, partial: false } };
  const run = { id: fixed ? "new-run" : "old-run", commitSha: sha, completedAt: new Date(fixed ? "2026-12-01T03:00:00Z" : "2026-12-01T02:00:00Z"), analysisResult: serializeAnalysis(analysis) };
  return { run, analysis: restoreAnalysis(run, "org/app")! };
}

const fixtures = new Map<string, ReturnType<typeof buildFixture>>();
export function comparisonFixture(fixed = false, leadingLines = 0) {
  const key = `${fixed}:${leadingLines}`;
  if (!fixtures.has(key)) fixtures.set(key, buildFixture(fixed, leadingLines));
  return structuredClone(fixtures.get(key)!);
}
