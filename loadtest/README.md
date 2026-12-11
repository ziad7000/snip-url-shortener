# Redirect Load Test (`k6`)

Benchmarks `GET /{code}` (`302 Found`, `redirects: 0`) against the production Docker Compose stack with Redis caching enabled vs disabled.

## Run Locally

```bash
# 1. Start stack with Redis cache enabled (rate limiter off to measure raw redirect throughput)
CACHE_ENABLED=true RATE_LIMIT_ENABLED=false docker compose up -d --build
k6 run --summary-trend-stats="min,avg,med,p(90),p(95),p(99),max" loadtest/redirect.js

# 2. Restart API with Redis cache disabled (direct PostgreSQL lookup)
CACHE_ENABLED=false RATE_LIMIT_ENABLED=false docker compose up -d --no-deps --force-recreate api
k6 run --summary-trend-stats="min,avg,med,p(90),p(95),p(99),max" loadtest/redirect.js
```

## Recorded Local Results

- **Machine:** Apple M1 (8-core CPU, 8 GB RAM), OrbStack Docker runtime, single Uvicorn worker
- **Workload:** 30 virtual users for 20 seconds across 20 warmed short links (`redirects: 0`)
- **Note:** Local single-machine Docker benchmark; absolute numbers vary by hardware and network latency, while the relative speedup isolates Redis cache-aside impact.

| Mode | Throughput (RPS) | Total Requests | p50 Latency | p95 Latency | p99 Latency | Error Rate |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| **Redis cache enabled** | **1,336.9 req/s** | 27,020 | **18.45 ms** | **43.44 ms** | **70.77 ms** | 0.00% |
| **Cache disabled (Postgres)** | 758.1 req/s | 15,403 | 29.23 ms | 118.87 ms | 195.54 ms | 0.00% |
| **Delta** | **+76.4%** | — | **-36.9%** | **-63.5% (2.74x faster)** | **-63.8%** | — |
