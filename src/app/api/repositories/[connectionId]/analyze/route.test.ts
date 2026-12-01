import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ user: vi.fn(), access: vi.fn(), reserve: vi.fn(), token: vi.fn(), fetch: vi.fn(), update: vi.fn(), touch: vi.fn(), failed: vi.fn(), transaction: vi.fn() }));
vi.mock("@/lib/auth/currentUser", () => ({ requireUserId: mocks.user }));
vi.mock("@/lib/db", () => ({ db: { $transaction: mocks.transaction, analysisRun: { updateMany: mocks.failed } } }));
vi.mock("@/lib/repository/analysisAdmission", async original => ({ ...await original<typeof import("@/lib/repository/analysisAdmission")>(), reserveAnalysisRun: mocks.reserve }));
vi.mock("@/lib/github/appAuthentication", async original => ({ ...await original<typeof import("@/lib/github/appAuthentication")>(), getInstallationAccessToken: mocks.token }));
vi.mock("@/lib/github/repositoryAccess", () => ({
  RepositoryAccessError: class extends Error { constructor(message: string, public status: number) { super(message); } },
  requireRepositoryAccess: mocks.access, repositoryJson: (data: unknown, init?: ResponseInit) => Response.json(data, init),
  repositoryAccessResponse: (error: { status: number }) => Response.json({ message: "denied" }, { status: error.status }),
}));
import { GET } from "./route";
import { RepositoryAccessError } from "@/lib/github/repositoryAccess";
import { clearGithubRepositoryCachesForTests } from "@/lib/repository/loadGithubRepository";
import { clearGithubAnalysisCacheForTests } from "@/lib/repository/githubAnalysisCache";

const sha = "7635bddcb5743edac0f1075c523175a9d107918f";
const context = { params: Promise.resolve({ connectionId: "connection" }) };
const request = () => new Request("https://vulnlab.example/api/repositories/connection/analyze");
function archive() {
  const content = Buffer.from('import { Pool } from "pg"; const db = new Pool(); export function GET(req) { const hidden="PRIVATE_FIXTURE_LITERAL"; return db.query("SELECT " + req.url); }');
  const header = Buffer.alloc(512);
  header.write("fixture/app/api/search/route.ts");
  header.write(content.length.toString(8).padStart(11, "0") + "\0", 124, 12, "ascii"); header[156] = 48;
  return gzipSync(Buffer.concat([header, content, Buffer.alloc((512 - content.length % 512) % 512), Buffer.alloc(1024)]));
}
beforeEach(() => {
  vi.resetAllMocks(); clearGithubRepositoryCachesForTests(); clearGithubAnalysisCacheForTests();
  vi.spyOn(console, "info").mockImplementation(() => {}); vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.stubGlobal("fetch", mocks.fetch);
  mocks.user.mockResolvedValue("user"); mocks.access.mockResolvedValue({ id: "connection", repositoryId: "repo", repository: { fullName: "org/project", htmlUrl: "https://github.com/org/project" }, installation: { installationId: "42" } });
  mocks.reserve.mockResolvedValue({ id: "new-run" }); mocks.token.mockResolvedValue("PRIVATE_INSTALLATION_TOKEN");
  mocks.update.mockResolvedValue({ id: "new-run" }); mocks.touch.mockResolvedValue({ id: "connection" }); mocks.failed.mockResolvedValue({ count: 1 });
  mocks.transaction.mockImplementation(async work => work({ analysisRun: { update: mocks.update }, userRepository: { update: mocks.touch } }));
  mocks.fetch.mockImplementation(async (input, init) => {
    const path = new URL(String(input)).pathname;
    if (path.endsWith("/tarball/" + sha)) return new Headers(init.headers).get("Accept") === "application/vnd.github+json" ? new Response(archive()) : new Response("PRIVATE_HTTP_ERROR", { status: 415 });
    if (path.includes("/commits/")) return Response.json({ sha });
    return Response.json({ full_name: "org/project", default_branch: "main" });
  });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it("downloads through the real installation fetcher, analyzes, builds guides, persists and returns the new commit", async () => {
  const response = await GET(request(), context);
  expect(response.status).toBe(200);
  const result = await response.json();
  expect(result.collection.commitSha).toBe(sha); expect(result.savedReviewGuides.guides).toHaveLength(4);
  expect(result.files[0].sourceCode).toBe(""); expect(result.sqlInjection.findings).toHaveLength(1);
  expect(mocks.access).toHaveBeenCalledTimes(2);
  expect(mocks.update).toHaveBeenCalledOnce();
  expect(mocks.update.mock.calls[0][0]).toMatchObject({ where: { id: "new-run" }, data: { status: "COMPLETED", commitSha: sha, analysisResult: { analysis: { collection: { commitSha: sha } } } }, select: { id: true } });
  expect(mocks.failed).not.toHaveBeenCalled();
  const logs = vi.mocked(console.info).mock.calls;
  const stages = logs.filter(([label]) => label === "[repository-analysis.stage]").map(([, data]) => data);
  for (const stage of ["auth.repository-before", "github.archive.download", "github.archive.extract", "github.archive.parse", "github.files.collect", "ast.analysis", "security.sql-injection", "security.xss", "security.access-control", "guide.generate", "analysis.serialize", "analysis.restore", "db.save", "analysis.response"]) {
    expect(stages).toContainEqual(expect.objectContaining({ stage, outcome: "completed", durationMs: expect.any(Number) }));
  }
  expect(JSON.stringify(logs)).not.toMatch(/PRIVATE_|SELECT |req.url|Bearer/);
});

it("logs an actual archive rejection and marks only the pending run failed without replacing success data", async () => {
  mocks.fetch.mockImplementationOnce(() => Response.json({ full_name: "org/project", default_branch: "main" }))
    .mockImplementationOnce(() => Response.json({ sha })).mockImplementationOnce(() => new Response("PRIVATE_HTTP_ERROR", { status: 415 }));
  expect((await GET(request(), context)).status).toBe(502);
  expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.touch).not.toHaveBeenCalled();
  expect(mocks.failed).toHaveBeenCalledWith(expect.objectContaining({ where: { id: "new-run", status: "RUNNING" }, data: expect.objectContaining({ status: "FAILED" }) }));
  expect(console.info).toHaveBeenCalledWith("[repository-analysis.github-response]", { stage: "github.archive.download", status: 415 });
  expect(console.info).toHaveBeenCalledWith("[repository-analysis.stage]", expect.objectContaining({ stage: "github.archive.download", outcome: "failed", errorType: "Error" }));
  expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toContain("PRIVATE_");
});

it("retains all authentication and before/after repository access checks", async () => {
  mocks.user.mockRejectedValueOnce(new Error("PRIVATE_SESSION"));
  expect((await GET(request(), context)).status).toBe(401); expect(mocks.reserve).not.toHaveBeenCalled();
  mocks.access.mockRejectedValueOnce(new RepositoryAccessError("denied", 403));
  expect((await GET(request(), context)).status).toBe(403); expect(mocks.reserve).not.toHaveBeenCalled();
  const connection = await mocks.access();
  mocks.access.mockResolvedValueOnce(connection).mockRejectedValueOnce(new RepositoryAccessError("revoked", 403));
  expect((await GET(request(), context)).status).toBe(403); expect(mocks.update).not.toHaveBeenCalled();
});
