import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllGlobals());

describe("GitHub installation fetcher", () => {
  it("rewrites codeload downloads to the authenticated archive API", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/repotutor");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response("archive", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const { createInstallationFetcher } = await import("./appAuthentication");
    const installationFetch = createInstallationFetcher("installation-secret");
    await installationFetch("https://codeload.github.com/acme/project/tar.gz/0123456789abcdef0123456789abcdef01234567", { headers: { Accept: "application/gzip" } });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.github.com/repos/acme/project/tarball/0123456789abcdef0123456789abcdef01234567");
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer installation-secret");
    expect(new Headers(init?.headers).get("accept")).toBe("application/vnd.github+json");
  });

  it("keeps the SHA media type for commit metadata requests", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/repotutor");
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response("a".repeat(40)));
    vi.stubGlobal("fetch", fetchMock);
    const { createInstallationFetcher } = await import("./appAuthentication");
    await createInstallationFetcher("installation-secret")("https://api.github.com/repos/acme/project/commits/main", { headers: { Accept: "application/vnd.github.sha" } });
    expect(new Headers(fetchMock.mock.calls[0][1]?.headers).get("accept")).toBe("application/vnd.github.sha");
  });

  it("rejects non-GitHub targets before sending a token", async () => {
    vi.stubEnv("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/repotutor");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { createInstallationFetcher } = await import("./appAuthentication");
    await expect(createInstallationFetcher("secret")("https://example.com/archive.tar.gz")).rejects.toThrow(/허용되지 않은/);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
