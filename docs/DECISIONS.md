# Architecture & Engineering Decisions

This document records non-obvious technical decisions, their context, and the trade-offs considered.

---

## ADR-001: Single-Origin Serving Model (Docker vs Vercel)

**Context:** A URL shortener serves three things on one domain: the React SPA, the JSON REST API under `/api/v1/*`, and short-link redirects at `/{code}`.

**Decision:**
- **Local / Docker (`Dockerfile`) & Vercel Production (`Dockerfile.vercel`):** FastAPI serves the built React SPA (`frontend/dist`) alongside `/api/v1/*`, `/health`, `/docs`, and `GET /{code}` in a single container image. On Vercel, Fluid Compute runs the container natively from `Dockerfile.vercel`. Route registration order guarantees precedence: (1) `/api/v1/*`, `/health`, `/docs`; (2) explicit SPA routes (`/`, `/login`, `/register`, `/dashboard`, `/links/*`); (3) catch-all `GET /{code}` with content-negotiated HTML 404/410 pages for browsers.
- Both environments enforce the exact same reserved alias list (`api`, `docs`, `health`, `login`, `register`, `dashboard`, `links`, `assets`, `static`, `favicon.ico`, `favicon.svg`, `robots.txt`).

**Trade-offs:**
- Eliminates CORS complexity and keeps local Docker and Vercel production behavior identical (no divergence in SPA routing or HTML 404/410 negotiation).
- Static assets are served by FastAPI with immutable hashed filenames rather than a separate static CDN tier; for a single-service portfolio deployment this keeps operations simple while still achieving 100/100 Lighthouse scores.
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

---

## ADR-004: Short Code Generation — Bijective Modular Permutation over Base62

**Context:** Auto-generated short codes must be short, URL-safe, non-sequential (to avoid leaking link creation volume or making links easily enumerable), and collision-free.

**Decision:** Reserve a primary key from PostgreSQL's `links_id_seq` sequence, transform it via `shuffled = (id * P + K) mod 62^7` (where `P` is coprime to `62^7`), and zero-pad the result to 7 Base62 characters (`3.52 trillion` capacity). Because `gcd(P, 62^7) = 1`, the map is a bijection and invertible via modular inverse. Only a rare collision with a pre-existing custom alias triggers a retry with the next sequence ID.

**Trade-offs:**
- Eliminates random collision checks on every insert and keeps code generation `O(1)`.
- Slightly leaks that the code length is fixed at 7 characters and depends on PostgreSQL's sequence (though `P` and `K` prevent trivial guessing of sequential IDs). For cryptographically unpredictable links, a 128-bit random token would be required at the expense of longer URLs.

---

## ADR-005: Relational Indexes

**Context:** Queries fall into three hot paths: redirecting by short code, listing a user's links in the dashboard, and aggregating clicks over a date range.

**Decision:**
- `links(code)` **UNIQUE index**: enforces alias uniqueness at the database layer and backs `O(log N)` point lookups on cache misses (`GET /{code}` and owner CRUD).
- `links(user_id, created_at)` **composite index**: satisfies the default dashboard query (`WHERE user_id = ? ORDER BY created_at DESC LIMIT 20`) via an index scan without sorting all of a user's rows.
- `clicks(link_id, clicked_at)` **composite index** (added in Milestone 5): satisfies time-bounded analytics queries (`WHERE link_id = ? AND clicked_at >= ? AND clicked_at < ?`) using an index range scan on a single link's click history.

Verified via `EXPLAIN` after load testing (~42k click rows):

```text
HashAggregate  (cost=1066.14..1097.38 rows=2083 width=16)
  Group Key: date_trunc('day'::text, (clicked_at AT TIME ZONE 'UTC'::text))
  ->  Bitmap Heap Scan on clicks  (cost=61.65..1055.72 rows=2083 width=8)
        Recheck Cond: ((link_id = 1) AND (clicked_at >= (now() - '30 days'::interval)))
        ->  Bitmap Index Scan on ix_clicks_link_id_clicked_at  (cost=0.00..61.12 rows=2083 width=0)
              Index Cond: ((link_id = 1) AND (clicked_at >= (now() - '30 days'::interval)))
```

**Trade-offs:** Each secondary index adds a small write cost on inserts/updates, which is negligible compared to the read amplification on dashboards and analytics queries.

---

## ADR-006: Redirect Status (302) & Redis Cache-Aside with Negative Caching

**Context:** `GET /{code}` is the highest-QPS path in the system. Redirects must be fast, protect PostgreSQL from brute-force lookups of nonexistent codes, reflect link edits/deletions immediately, and keep click analytics accurate.

**Decision:**
- Return **`302 Found`** with `Cache-Control: no-store` instead of `301 Moved Permanently`. Browsers cache `301` indefinitely, which would bypass the server on repeat clicks and undercount analytics (and make destination edits invisible to repeat visitors).
- Store active links in Redis at `link:{code}` with a 1-hour TTL capped at `expires_at - now`. Store unknown codes as a sentinel `"__none__"` for 60 seconds (negative caching) to shield PostgreSQL from repeated 404 probes.
- Invalidate `link:{code}` after database commit on `PATCH`, `DELETE`, **and `POST`** (clearing any negative-cache sentinel if an alias was probed shortly before creation).
- Degrade gracefully on Redis errors: log a warning and fall back to PostgreSQL directly so redirects keep working during a Redis outage.

**Trade-offs:** `302` adds a server round-trip on repeat clicks compared to `301`, which is deliberate so analytics remain accurate and target URLs remain editable. Cache invalidation after commit leaves a tiny millisecond window of stale reads under concurrent edit+redirect, which is acceptable for a URL shortener.

---

## ADR-007: Asynchronous Click Recording — Redis Streams, Idempotent Batching, and Vercel Adaptation

**Context:** Recording a click requires parsing the User-Agent, hashing the client IP, inserting a row into `clicks`, and incrementing `links.click_count`. Doing that synchronously inside `GET /{code}` would couple redirect latency to PostgreSQL writes.

**Decision:**
- After building the `302` response, a FastAPI `BackgroundTask` pushes a compact click event onto a Redis Stream (`clicks:stream` via `XADD`).
- A single batch writer function, `flush_clicks()`, consumes entries via a Redis consumer group (`XREADGROUP`), filters out any deleted `link_id`s, inserts clicks using `INSERT ... ON CONFLICT (event_id) DO NOTHING RETURNING link_id`, and increments `links.click_count` only for newly inserted rows before `XACK` + `XDEL`.
- **Three triggers for one writer:**
  1. **Local / Docker:** a dedicated `worker` container (`python -m app.worker`) loops on `flush_clicks()`.
  2. **Vercel Serverless:** when `SERVERLESS_FLUSH_ON_REDIRECT=true`, the post-redirect background task acquires a short Redis lock (`SET clicks:flush:lock NX EX 5`) and opportunistically flushes the batch.
  3. **Safety net:** Vercel Cron calls `POST /api/v1/internal/flush` (protected by `CRON_SECRET`), and analytics read endpoints flush before querying so owners always see up-to-date counts.
- **Privacy & Graceful Degradation:** Client IPs are never persisted; only `HMAC-SHA256(IP_HASH_SALT, ip)` is stored. If Redis is unavailable, `enqueue_click()` logs a warning and falls back to a direct PostgreSQL insert inside the background task so clicks are not dropped and redirects remain unaffected.

**Trade-offs:** Consumer-group at-least-once delivery combined with `UNIQUE(event_id)` + `ON CONFLICT DO NOTHING` gives effectively exactly-once counting even under retries or worker crashes, at the cost of a slightly wider unique index on `clicks(event_id)`.

---

## ADR-008: Rate Limiting — Atomic Sliding-Window Counter in Redis Lua

**Context:** Anonymous link creation, authenticated link creation, login attempts, and redirects each require per-IP or per-user rate limits with `429 Too Many Requests`, `Retry-After`, and `X-RateLimit-*` headers.

**Decision:** Implement a **sliding-window counter** inside a single Redis Lua script (`app/services/rate_limiter.py`). For each request, the script computes a weighted estimate from the previous window counter and the current window counter (`prev * (1 - elapsed/window) + curr`). If `estimated + 1 > limit`, it denies the request without incrementing and computes `Retry-After`; otherwise it atomically increments the current counter with a `2 * window` TTL. Identifiers hash client IPs via `HMAC-SHA256` so raw IPs are not stored even transiently in Redis.

**Trade-offs:**
- Compared to a fixed-window counter, this eliminates the 2× burst problem at window boundaries.
- Compared to a sliding-window sorted set (`ZSET`), memory usage is `O(1)` (two integers per identifier) instead of `O(limit)` timestamps.
- The small approximation error across window boundaries (assuming uniform distribution in the previous window) is a standard, well-understood trade-off used in production API gateways.
- If Redis is temporarily unreachable, the limiter fails open and logs a warning so legitimate users are not locked out.

---

## ADR-009: Hand-Written Lazy SVG Charts vs Recharts

**Context:** The link detail page needs a clicks-over-time line chart matching the warm-paper editorial design system, with custom tooltips, keyboard inspection, and minimal bundle overhead.

**Decision:** Built a bespoke responsive SVG chart (`ClicksChart.tsx`, lazy-loaded via `React.lazy`) paired with an `sr-only` HTML data table for screen readers and keyboard arrow-key navigation across buckets.

**Trade-offs:**
- Ships in **2.0 kB gzipped** (compared to ~100+ kB gzipped for Recharts + D3 transitive modules), keeping total production bundle size small and Lighthouse performance high.
- Directly consumes our CSS design tokens (`--accent`, `--border-hairline`, `--ink-muted`) so light and dark themes work automatically with zero chart-theme glue.
- Trade-off: adding complex chart types (brush zoom, stacked multi-series, log scales) later would take more code than pulling in a full charting library.






