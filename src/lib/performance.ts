/** Enable with PERFORMANCE_LOGS=1. Labels and timings only; never params, tokens or results. */
export async function measure<T>(operation: string, work: () => T): Promise<Awaited<T>> {
  const enabled = process.env.PERFORMANCE_LOGS === "1";
  const started = enabled ? performance.now() : 0;
  try { return await work(); }
  finally { if (enabled) console.info("[performance]", { operation, durationMs: Math.round((performance.now() - started) * 10) / 10 }); }
}

export function timedPage<A extends unknown[], R>(label: string, page: (...args: A) => R) {
  return (...args: A) => measure(label, () => page(...args));
}

export function timedRoute<A extends unknown[]>(label: string, handler: (...args: A) => Promise<Response>) {
  return async (...args: A) => {
    const started = performance.now();
    const response = await measure(label, () => handler(...args));
    response.headers.append("Server-Timing", `app;dur=${(performance.now() - started).toFixed(1)}`);
    return response;
  };
}

/** Read/query instrumentation for page loaders. No result caching or parameter logging. */
export function timedQueries<T extends object>(client: T, scope: string): T {
  const models = new Map<PropertyKey, object>();
  return new Proxy(client, { get(target, model) {
    const value = Reflect.get(target, model);
    if (!value || typeof value !== "object" || typeof model !== "string" || model.startsWith("$")) return typeof value === "function" ? value.bind(target) : value;
    if (!models.has(model)) models.set(model, new Proxy(value, { get(delegate, operation) {
      const method = Reflect.get(delegate, operation);
      return typeof method === "function" ? (...args: unknown[]) => measure(`${scope}.db.${model}.${String(operation)}`, () => method.apply(delegate, args)) : method;
    } }));
    return models.get(model);
  } });
}
