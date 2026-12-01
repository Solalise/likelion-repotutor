import { afterEach, expect, it, vi } from "vitest";
import { measure, timedQueries, timedRoute } from "./performance";
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });
it("measures DB operations without logging user queries or results", async () => {
  vi.stubEnv("PERFORMANCE_LOGS", "1");
  const log = vi.spyOn(console, "info").mockImplementation(() => {});
  const findMany = vi.fn().mockResolvedValue([{ private: "private-result" }]);
  const db = timedQueries({ userRepository: { findMany } }, "services");
  expect(await db.userRepository.findMany({ where: { userId: "private-user" } })).toEqual([{ private: "private-result" }]);
  expect(findMany).toHaveBeenCalledExactlyOnceWith({ where: { userId: "private-user" } });
  expect(log).toHaveBeenCalledWith("[performance]", { operation: "services.db.userRepository.findMany", durationMs: expect.any(Number) });
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/private-user|private-result/);
});
it("preserves failures and does not emit raw error details", async () => {
  vi.stubEnv("PERFORMANCE_LOGS", "1");
  const log = vi.spyOn(console, "info").mockImplementation(() => {}), error = new Error("secret error");
  await expect(measure("db.example", () => Promise.reject(error))).rejects.toBe(error);
  expect(log).toHaveBeenCalledTimes(1); expect(JSON.stringify(log.mock.calls)).not.toContain("secret error");
});
it("exposes API duration in Server-Timing without changing private cache headers", async () => {
  const handler = timedRoute("api.analysis", async () => Response.json({ analysis: null }, { headers: { "Cache-Control": "private, no-store" } }));
  const response = await handler();
  expect(response.headers.get("Server-Timing")).toMatch(/^app;dur=\d+\.\d$/);
  expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  expect(await response.json()).toEqual({ analysis: null });
});
