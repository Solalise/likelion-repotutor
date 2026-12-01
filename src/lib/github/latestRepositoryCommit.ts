import { createInstallationFetcher, getInstallationAccessToken } from "./appAuthentication";
import { GitHubApiError } from "./api";

const inFlight = new Map<string, Promise<{ sha: string; branch: string; checkedAt: string }>>();

/** Call only after fresh repository authorization. Coalesce concurrent requests, never cache access. */
export async function latestRepositoryCommit(input: { userId: string; connectionId: string; installationId: string; repository: string; branch: string }) {
  const key = JSON.stringify([input.userId, input.connectionId, input.installationId, input.repository, input.branch]);
  const pending = inFlight.get(key);
  if (pending) return pending;
  const work = (async () => {
    let stage = "target", code = "INVALID_COMMIT_TARGET", status: number | undefined;
    try {
      const [owner, repository, extra] = input.repository.split("/");
      if (!owner || !repository || extra || !input.branch || input.branch.length > 255) throw new Error("INVALID_COMMIT_TARGET");
      stage = "token"; code = "INSTALLATION_TOKEN_FAILED";
      const token = await getInstallationAccessToken(input.installationId);
      const fetcher = createInstallationFetcher(token);
      stage = "request"; code = "COMMIT_REQUEST_FAILED";
      const response = await fetcher(`https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repository)}/commits/${encodeURIComponent(input.branch)}`, {
        // The SHA media type avoids downloading commit patches or any source archive.
        headers: { Accept: "application/vnd.github.sha" }, cache: "no-store", signal: AbortSignal.timeout(15_000),
      });
      status = response.status;
      if (!response.ok) { code = "COMMIT_HTTP_ERROR"; throw new Error("COMMIT_LOOKUP_FAILED"); }
      stage = "response"; code = "COMMIT_RESPONSE_READ_FAILED";
      const sha = (await response.text()).trim();
      stage = "parse"; code = "INVALID_COMMIT_SHA";
      if (!/^[a-f0-9]{40}$/i.test(sha)) throw new Error("INVALID_COMMIT_SHA");
      return { sha: sha.toLowerCase(), branch: input.branch, checkedAt: new Date().toISOString() };
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") code = "COMMIT_TIMEOUT";
      if (error instanceof Error && error.name === "AbortError") code = "COMMIT_ABORTED";
      // Never log input, token, response body, URL, error message or stack.
      console.warn("[github.latest-commit.failed]", { stage, code, status: error instanceof GitHubApiError ? error.status : status });
      throw error;
    }
  })();
  inFlight.set(key, work);
  try { return await work; }
  finally { if (inFlight.get(key) === work) inFlight.delete(key); }
}
