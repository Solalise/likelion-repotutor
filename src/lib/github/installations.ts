import type { Prisma } from "@prisma/client";
import { db } from "@/lib/db";
import { getGitHubUserAccessToken, githubJson } from "./api";
import { cache } from "react";
import { measure } from "@/lib/performance";

export interface GitHubInstallationPayload {
  id: number;
  account: { id: number; login: string; type: string };
  repository_selection: string;
  permissions: Record<string, string>;
  suspended_at: string | null;
}

export interface GitHubRepositoryPayload {
  id: number;
  name: string;
  full_name: string;
  html_url: string;
  default_branch: string;
  private: boolean;
  archived: boolean;
  visibility?: "public" | "private" | "internal";
  owner: { login: string };
  permissions?: { admin?: boolean; maintain?: boolean; push?: boolean; pull?: boolean };
}

export class GitHubAccessDeniedError extends Error {}

// Never reconcile a truncated/partial snapshot as if it were the complete list.
async function completeList<T extends { id: number }>(pathname: string, key: string, token: string, onPage?: (durationMs: number) => void): Promise<T[]> {
  const items: T[] = [];
  const seen = new Set<number>();
  let expectedTotal: number | undefined;
  for (let page = 1; page <= 10; page += 1) {
    const started = performance.now();
    const payload = await measure(`github.${key}.page`, () => githubJson<Record<string, unknown>>(`${pathname}?per_page=100&page=${page}`, token, {
      signal: AbortSignal.timeout(15_000),
    })).finally(() => onPage?.(performance.now() - started));
    const total = payload.total_count;
    const batch = payload[key];
    if (typeof total !== "number" || !Number.isSafeInteger(total) || total < 0 || total > 1000
      || (expectedTotal !== undefined && expectedTotal !== total) || !Array.isArray(batch) || batch.length > 100) {
      throw new Error("GitHub 권한 목록을 완전히 확인하지 못했습니다.");
    }
    expectedTotal = total;
    for (const item of batch) {
      if (!item || !Number.isSafeInteger(item.id) || item.id <= 0 || seen.has(item.id)) {
        throw new Error("GitHub 권한 목록을 검증하지 못했습니다.");
      }
      seen.add(item.id);
      items.push(item as T);
    }
    if (items.length === total) return items;
    if (batch.length < 100 || items.length > total) break;
  }
  throw new Error("GitHub 권한 목록을 완전히 확인하지 못했습니다.");
}

export function installationCanReadContents(installation: GitHubInstallationPayload): boolean {
  return installation.suspended_at === null
    && (installation.permissions?.contents === "read" || installation.permissions?.contents === "write");
}

export function repositoryCanRead(repository: GitHubRepositoryPayload): boolean {
  const permissions = repository.permissions;
  return permissions?.pull === true || permissions?.push === true || permissions?.maintain === true || permissions?.admin === true;
}

export const listAccessibleRepositories = cache(function listAccessibleRepositories(installationId: string, token: string): Promise<GitHubRepositoryPayload[]> {
  if (!/^\d+$/.test(installationId)) throw new Error("GitHub installation ID가 올바르지 않습니다.");
  return completeList<GitHubRepositoryPayload>(`/user/installations/${installationId}/repositories`, "repositories", token);
});

// RSC request-scoped reuse. API route handlers still perform fresh before/after checks.
const userInstallations = cache(async (userId: string) => {
  const token = await getGitHubUserAccessToken(userId);
  return { token, installations: await completeList<GitHubInstallationPayload>("/user/installations", "installations", token) };
});

/** Check live permissions without rewriting every repository during page navigation. */
export async function listUserRepositoryPermissions(userId: string) {
  const { token, installations } = await userInstallations(userId);
  const groups = await Promise.all(installations.filter(installationCanReadContents).map(async installation => {
    const installationId = String(installation.id);
    const repositories = await listAccessibleRepositories(installationId, token);
    return repositories.filter(repositoryCanRead).map(repository => ({ installationId, repository }));
  }));
  return groups.flat();
}

export async function findAccessibleInstallation(userId: string, installationId: string): Promise<{ installation: GitHubInstallationPayload; token: string }> {
  const { token, installations } = await userInstallations(userId);
  const installation = installations.find((item) => String(item.id) === installationId);
  if (installation) return { installation, token };
  throw new GitHubAccessDeniedError("현재 GitHub 사용자에게 허용된 installation이 아닙니다.");
}

/** Explicit list-load scope, also effective outside RSC. Never reuse across requests/users. */
export function createInstallationPermissionReader(userId: string) {
  const metrics = { githubCalls: 0, githubMs: 0 };
  const onPage = (durationMs: number) => { metrics.githubCalls++; metrics.githubMs += durationMs; };
  let tokenWork: Promise<string> | undefined;
  let snapshot: Promise<GitHubInstallationPayload[]> | undefined;
  const primeToken = () => tokenWork ??= getGitHubUserAccessToken(userId);
  const repositories = new Map<string, Promise<GitHubRepositoryPayload[]>>();
  const readRepositories = (installationId: string, token: string) => {
    let work = repositories.get(installationId);
    if (!work) {
      if (!/^\d+$/.test(installationId)) return Promise.reject(new Error("INVALID_INSTALLATION_ID"));
      work = completeList<GitHubRepositoryPayload>(`/user/installations/${installationId}/repositories`, "repositories", token, onPage);
      repositories.set(installationId, work);
    }
    return work;
  };
  return {
    metrics,
    primeToken,
    async findAccessibleInstallation(_userId: string, installationId: string) {
      if (_userId !== userId) throw new GitHubAccessDeniedError("권한 조회 사용자 불일치");
      const token = await primeToken();
      snapshot ??= completeList<GitHubInstallationPayload>("/user/installations", "installations", token, onPage);
      // User-token endpoints can run independently. Neither result is exposed until both checks pass.
      void readRepositories(installationId, token).catch(() => {});
      const installations = await snapshot;
      const installation = installations.find(item => String(item.id) === installationId);
      if (!installation) throw new GitHubAccessDeniedError("허용된 installation이 없습니다.");
      return { installation, token };
    },
    listAccessibleRepositories(installationId: string, token: string) {
      return readRepositories(installationId, token);
    },
  };
}

function permissionOf(repository: GitHubRepositoryPayload): "ADMIN" | "WRITE" | "READ" {
  if (repository.permissions?.admin) return "ADMIN";
  if (repository.permissions?.maintain || repository.permissions?.push) return "WRITE";
  return "READ";
}

function visibilityOf(repository: GitHubRepositoryPayload): "PUBLIC" | "PRIVATE" | "INTERNAL" {
  if (repository.visibility === "internal") return "INTERNAL";
  return repository.private ? "PRIVATE" : "PUBLIC";
}

export async function saveAndSyncInstallation(
  userId: string,
  installation: GitHubInstallationPayload,
  userToken: string,
): Promise<number> {
  const installationId = String(installation.id);
  const repositories = installationCanReadContents(installation)
    ? (await listAccessibleRepositories(installationId, userToken)).filter(repositoryCanRead) : [];
  const savedInstallation = await db.gitHubInstallation.upsert({
    where: { userId_installationId: { userId, installationId } },
    update: {
      accountId: String(installation.account.id), accountLogin: installation.account.login, accountType: installation.account.type,
      repositorySelection: installation.repository_selection, permissions: installation.permissions as Prisma.InputJsonValue,
      suspendedAt: installation.suspended_at ? new Date(installation.suspended_at) : null, lastSyncedAt: new Date(),
    },
    create: {
      userId, installationId, accountId: String(installation.account.id), accountLogin: installation.account.login,
      accountType: installation.account.type, repositorySelection: installation.repository_selection,
      permissions: installation.permissions as Prisma.InputJsonValue,
      suspendedAt: installation.suspended_at ? new Date(installation.suspended_at) : null, lastSyncedAt: new Date(),
    },
  });
  const activeRepositoryIds: string[] = [];
  for (const item of repositories) {
    const repository = await db.repository.upsert({
      where: { githubRepositoryId: String(item.id) },
      update: {
        owner: item.owner.login, name: item.name, fullName: item.full_name, htmlUrl: item.html_url,
        defaultBranch: item.default_branch, visibility: visibilityOf(item), isPrivate: item.private,
        isArchived: item.archived, lastGithubSyncAt: new Date(),
      },
      create: {
        githubRepositoryId: String(item.id), owner: item.owner.login, name: item.name, fullName: item.full_name,
        htmlUrl: item.html_url, defaultBranch: item.default_branch, visibility: visibilityOf(item),
        isPrivate: item.private, isArchived: item.archived, lastGithubSyncAt: new Date(),
      },
    });
    activeRepositoryIds.push(repository.id);
    await db.userRepository.upsert({
      where: { userId_repositoryId: { userId, repositoryId: repository.id } },
      update: { installationId: savedInstallation.id, permission: permissionOf(item), active: true },
      create: { userId, repositoryId: repository.id, installationId: savedInstallation.id, permission: permissionOf(item) },
    });
  }
  await db.userRepository.updateMany({
    where: {
      userId,
      installationId: savedInstallation.id,
      ...(activeRepositoryIds.length > 0 ? { repositoryId: { notIn: activeRepositoryIds } } : {}),
    },
    data: { active: false },
  });
  return repositories.length;
}

export async function syncAllUserInstallations(userId: string): Promise<number> {
  const token = await getGitHubUserAccessToken(userId);
  const installations = await completeList<GitHubInstallationPayload>("/user/installations", "installations", token);
  const installationIds = installations.map((installation) => String(installation.id));
  // Revoke disappeared installations only after obtaining a complete snapshot.
  await db.userRepository.updateMany({
    where: { userId, ...(installationIds.length ? { installation: { installationId: { notIn: installationIds } } } : {}) },
    data: { active: false },
  });
  let count = 0;
  for (const installation of installations) count += await saveAndSyncInstallation(userId, installation, token);
  return count;
}
