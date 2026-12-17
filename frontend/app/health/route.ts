import { serverApi } from "@/app/lib/api/serverApi";

/** Asked every minute by the uptime monitor: the answer must be today's. */
export const dynamic = "force-dynamic";

const API_TIMEOUT_MS = 5000;

/**
 * Whether the site works: 200 if the API says it does (it checks the database),
 * else 503. Through this one address, the monitor also tests the domain name,
 * the certificate, nginx and this server.
 */
export async function GET(): Promise<Response> {
  const ok = await apiIsUp();
  return Response.json(
    { status: ok ? "ok" : "unavailable" },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}

async function apiIsUp(): Promise<boolean> {
  try {
    const res = await fetch(`${serverApi()}/health`, {
      cache: "no-store",
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    return res.ok;
  } catch {
    return false;
  }
}
