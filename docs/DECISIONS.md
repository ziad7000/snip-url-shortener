# Architecture & Engineering Decisions

This document records non-obvious technical decisions, their context, and the trade-offs considered.

---

## ADR-001: Single-Origin Serving Model (Docker vs Vercel)

**Context:** A URL shortener serves three things on one domain: the React SPA, the JSON REST API under `/api/v1/*`, and short-link redirects at `/{code}`.

**Decision:**
- **Local / Docker:** FastAPI serves the built frontend (`frontend/dist`) directly alongside `/api/v1/*` and `GET /{code}`. Route registration order guarantees precedence: (1) `/api/v1/*`, `/health`, `/docs`; (2) explicit SPA routes (`/`, `/login`, `/register`, `/dashboard`, `/links/*`); (3) catch-all `GET /{code}`.
- **Vercel Production:** Static assets from `frontend/dist` are served directly from Vercel's edge CDN, while `vercel.json` rewrites `/api/*`, `/health`, `/docs`, and `/{code}` to the FastAPI Python function. Both environments enforce the same reserved alias list (`api`, `docs`, `health`, `login`, `register`, `dashboard`, `links`, `assets`, `static`, `favicon.ico`, `favicon.svg`, `robots.txt`).

**Trade-offs:**
- Eliminates CORS complexity in production and keeps local deployment to a single container and URL.
- Explicit SPA route enumeration requires reserving those top-level path segments from custom aliases — a small constraint for a URL shortener.

---

## ADR-002: PostgreSQL Pooling & Neon Compatibility

**Context:** SQLAlchemy 2.0 async with `asyncpg` connects directly to PostgreSQL in Docker/CI, and through Neon's PgBouncer connection pooler in Vercel production.

**Decision:** Normalize `postgres://` / `postgresql://` URLs to `postgresql+asyncpg://`, strip libpq-only query parameters (`sslmode`, `channel_binding`) into `asyncpg` `connect_args`, and disable prepared statement caching (`statement_cache_size=0`) whenever a pooled endpoint or explicit flag is used.

**Trade-offs:** Disabling prepared statement caching trades a small amount of per-query parse overhead for reliable operation behind transaction-mode connection poolers (PgBouncer / Neon).

---

## ADR-003: Authentication — Argon2id & Short-Lived Stateless JWTs

**Context:** Link management and analytics endpoints require user authentication while remaining compatible with stateless horizontal scaling and Vercel Functions.

**Decision:** Hash passwords with Argon2id (`argon2-cffi`) and issue HS256 JWT access tokens with a 15-minute expiry (`JWT_EXPIRE_MINUTES`). On the frontend, keep the access token in memory with a `sessionStorage` fallback so page refreshes preserve the session while closing the tab clears it.

**Trade-offs:**
- Memory + `sessionStorage` is simpler to deploy and inspect in a single-service architecture than `httpOnly` refresh-cookie rotation + CSRF tokens.
- The trade-off is higher exposure if an XSS vulnerability exists; we mitigate this via strict Content-Security-Policy headers, React auto-escaping (never using `dangerouslySetInnerHTML`), and a 15-minute token lifetime. In a higher-stakes production system, `httpOnly; Secure; SameSite=Lax` cookies with refresh token rotation would be preferred.

