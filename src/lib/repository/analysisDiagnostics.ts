const errorTypes = new Set(["Error", "TypeError", "RangeError", "SyntaxError", "TimeoutError", "AbortError", "PrismaClientKnownRequestError", "PrismaClientUnknownRequestError", "PrismaClientValidationError"]);
function report(stage: string, started: number, error?: unknown) {
  const failed = arguments.length === 3;
  const record = error && typeof error === "object" ? error as { name?: unknown; code?: unknown; status?: unknown } : {};
  const errorType = typeof record.name === "string" && errorTypes.has(record.name) ? record.name : "Error";
  const errorCode = typeof record.code === "string" && /^(?:P\d{4}|E(?:CONNRESET|CONNREFUSED|NOTFOUND|TIMEDOUT))$/.test(record.code) ? record.code : undefined;
  const status = typeof record.status === "number" && record.status >= 100 && record.status <= 599 ? record.status : undefined;
  // Static stage labels and numeric diagnostics only; never input, source, URLs or raw errors.
  console.info("[repository-analysis.stage]", { stage, durationMs: Math.round(performance.now() - started), outcome: failed ? "failed" : "completed",
    ...(failed ? { errorType, errorCode, status } : {}),
  });
}
export function analysisStageSync<T>(stage: string, work: () => T): T {
  const started = performance.now();
  try { const value = work(); report(stage, started); return value; }
  catch (error) { report(stage, started, error); throw error; }
}
export async function analysisStage<T>(stage: string, work: () => Promise<T>): Promise<T> {
  const started = performance.now();
  try { const value = await work(); report(stage, started); return value; }
  catch (error) { report(stage, started, error); throw error; }
}
