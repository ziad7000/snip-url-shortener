import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiFetch, registerUnauthorizedHandler, resolveApiUrl } from "./api";
import { setAccessToken } from "./tokenStorage";

describe("apiFetch", () => {
  beforeEach(() => {
    setAccessToken(null);
    registerUnauthorizedHandler(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("attaches Bearer token and parses JSON responses", async () => {
    setAccessToken("tok-123");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const data = await apiFetch<{ ok: boolean }>("/api/v1/ping");
    expect(data).toEqual({ ok: true });
    const [, init] = fetchSpy.mock.calls[0] ?? [];
    const headers = init?.headers as Headers;
    expect(headers.get("Authorization")).toBe("Bearer tok-123");
  });

  it("normalizes backend error envelopes and handles 429 Retry-After", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: "RATE_LIMITED", message: "Rate limit exceeded. Try again in 12 seconds." },
        }),
        {
          status: 429,
          headers: {
            "Content-Type": "application/json",
            "Retry-After": "12",
          },
        },
      ),
    );

    await expect(apiFetch("/api/v1/links", { method: "POST" })).rejects.toMatchObject({
      name: "ApiError",
      status: 429,
      code: "RATE_LIMITED",
      retryAfter: 12,
    });
  });

  it("clears token and triggers unauthorized handler on 401", async () => {
    setAccessToken("expired-tok");
    const onUnauth = vi.fn();
    registerUnauthorizedHandler(onUnauth);

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({ error: { code: "INVALID_TOKEN", message: "Session expired." } }),
        {
          status: 401,
          headers: { "Content-Type": "application/json" },
        },
      ),
    );

    await expect(apiFetch("/api/v1/links")).rejects.toBeInstanceOf(ApiError);
    expect(onUnauth).toHaveBeenCalledTimes(1);
  });
});

describe("resolveApiUrl", () => {
  it("falls back to same-origin path when base URL is empty", () => {
    expect(resolveApiUrl("/api/v1/ping", "")).toBe("/api/v1/ping");
  });

  it("prepends configured backend origin without double slashes", () => {
    expect(resolveApiUrl("/api/v1/ping", "https://snip-api.onrender.com/")).toBe(
      "https://snip-api.onrender.com/api/v1/ping",
    );
  });

  it("avoids duplicating /api/v1 when base URL already includes it", () => {
    expect(resolveApiUrl("/api/v1/links", "https://snip-api.onrender.com/api/v1/")).toBe(
      "https://snip-api.onrender.com/api/v1/links",
    );
  });
});
