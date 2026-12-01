import { cache } from "react";
import { auth } from "@/auth";
import { measure } from "@/lib/performance";

// React resets this memo for every Server Component request; no cross-user cache.
export const requestSession = cache(async () => {
  const started = performance.now();
  let authenticated = false;
  try { const session = await measure("auth.session", () => auth()); authenticated = !!session?.user?.id; return session; }
  finally { console.info(`[navigation-auth] ${JSON.stringify({ calls: 1, authenticated, durationMs: Math.round(performance.now() - started) })}`); }
});
