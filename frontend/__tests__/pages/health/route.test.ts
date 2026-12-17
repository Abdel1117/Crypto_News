// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/health/route";

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubEnv("API_INTERNAL_URL", "http://backend:4000");
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

async function answer() {
  const res = await GET();
  return {
    status: res.status,
    body: await res.json(),
    cache: res.headers.get("Cache-Control"),
  };
}

const UNAVAILABLE = {
  status: 503,
  body: { status: "unavailable" },
  cache: "no-store",
};

describe("GET /health", () => {
  it("is ok when the API is ok", async () => {
    fetchMock.mockResolvedValue(new Response('{"status":"ok"}'));
    expect(await answer()).toEqual({
      status: 200,
      body: { status: "ok" },
      cache: "no-store",
    });
  });

  it("asks the API itself, never a cache", async () => {
    fetchMock.mockResolvedValue(new Response("{}"));
    await GET();
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      "http://backend:4000/health",
      { cache: "no-store", signal: expect.any(AbortSignal) },
    );
  });

  it("gives the API five seconds", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    fetchMock.mockResolvedValue(new Response("{}"));
    await GET();
    expect(timeout).toHaveBeenCalledExactlyOnceWith(5000);
    expect(fetchMock.mock.calls[0][1].signal).toBe(timeout.mock.results[0].value);
    timeout.mockRestore();
  });

  it("is unavailable when the API says so", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 503 }));
    expect(await answer()).toEqual(UNAVAILABLE);
  });

  it("is unavailable when the API can't be reached or is too slow", async () => {
    fetchMock.mockRejectedValue(new DOMException("timed out", "TimeoutError"));
    expect(await answer()).toEqual(UNAVAILABLE);
  });

  it("is unavailable, not broken, without any API URL", async () => {
    vi.unstubAllGlobals(); // the real fetch refuses "/health" by throwing
    vi.stubEnv("API_INTERNAL_URL", "");
    vi.stubEnv("NEXT_PUBLIC_API_BACK_END", "");
    expect(await answer()).toEqual(UNAVAILABLE);
  });
});
