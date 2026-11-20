# External Monitoring System

Self-hosted monitoring and observability for 25–100 applications, both public and
private. Applications push heartbeats, metrics, and events to a central hub; the
hub also probes them from the outside, runs scheduled or on-demand k6 load
tests, and alerts through webhooks.

The stack is a NestJS API, a React dashboard, a TypeScript SDK, PostgreSQL +
TimescaleDB, Redis, Grafana, Prometheus, Loki, nginx-proxy-manager, and
WireGuard, all run with Docker Compose.

## Contents

- [Quick start (development)](#quick-start-development)
- [Production deployment](#production-deployment)
- [Repository layout](#repository-layout)
- [What works today](#what-works-today)
- [API at a glance](#api-at-a-glance)
- [TypeScript SDK](#typescript-sdk)
- [Development checks](#development-checks)
- [Operations](#operations)
- [Known issues and limitations](#known-issues-and-limitations)
- [Documentation index](#documentation-index)

## Quick start (development)

Prerequisites: Docker with Compose v2, and Node.js 20+ for running the dashboard
and API outside containers.

```bash
cd implementation

# 1. Create the environment file and change the secrets before exposing anything.
cp .env.example .env

# 2. Start infrastructure and the API with development port mappings.
cd docker
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d

# 3. Verify the API and its database connection.
curl -s http://localhost:3000/api/v1/healthz
curl -s http://localhost:3000/api/v1/readyz
```

The dashboard container is disabled in the development override. Run the Vite
dev server instead:

```bash
cd implementation/dashboard
npm ci
npm run dev          # http://localhost:5173
```

The Vite server proxies `/api` and `/socket.io` to `http://localhost:3000`
(override with `VITE_API_PROXY_TARGET`).

### Development services

| Service | URL / address | Notes |
|---------|---------------|-------|
| API | <http://localhost:3000> | Swagger UI at `/api/docs` |
| Dashboard | <http://localhost:5173> | Vite dev server |
| Grafana | <http://localhost:3001> | Default first login `admin` / `admin` |
| Prometheus | <http://localhost:9090> | |
| Loki | <http://localhost:3100> | |
| Redis | `localhost:6379` | |
| PostgreSQL | `localhost:5432` | `monitor` / value of `POSTGRES_PASSWORD` |
| TimescaleDB | `localhost:5433` | `monitor` / value of `POSTGRES_PASSWORD` |

### First API call

Register your first user, log in, and register an application:

```bash
API=http://localhost:3000/api/v1

curl -s -X POST $API/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"password123","name":"Admin","role":"admin"}'

TOKEN=$(curl -s -X POST $API/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"password123"}' \
  | sed -n 's/.*"accessToken":"\([^"]*\)".*/\1/p')

curl -s -X POST $API/applications \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{"name":"My App","baseUrl":"https://httpbin.org","healthPath":"/get","networkType":"public","environment":"production","tags":["web","api"]}'
```

The response includes `apiKey.plaintextKey`. Store it immediately; it is shown
only once. Use it to push a heartbeat:

```bash
KEY=mk_xxxxx_yyyyy
curl -s -X POST $API/ingest/heartbeat \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $KEY" \
  -d '{"status":"up","version":"1.0.0","uptime_s":3600}'
```

See [docs/02-API-REFERENCE.md](docs/02-API-REFERENCE.md) for every endpoint,
request field, response shape, and role requirement.

## Production deployment

```bash
cd implementation
cp .env.example .env
# Edit .env: set NODE_ENV, matching DB_PASSWORD and POSTGRES_PASSWORD,
# JWT_SECRET, CORS_ORIGIN, DOMAIN, and GRAFANA_DOMAIN.

cd docker
docker compose up -d --build
```

Only nginx-proxy-manager (`80`, `443`, `81`) and WireGuard (`51820/udp`) expose
host ports. Open `http://<SERVER_IP>:81` to create proxy hosts:

- `app.<domain>` → `dashboard:80`
- `grafana.<domain>` → `grafana:3000`

The dashboard's nginx proxies `/api/` and `/socket.io/` to `api:3000`, so the
application needs a single proxy host. Request Let's Encrypt certificates from
nginx-proxy-manager for each host.

> **First production start:** the API disables TypeORM schema synchronization
> when `NODE_ENV=production` and the repository does not yet include migrations.
> Until the migrations follow-up lands, create the schema by starting once with
> `NODE_ENV=development`, then set `NODE_ENV=production` for subsequent runs.
> See [Known issues](#known-issues-and-limitations).

## Repository layout

```
agents/                 Build-agent role prompts (planning artefacts)
docs/                   Current architecture, getting started, and API docs
documentation/          Original feature design specs and backlog (historical)
implementation/
  api/                  NestJS API
  dashboard/            React + Vite dashboard
  sdk/                  TypeScript client SDK
  docker/               Compose files and service configuration
  scripts/              Deploy, backup, restore, WireGuard peer provisioning
  .env.example          Environment template
```

## What works today

Verified against the code and a local run:

- JWT authentication with `admin`, `operator`, and `viewer` roles.
- Application registration with per-organization isolation.
- API keys: generate, rotate, revoke; stored as SHA-256 hashes and shown once.
- Inbound ingestion of heartbeats, metric batches, and event batches.
- Per-application rate limiting and idempotent ingestion.
- Scheduled and on-demand HTTP probing with latency, uptime, and body/status matching.
- Flap suppression (three consecutive failures/successes) before a state change.
- k6 load-test definitions, manual runs, scheduled runs, history, and comparison.
- Alert-rule CRUD, silences, and test webhook delivery (automatic evaluation is not wired yet).
- Dashboard pages for login, fleet overview, app registration/detail, tests, alerts, and settings.
- Live probe updates over Socket.IO.
- Grafana dashboards and data sources provisioned as code.

Private-network probing through WireGuard, registry-driven Prometheus scraping,
and Loki storage for application events are designed but not wired end to end
yet. See the limitations below.

## API at a glance

| Area | Routes |
|------|--------|
| Health | `GET /api/v1/healthz`, `GET /api/v1/readyz` |
| Auth | `POST /api/v1/auth/register`, `POST /api/v1/auth/login`, `GET /api/v1/auth/me` |
| Applications | `POST/GET /api/v1/applications`, `GET/DELETE /api/v1/applications/:id` |
| Keys | `POST /api/v1/applications/:id/keys`, `POST /api/v1/keys/:id/rotate`, `DELETE /api/v1/keys/:id` |
| Ingestion | `POST /api/v1/ingest/heartbeat`, `/metrics`, `/events` (API key auth) |
| Probing | `GET/PATCH /api/v1/probing/:appId/config`, `POST /api/v1/probing/:appId/probe-now`, `GET .../uptime`, `GET .../metrics` |
| Load tests | `POST/GET /api/v1/tests`, `POST /api/v1/tests/:id/run`, `GET /api/v1/tests/:id/runs` |
| Alerts | `POST/GET /api/v1/alert-rules`, `GET /api/v1/alerts`, `POST /api/v1/notifications/test` |
| Dashboard | `GET /api/v1/dashboard/stats` |

All management routes take a JWT. Ingestion takes an application key. Responses
use the envelope `{ success, data, timestamp, requestId }`; errors use
`{ success: false, statusCode, message, errors, timestamp, requestId }`.

## TypeScript SDK

```bash
cd implementation/sdk
npm ci
npm run build
npm test          # 10 tests, all passing
```

Usage:

```typescript
import { MonitoringClient } from 'monitoring-agent-sdk';

const monitor = new MonitoringClient({
  baseUrl: 'https://app.example.com',
  apiKey: process.env.MONITORING_API_KEY!,
  appVersion: '1.0.0',
});

monitor.start();
monitor.metric('app.requests_total', 1, { method: 'GET' });
monitor.event('info', 'checkout completed');
```

> **Known issue:** SDK 1.0.0 posts to `/api/v1/heartbeat`, `/api/v1/metrics`,
> and `/api/v1/events`, while the API serves `/api/v1/ingest/heartbeat`,
> `/api/v1/ingest/metrics`, and `/api/v1/ingest/events`. Until task #420 fixes
> the SDK, use the HTTP API directly or point the SDK at a proxy that rewrites
> the paths. See [implementation/sdk/README.md](implementation/sdk/README.md).

## Development checks

```bash
# API: typecheck and build (there are currently no unit specs)
cd implementation/api
npm ci
npm run typecheck
npm run build
# npm run test:e2e   # requires Postgres, TimescaleDB, Redis; see test/jest-e2e.json

# Dashboard: production build
cd implementation/dashboard
npm ci
npm run build

# SDK: build and unit tests
cd implementation/sdk
npm ci
npm run build
npm test
```

`npm test` in `implementation/api` currently reports "No tests found" and exits
non-zero. Use `npm run typecheck`, `npm run build`, and the e2e suite instead.

## Operations

All scripts live in `implementation/scripts/`.

```bash
# Deploy the production Compose stack (pulls main, builds, starts, prunes images)
./implementation/scripts/deploy.sh

# Back up PostgreSQL to /data/backups/postgres (override with BACKUP_DIR)
DB_PASSWORD=... ./implementation/scripts/backup.sh

# Restore a gzip backup (drops and recreates the target database)
DB_PASSWORD=... ./implementation/scripts/restore.sh /data/backups/postgres/monitoring_YYYYmmdd_HHMMSS.sql.gz

# Add a WireGuard peer (edit WG_CONF inside the script first)
./implementation/scripts/peer-provision.sh <peer-name> <peer-public-key>
```

The deploy script's health check includes a service named `nginx`, but the
Compose file defines `nginx-proxy-manager`. Treat that check as advisory.

Stop the development stack with:

```bash
cd implementation/docker
docker compose -f docker-compose.yml -f docker-compose.dev.yml down
```

Add `-v` only if you intend to delete the database volumes.

## Known issues and limitations

- **No schema migrations.** Production mode (`NODE_ENV=production`) disables
  TypeORM synchronization, so a fresh production deploy has no tables. Use the
  development-mode workaround above until migrations land (task #422).
- **SDK path mismatch.** The SDK targets non-ingest routes (task #420).
- **Dashboard stats are public and cross-org.** `GET /api/v1/dashboard/stats`
  has no auth guard and counts every organization (task #421).
- **Private apps are not probed through WireGuard yet.** Probe target validation
  blocks private IP ranges outside development, and private connectivity checks
  return "pending".
- **Application events go to TimescaleDB, not Loki.** Loki is deployed and
  provisioned in Grafana, but the API does not write app events to it.
- **Prometheus scrape targets are static and empty.** Registration does not
  generate scrape configuration yet.
- **`POST /tests/:id/abort` looks up a run id.** Passing a test id returns 404.
- **Alert evaluation is not wired.** Rules can be created and test webhooks sent,
  but nothing calls the evaluator, so the alert timeline stays empty; the
  Settings "Save" webhook button is a stub (task #426).
- **No API unit tests.** Only `test/app.e2e-spec.ts` exists.
- Change every default credential in `.env` before exposing the stack.

## Documentation index

- [docs/00-ARCHITECT.md](docs/00-ARCHITECT.md) — architecture, build order, key decisions.
- [docs/01-GETTING-STARTED.md](docs/01-GETTING-STARTED.md) — setup, walkthrough, environment variables.
- [docs/02-API-REFERENCE.md](docs/02-API-REFERENCE.md) — full endpoint reference.
- [documentation/](documentation/) — original feature design specs and backlog.
  These describe intended scope and are not a description of the current build.
- [implementation/sdk/README.md](implementation/sdk/README.md) — SDK options and API.
