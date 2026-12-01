import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ token: vi.fn(), fetcher: vi.fn() }));
vi.mock("@/lib/db", () => ({ db: {} }));
vi.mock("./appAuthentication", async original => ({ ...await original<typeof import("./appAuthentication")>(), getInstallationAccessToken: mocks.token }));
import { latestRepositoryCommit } from "./latestRepositoryCommit";
import { githubHeaders, githubResponse } from "./api";
const input = { userId: "user", connectionId: "own", installationId: "42", repository: "org/app", branch: "feature/new" };
beforeEach(() => { vi.resetAllMocks(); mocks.token.mockResolvedValue("private-token"); vi.stubGlobal("fetch", mocks.fetcher); vi.spyOn(console, "warn").mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it("requests only SHA metadata for the encoded target branch and coalesces concurrent checks", async () => {
  let resolve!: (response: Response) => void;
  mocks.fetcher.mockImplementation(() => new Promise(done => { resolve = done; }));
  const first = latestRepositoryCommit(input), second = latestRepositoryCommit(input);
  await vi.waitFor(() => expect(mocks.fetcher).toHaveBeenCalledTimes(1));
  resolve(new Response("a".repeat(40)));
  const [a, b] = await Promise.all([first, second]);
  expect(a).toEqual(b); expect(a).toMatchObject({ sha: "a".repeat(40), branch: "feature/new" });
  const [target, init] = mocks.fetcher.mock.calls[0];
  expect(String(target)).toBe("https://api.github.com/repos/org/app/commits/feature%2Fnew");
  expect(new Headers(init.headers).get("Accept")).toBe("application/vnd.github.sha");
  expect(init.cache).toBe("no-store");
  mocks.fetcher.mockResolvedValueOnce(new Response("b".repeat(40)));
  expect(await latestRepositoryCommit(input)).toMatchObject({ sha: "b".repeat(40) });
  expect(mocks.fetcher).toHaveBeenCalledTimes(2);
});

it("rejects malformed or failed responses and lets a later request retry", async () => {
  mocks.fetcher.mockResolvedValueOnce(new Response("private internal error", { status: 403 }))
    .mockResolvedValueOnce(new Response("invalid sha"))
    .mockResolvedValueOnce(new Response("c".repeat(40)));
  await expect(latestRepositoryCommit(input)).rejects.toThrow("COMMIT_LOOKUP_FAILED");
  await expect(latestRepositoryCommit(input)).rejects.toThrow("INVALID_COMMIT_SHA");
  expect(await latestRepositoryCommit(input)).toMatchObject({ sha: "c".repeat(40) });
  expect(console.warn).toHaveBeenCalledWith("[github.latest-commit.failed]", { stage: "request", code: "COMMIT_HTTP_ERROR", status: 403 });
  expect(console.warn).toHaveBeenCalledWith("[github.latest-commit.failed]", { stage: "parse", code: "INVALID_COMMIT_SHA", status: 200 });
  expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toMatch(/private-token|private internal error|invalid sha|org\/app|feature\/new/);
});

it("preserves SHA negotiation through the real installation fetcher and header builder", async () => {
  const sha = "7635bdd" + "a".repeat(33);
  mocks.fetcher.mockImplementation(async (_url, init) => new Headers(init.headers).get("accept") === "application/vnd.github.sha"
    ? new Response(sha + "\n") : Response.json({ sha }));
  expect(await latestRepositoryCommit(input)).toMatchObject({ sha });
  expect(new Headers(mocks.fetcher.mock.calls[0][1].headers).get("authorization")).toBe("Bearer private-token");
});

it("uses JSON only by default, preserves explicit Accept in every HeadersInit form, and keeps server authorization", async () => {
  const variants: HeadersInit[] = [{ accept: "application/vnd.github.sha" }, new Headers({ ACCEPT: "application/vnd.github.sha" }), [["aCcEpT", "application/vnd.github.sha"]]];
  for (const extra of variants) expect(githubHeaders("server-token", extra).get("accept")).toBe("application/vnd.github.sha");
  expect(githubHeaders("server-token", { Authorization: "untrusted" }).get("authorization")).toBe("Bearer server-token");
  mocks.fetcher.mockResolvedValueOnce(Response.json({}));
  await githubResponse("/user", "server-token");
  const headers = new Headers(mocks.fetcher.mock.calls[0][1].headers);
  expect(headers.get("accept")).toBe("application/vnd.github+json");
  expect(headers.get("x-github-api-version")).toBe("2022-11-28");
});

it("logs token, timeout and network failures by safe codes without error details", async () => {
  mocks.token.mockRejectedValueOnce(new Error("PRIVATE token key path"));
  await expect(latestRepositoryCommit(input)).rejects.toThrow();
  expect(console.warn).toHaveBeenLastCalledWith("[github.latest-commit.failed]", { stage: "token", code: "INSTALLATION_TOKEN_FAILED", status: undefined });
  mocks.fetcher.mockRejectedValueOnce(new DOMException("PRIVATE URL", "TimeoutError")).mockRejectedValueOnce(new TypeError("PRIVATE network"));
  await expect(latestRepositoryCommit(input)).rejects.toThrow();
  expect(console.warn).toHaveBeenLastCalledWith("[github.latest-commit.failed]", { stage: "request", code: "COMMIT_TIMEOUT", status: undefined });
  await expect(latestRepositoryCommit(input)).rejects.toThrow();
  expect(console.warn).toHaveBeenLastCalledWith("[github.latest-commit.failed]", { stage: "request", code: "COMMIT_REQUEST_FAILED", status: undefined });
  expect(JSON.stringify(vi.mocked(console.warn).mock.calls)).not.toContain("PRIVATE");
});
