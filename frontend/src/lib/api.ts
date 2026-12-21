import { getAccessToken, setAccessToken } from "./tokenStorage";
import type {
  AliasCheckResponse,
  AnalyticsInterval,
  AnalyticsSummaryResponse,
  ApiErrorEnvelope,
  AuthResponse,
  LinkAnalyticsResponse,
  LinkCreatePayload,
  LinkItem,
  LinkListResponse,
  LinkSortOption,
  LinkStatusFilter,
  LinkUpdatePayload,
  User,
} from "./types";

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly retryAfter: number | null;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    retryAfter?: number | null;
  }) {
    super(params.message);
    this.name = "ApiError";
    this.status = params.status;
    this.code = params.code;
    this.retryAfter = params.retryAfter ?? null;
  }
}

type UnauthorizedHandler = () => void;
let onUnauthorized: UnauthorizedHandler | null = null;

export function registerUnauthorizedHandler(handler: UnauthorizedHandler | null): void {
  onUnauthorized = handler;
}

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  skipAuthRedirect?: boolean;
}

function parseRetryAfter(headerValue: string | null): number | null {
  if (!headerValue) return null;
  const parsed = Number.parseInt(headerValue, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function isErrorEnvelope(value: unknown): value is ApiErrorEnvelope {
  if (typeof value !== "object" || value === null || !("error" in value)) return false;
  const inner = (value as { error: unknown }).error;
  return (
    typeof inner === "object" &&
    inner !== null &&
    "code" in inner &&
    "message" in inner &&
    typeof (inner as { code: unknown }).code === "string" &&
    typeof (inner as { message: unknown }).message === "string"
  );
}

const RAW_API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? "").trim().replace(/\/+$/, "");

/**
 * Resolve an API path against optional VITE_API_BASE_URL, falling back to same-origin `/api/v1`.
 * Accepts either an origin (e.g. "https://snip-api.onrender.com") or an `/api/v1` base URL.
 */
export function resolveApiUrl(path: string, baseUrl: string = RAW_API_BASE_URL): string {
  const normalizedBase = baseUrl.trim().replace(/\/+$/, "");
  if (!normalizedBase) return path;
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  if (normalizedBase.endsWith("/api/v1") && normalizedPath.startsWith("/api/v1")) {
    return `${normalizedBase}${normalizedPath.slice("/api/v1".length)}`;
  }
  return `${normalizedBase}${normalizedPath}`;
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, headers: extraHeaders, skipAuthRedirect = false, ...rest } = options;
  const headers = new Headers(extraHeaders);
  headers.set("Accept", "application/json");
  if (body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  const token = getAccessToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  let response: Response;
  try {
    response = await fetch(resolveApiUrl(path), {
      ...rest,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError({
      status: 0,
      code: "NETWORK_ERROR",
      message: "Could not reach the server. Check your connection and try again.",
    });
  }

  if (response.status === 204) {
    return undefined as T;
  }

  let parsedBody: unknown = null;
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      parsedBody = await response.json();
    } catch {
      parsedBody = null;
    }
  }

  if (!response.ok) {
    const retryAfter = parseRetryAfter(response.headers.get("retry-after"));
    const code = isErrorEnvelope(parsedBody) ? parsedBody.error.code : `HTTP_${response.status}`;
    const message = isErrorEnvelope(parsedBody)
      ? parsedBody.error.message
      : response.status === 429
        ? `Too many requests. Wait ${retryAfter ?? 60} seconds and try again.`
        : "Something went wrong while talking to the server.";

    if (response.status === 401 && !skipAuthRedirect && token) {
      setAccessToken(null);
      onUnauthorized?.();
    }

    throw new ApiError({
      status: response.status,
      code,
      message,
      retryAfter,
    });
  }

  return parsedBody as T;
}

export const api = {
  auth: {
    register: (email: string, password: string) =>
      apiFetch<AuthResponse>("/api/v1/auth/register", {
        method: "POST",
        body: { email, password },
        skipAuthRedirect: true,
      }),
    login: (email: string, password: string) =>
      apiFetch<AuthResponse>("/api/v1/auth/login", {
        method: "POST",
        body: { email, password },
        skipAuthRedirect: true,
      }),
    me: () => apiFetch<User>("/api/v1/auth/me", { skipAuthRedirect: true }),
  },
  links: {
    create: (payload: LinkCreatePayload) =>
      apiFetch<LinkItem>("/api/v1/links", {
        method: "POST",
        body: payload,
      }),
    list: (params: {
      page?: number;
      page_size?: number;
      search?: string;
      status?: LinkStatusFilter;
      sort?: LinkSortOption;
    }) => {
      const qs = new URLSearchParams();
      if (params.page) qs.set("page", String(params.page));
      if (params.page_size) qs.set("page_size", String(params.page_size));
      if (params.search?.trim()) qs.set("search", params.search.trim());
      if (params.status && params.status !== "all") qs.set("status", params.status);
      if (params.sort) qs.set("sort", params.sort);
      const suffix = qs.toString() ? `?${qs.toString()}` : "";
      return apiFetch<LinkListResponse>(`/api/v1/links${suffix}`);
    },
    get: (code: string) => apiFetch<LinkItem>(`/api/v1/links/${encodeURIComponent(code)}`),
    update: (code: string, payload: LinkUpdatePayload) =>
      apiFetch<LinkItem>(`/api/v1/links/${encodeURIComponent(code)}`, {
        method: "PATCH",
        body: payload,
      }),
    delete: (code: string) =>
      apiFetch<void>(`/api/v1/links/${encodeURIComponent(code)}`, {
        method: "DELETE",
      }),
    checkAlias: (alias: string) =>
      apiFetch<AliasCheckResponse>(
        `/api/v1/links/check-alias?alias=${encodeURIComponent(alias)}`,
      ),
  },
  analytics: {
    summary: () => apiFetch<AnalyticsSummaryResponse>("/api/v1/analytics/summary"),
    forLink: (
      code: string,
      params: { from?: string; to?: string; interval?: AnalyticsInterval },
    ) => {
      const qs = new URLSearchParams();
      if (params.from) qs.set("from", params.from);
      if (params.to) qs.set("to", params.to);
      if (params.interval) qs.set("interval", params.interval);
      const suffix = qs.toString() ? `?${qs.toString()}` : "";
      return apiFetch<LinkAnalyticsResponse>(
        `/api/v1/links/${encodeURIComponent(code)}/analytics${suffix}`,
      );
    },
    exportCsv: async (code: string, params: { from?: string; to?: string } = {}): Promise<Blob> => {
      const qs = new URLSearchParams();
      if (params.from) qs.set("from", params.from);
      if (params.to) qs.set("to", params.to);
      const suffix = qs.toString() ? `?${qs.toString()}` : "";
      const headers = new Headers({ Accept: "text/csv" });
      const token = getAccessToken();
      if (token) headers.set("Authorization", `Bearer ${token}`);
      const res = await fetch(
        resolveApiUrl(`/api/v1/links/${encodeURIComponent(code)}/analytics.csv${suffix}`),
        { headers },
      );
      if (!res.ok) {
        throw new ApiError({
          status: res.status,
          code: `HTTP_${res.status}`,
          message: "Could not export analytics CSV.",
        });
      }
      return res.blob();
    },
  },
};
