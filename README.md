# Snip — URL Shortener & Click Analytics

> A full-stack URL shortener and real-time click analytics platform engineered with **FastAPI**, **React 19**, **TypeScript**, **PostgreSQL**, and **Redis**. Demonstrates cache-aside redirects with negative caching, asynchronous click ingestion via Redis Streams, atomic Lua sliding-window rate limiting, bijective Base62 short-code generation, and a custom zero-library SVG analytics UI — deployed with a decoupled **Vercel Edge CDN** static frontend (`fra1`) and **Render** FastAPI Docker backend (`frankfurt`).

[![CI](https://github.com/ziad7000/snip-url-shortener/actions/workflows/ci.yml/badge.svg)](https://github.com/ziad7000/snip-url-shortener/actions/workflows/ci.yml)
[![Playwright E2E](https://github.com/ziad7000/snip-url-shortener/actions/workflows/e2e.yml/badge.svg)](https://github.com/ziad7000/snip-url-shortener/actions/workflows/e2e.yml)
[![Live App](https://img.shields.io/badge/Live-snip--byziad.vercel.app-C83A1F)](https://snip-byziad.vercel.app)
![Python](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-0.115-009688?logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)
![Redis](https://img.shields.io/badge/Redis-7-DC382D?logo=redis&logoColor=white)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

---

## Live Deployment & Demo Account

- **Live App (Vercel Edge CDN):** [https://snip-byziad.vercel.app](https://snip-byziad.vercel.app)
- **Backend API (Render Frankfurt):** [https://snip-api-plz3.onrender.com/api/v1/ping](https://snip-api-plz3.onrender.com/api/v1/ping)
- **Interactive OpenAPI / Swagger UI:** [https://snip-byziad.vercel.app/docs](https://snip-byziad.vercel.app/docs)
- **Live Health Check:** [https://snip-byziad.vercel.app/health](https://snip-byziad.vercel.app/health)

> **Note:** The static Vite React frontend is served directly from Vercel's Edge CDN (`fra1`) with route-level code splitting so `/` renders instantly, while `/api/*`, `/health`, `/docs`, and short-code redirects (`/:code`) proxy cleanly to the FastAPI Docker Web Service on Render (`frankfurt`), backed by Neon Postgres and Upstash Redis. Whenever the free-tier Render backend wakes from sleep, a branded cold-start splash cycles friendly status messages until `/api/v1/ping` returns `200 OK`.

To explore a populated dashboard and 45-day click analytics without registering, use the one-click **Sign in as demo user** button on `/login` or enter:

- **Email:** `demo@snip.dev`
- **Password:** `DemoPassword123!`

The demo workspace is clearly marked as seeded sample telemetry and resets daily at 04:00 UTC via a scheduled maintenance cron job. You can also shorten links anonymously from `/` or create your own private account.

---

## Screenshots

<table>
  <tr>
    <th width="50%">Landing Page (Dark — Default)</th>
    <th width="50%">Landing Page (Light)</th>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/landing-dark.png" alt="Landing page in dark mode showing shortened URL specimen and QR code" width="100%" />
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/landing-light.png" alt="Landing page in light mode" width="100%" />
    </td>
  </tr>
  <tr>
    <th width="50%">Authenticated Dashboard</th>
    <th width="50%">Per-Link Click Analytics</th>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/dashboard.png" alt="Dashboard with hairline summary strip, search, filters, and link table" width="100%" />
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/analytics.png" alt="Analytics view with custom SVG time-series curve and 5 breakdown lists" width="100%" />
    </td>
  </tr>
</table>

<details>
<summary>Mobile responsive view (375px)</summary>

![Mobile dashboard layout at 375px width](docs/screenshots/mobile.png)

</details>

---

## Features & Engineering Highlights

- **Fast Redirects with Cache-Aside & Negative Caching:** `GET /{code}` returns `302 Found` (`Cache-Control: no-store`) backed by Redis (`link:{code}` with expiry-capped TTL and 60s `__none__` negative cache). Cache invalidates immediately on `POST`, `PATCH`, and `DELETE`, and degrades gracefully to PostgreSQL if Redis is unreachable.
- **Asynchronous Click Ingestion:** Redirects enqueue click telemetry onto a Redis Stream (`XADD`) via FastAPI `BackgroundTasks` off the hot path. A batch writer drains entries via a consumer group (`XREADGROUP`) using `INSERT ... ON CONFLICT (event_id) DO NOTHING RETURNING link_id` for idempotent, effectively-once counting.
- **Bijective Base62 Short Codes:** Auto-generated 7-character codes are computed via modular permutation `(id * P + K) mod 62^7` from PostgreSQL's sequence (`3.52 trillion` capacity) — non-sequential, `O(1)`, and collision-free. Custom aliases support live debounced availability checks and reserved-path enforcement.
- **Atomic Sliding-Window Rate Limiting:** A single Redis Lua script enforces per-IP and per-user limits (`5/min` anonymous create, `30/min` authenticated create, `10/min` login, `600/min` redirect) in `O(1)` memory, returning `429 Too Many Requests`, `Retry-After`, and `X-RateLimit-*` headers on every response.
- **SQL-Native Click Analytics & CSV Export:** Time-series aggregation uses PostgreSQL `generate_series` + `date_trunc` (zero-filled UTC day/hour buckets) backed by a composite `clicks(link_id, clicked_at)` index, paired with referrer, browser, OS, device, and country breakdowns and formula-safe CSV export.
- **Crafted Frontend & Zero-Library Charting:** Strict TypeScript + React 19 with design tokens (light & dark themes), self-hosted IBM Plex Sans & Mono subsets, content-negotiated HTML 404/410 pages, optimistic link toggle & undoable delete, QR code PNG export, and a **2.02 kB gzipped** accessible hand-written SVG chart.

---

## Tech Stack

| Layer | Technology |
| --- | --- |
| **Backend API** | Python 3.12, FastAPI, Pydantic v2, Uvicorn |
| **Database** | PostgreSQL 17 (Neon in prod), SQLAlchemy 2.0 (async / `asyncpg`), Alembic |
| **Cache, Queue & Rate Limit** | Redis 7 (Upstash in prod) — cache-aside, Streams consumer group, Lua scripts |
| **Frontend** | React 19, TypeScript (strict), Vite 6, React Router 7, TanStack Query v5, CSS Modules |
| **Testing & Quality** | pytest + Testcontainers (real Postgres & Redis), Vitest + Testing Library, Playwright E2E, ruff, mypy, ESLint |
| **Packaging & Ops** | Vercel Edge CDN (static Vite SPA + rewrites, `fra1`), Render (`render.yaml` Docker Web Service, `frankfurt`), Docker Compose, GitHub Actions CI/E2E, k6 load testing |

---

## Architecture

### System Architecture

```mermaid
flowchart TB
    Browser["Browser / API Client"]

    subgraph Edge["Vercel Edge CDN (fra1 — snip-byziad.vercel.app)"]
        direction TB
        SPA["Static React SPA + Immutable Assets\n(frontend/dist, /, /login, /register, /dashboard, /links/:code)"]
        Rewrites["Edge Rewrites\n(/api/*, /health, /docs, /:code -> Render)"]
    end

    subgraph App["Render FastAPI Docker Web Service (frankfurt)"]
        direction TB
        Middleware["Middleware\n(Request ID, CORS, Security Headers / CSP, Rate-Limit Headers)"]
        API["REST API (/api/v1/*)\n(Ping, Auth, Links CRUD, Analytics, CSV Export)"]
        Redirect["Redirect Handler (GET /{code})\n(302 Found + HTML/JSON 404 & 410)"]
    end

    subgraph Redis["Redis 7 (Upstash — Cache + Queue + Rate Limit)"]
        Cache["Link Cache\n(link:{code} TTL + 60s __none__ sentinel)"]
        Limiter["Sliding-Window Rate Limiter\n(Atomic Lua Script)"]
        Stream["Click Event Stream\n(XADD -> clicks:stream)"]
    end

    Worker["Click Flusher\n(Background flush on redirect / Docker worker / Vercel daily cron)"]
    DB[("PostgreSQL 17 (Neon)\nusers, links, clicks\n(composite indexes + Alembic)")]

    Browser -->|Static SPA| SPA
    Browser -->|API & Short Links| Rewrites
    Rewrites -->|HTTPS Proxy| Middleware
    Middleware --> API
    Middleware --> Redirect

    API --> Limiter
    API --> DB
    API -->|Invalidate on write| Cache

    Redirect --> Limiter
    Redirect -->|Read-through| Cache
    Redirect -->|Cache miss| DB
    Redirect -.->|BackgroundTask XADD| Stream

    Stream -->|XREADGROUP batch| Worker
    Worker -->|ON CONFLICT DO NOTHING| DB
```

### Redirect Hot Path (Cache Hit vs. Cache Miss)

```mermaid
sequenceDiagram
    actor Visitor
    participant API as FastAPI (GET /{code})
    participant Redis as Redis (Cache + Stream)
    participant PG as PostgreSQL
    participant Worker as Click Flusher

    Visitor->>API: GET /fastapi-docs
    API->>Redis: EVAL sliding-window rate limit
    API->>Redis: GET link:fastapi-docs

    alt Cache HIT (positive)
        Redis-->>API: target_url, link_id, expires_at
        API-->>Visitor: 302 Found (X-Cache: HIT, Cache-Control: no-store)
    else Cache HIT (negative sentinel "__none__")
        Redis-->>API: "__none__"
        API-->>Visitor: 404 Not Found (HTML for browser / JSON for API)
    else Cache MISS
        Redis-->>API: nil
        API->>PG: SELECT * FROM links WHERE code = $1
        alt Active link found
            PG-->>API: link row
            API->>Redis: SETEX link:fastapi-docs (TTL <= expires_at)
            API-->>Visitor: 302 Found (X-Cache: MISS)
        else Not found
            PG-->>API: empty
            API->>Redis: SETEX link:fastapi-docs 60 "__none__"
            API-->>Visitor: 404 Not Found
        end
    end

    Note over API,Worker: Off the hot path (FastAPI BackgroundTasks)
    API--)Redis: XADD clicks:stream {event_id, link_id, ua, ip_hash, referrer, country}
    Worker->>Redis: XREADGROUP batch
    Worker->>PG: INSERT INTO clicks ... ON CONFLICT (event_id) DO NOTHING RETURNING link_id
    Worker->>PG: UPDATE links SET click_count = click_count + delta
    Worker->>Redis: XACK + XDEL
```

---

## Quick Start (< 5 Minutes)

### Prerequisites
- [Docker](https://www.docker.com/) & Docker Compose

### Run the Full Production Stack Locally

```bash
git clone https://github.com/ziad7000/snip-url-shortener.git
cd snip-url-shortener
cp .env.example .env
docker compose up --build
```

That starts PostgreSQL, Redis, the single-container web app (running Alembic migrations on startup), and the click-flusher worker:

- **Web App:** `http://localhost:8000`
- **Interactive API Docs (Swagger UI):** `http://localhost:8000/docs`
- **Health Check:** `http://localhost:8000/health`

To seed the demo account (`demo@snip.dev` / `DemoPassword123!`) locally:

```bash
docker compose exec api python -m app.scripts.seed_demo
```

### Development Mode (Hot Reload)

Run Postgres and Redis via Docker Compose (mapped to ports `5433` and `6380` to avoid colliding with local database installs), then start the backend and Vite dev server:

```bash
# 1. Start Postgres (5433) and Redis (6380)
docker compose -f docker-compose.dev.yml up -d

# 2. Backend (terminal 1)
cd backend
uv sync
DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5433/snip \
REDIS_URL=redis://localhost:6380/0 \
  uv run alembic upgrade head
DATABASE_URL=postgresql+asyncpg://postgres:postgres@localhost:5433/snip \
REDIS_URL=redis://localhost:6380/0 \
  uv run uvicorn app.main:app --reload --port 8000

# 3. Frontend (terminal 2 — proxies /api and /health to :8000)
cd frontend
npm ci
npm run dev
```

---

## Measurements & Quality

### Redirect Load Test (`k6`, Cache ON vs. Cache OFF)

Measured locally against the production multi-stage Docker container (single Uvicorn worker, `RATE_LIMIT_ENABLED=false`) on an **Apple M1 (8-core CPU, 8 GB RAM, macOS, OrbStack Docker)** using [`loadtest/redirect.js`](loadtest/redirect.js) (`30 VUs` for `20s` per run against a seeded link). *Local single-machine benchmark; production numbers vary with network latency and hardware.*

| Metric | Redis Cache **OFF** (PostgreSQL) | Redis Cache **ON** (`X-Cache: HIT`) | Delta |
| --- | ---: | ---: | ---: |
| **Throughput** | `758.1 req/s` (15,403 reqs) | **`1,336.9 req/s`** (27,020 reqs) | **+76.4%** |
| **p50 Latency** | `29.23 ms` | **`18.45 ms`** | **-36.9%** |
| **p95 Latency** | `118.87 ms` | **`43.44 ms`** | **-63.5% (2.74x faster)** |
| **p99 Latency** | `195.54 ms` | **`70.77 ms`** | **-63.8%** |
| **Error Rate** | `0.00%` | **`0.00%`** | — |

See [`loadtest/README.md`](loadtest/README.md) for reproduction commands.

### Lighthouse Audit (Production Docker Build, `/`)

| Category | Score |
| --- | ---: |
| **Performance** | **100** |
| **Accessibility** | **100** |
| **Best Practices** | **100** |
| **SEO** | **100** |

### Build & Test Metrics

- **Landing Route Bundle:** `125.4 kB` JS gzipped (`394.7 kB` raw) + `5.9 kB` CSS gzipped (non-landing routes, QR library, and analytics charts lazy-loaded)
- **Lazy Analytics Chart (`ClicksChart`):** `2.02 kB` gzipped (`4.59 kB` raw, zero charting libraries)
- **Multi-Stage Non-Root Docker Image:** `489 MB`
- **Test Suite:** **86** backend unit + Testcontainers integration tests, **22** Vitest + React Testing Library tests, and **2** Playwright E2E specs running against the full Docker Compose stack on every PR.

---

## API Overview

All JSON endpoints live under `/api/v1` and return consistent `{ "error": { "code", "message" } }` payloads on failure. Full interactive schemas are served at [`/docs`](https://snip-byziad.vercel.app/docs).

| Method & Path | Auth | Description |
| --- | --- | --- |
| `POST /api/v1/auth/register` | Public | Create user account (Argon2id password hash) |
| `POST /api/v1/auth/login` | Public | Issue 15-minute HS256 JWT (`10/min` rate limit) |
| `GET /api/v1/auth/me` | Bearer | Return current authenticated user |
| `POST /api/v1/links` | Optional | Shorten URL (auto Base62 or custom alias, optional expiry) |
| `GET /api/v1/links` | Bearer | List user's links with search, status filter, sort, pagination |
| `GET /api/v1/links/check-alias` | Bearer | Check live custom alias availability |
| `GET /api/v1/links/{code}` | Bearer | Inspect single owned link |
| `PATCH /api/v1/links/{code}` | Bearer | Edit destination, title, expiry, or active status (invalidates cache) |
| `DELETE /api/v1/links/{code}` | Bearer | Delete link and cascade clicks (invalidates cache) |
| `GET /api/v1/links/{code}/analytics` | Bearer | Time-series (`day`/`hour`) + referrer, browser, OS, device, country breakdowns |
| `GET /api/v1/links/{code}/analytics.csv` | Bearer | Download formula-safe CSV of clicks in the selected date window |
| `GET /api/v1/analytics/summary` | Bearer | Account totals, 7-day vs. prior 7-day delta, top 5 links |
| `GET /{code}` | Public | `302 Found` redirect + async click capture (`404`/`410` negotiated) |
| `GET /api/v1/ping` | Public | Fast zero-DB liveness ping used by Render health checks and cold-start splash |
| `GET /health` | Public | Live PostgreSQL + Redis connectivity check |

---

## Design Decisions & Trade-Offs

Non-obvious architectural trade-offs — including single-origin container serving, Neon PgBouncer pooling (`statement_cache_size=0`), JWT token storage trade-offs, bijective Base62 permutations, PostgreSQL index selection with `EXPLAIN` output, `302` vs. `301` redirects, Redis Streams idempotency, Lua sliding-window rate limiting, and zero-library SVG charting — are documented in **[`docs/DECISIONS.md`](docs/DECISIONS.md)**.

The visual system, typography, spacing scale, color tokens (light & dark), and motion craft rules are documented in **[`docs/DESIGN.md`](docs/DESIGN.md)**.

---

## Privacy & Security

- **No Raw IP Addresses Stored:** Every visitor IP is hashed with `HMAC-SHA256(IP_HASH_SALT, ip)` before touching Redis or PostgreSQL; raw IPs are never written to disk or logs.
- **Password & Token Hygiene:** Passwords are hashed with **Argon2id**; access tokens expire after 15 minutes; all secrets are injected strictly from environment variables (see [`.env.example`](.env.example)).
- **SSRF & Input Validation:** Destination URLs reject non-HTTP(S) schemes, credentials in URLs, loopback/link-local/RFC1918/ULA IPs, and own-domain redirect loops.
- **Defense in Depth:** Strict `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, React auto-escaping, non-root container execution, and CSV spreadsheet formula-injection neutralization.

---

## Running Tests & Linters

```bash
# Backend lint, format, strict mypy, and pytest (uses Testcontainers Postgres + Redis)
cd backend
uv run ruff check app tests
uv run ruff format --check app tests
uv run mypy app
uv run pytest --cov=app

# Frontend lint, strict TypeScript check, Vitest unit/component tests, and production build
cd frontend
npm run lint
npx tsc --noEmit
npm test -- --run
npm run build

# Playwright end-to-end test (requires `docker compose up --build -d` running on :8000)
cd frontend
npx playwright test

# k6 redirect load test
k6 run -e BASE_URL=http://localhost:8000 -e CODE=<short-code> loadtest/redirect.js
```

---

## License

MIT — see [`LICENSE`](LICENSE).
