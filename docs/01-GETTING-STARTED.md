# Getting Started

This guide takes you from a clean checkout to a running development stack and a
first API call. For the big picture, see [00-ARCHITECT.md](00-ARCHITECT.md); for
every endpoint, see [02-API-REFERENCE.md](02-API-REFERENCE.md).

## Prerequisites

- **Docker** and **Docker Compose v2+**
- **Node.js 20+** (for the dashboard, SDK, and running the API outside containers)
- A terminal and `curl` (or any HTTP client)

## Quick start (development)

```bash
cd implementation

# 1. Create the environment file used by Compose and the API.
cp .env.example .env
# Edit .env before exposing the stack. At minimum change DB_PASSWORD,
# POSTGRES_PASSWORD, and JWT_SECRET. Keep the two password values identical.

# 2. Start infrastructure and the API with development port mappings.
cd docker
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d

# 3. Check the containers.
docker compose ps

# 4. Check the API and its database connection.
curl -s http://localhost:3000/api/v1/healthz
curl -s http://localhost:3000/api/v1/readyz
```

`/healthz` returns:

```json
{"success":true,"data":{"status":"ok","timestamp":"..."},"timestamp":"...","requestId":"..."}
```

`/readyz` returns `status: "ok"` with `checks.database: "up"`, or
`status: "degraded"` if the Postgres query fails.

The development override disables `nginx-proxy-manager`, `wireguard`,
`k6-runner`, and the containerized `dashboard`, and publishes the remaining
service ports to the host. Run the dashboard with Vite:

```bash
cd implementation/dashboard
npm ci
npm run dev
# open http://localhost:5173
```

### Development services

| Service | URL / address | Credentials |
|---------|---------------|-------------|
| API | <http://localhost:3000> | Swagger UI at `/api/docs` |
| Dashboard | <http://localhost:5173> | Vite dev server (not a Compose service) |
| Grafana | <http://localhost:3001> | `admin` / `admin` on first login |
| Prometheus | <http://localhost:9090> | — |
| Loki | <http://localhost:3100> | — |
| Redis | `localhost:6379` | — |
| PostgreSQL | `localhost:5432` | `monitor` / `POSTGRES_PASSWORD` |
| TimescaleDB | `localhost:5433` | `monitor` / `POSTGRES_PASSWORD` |

## API walkthrough

These commands were checked against a local development stack on 2026-11-20.
They use `http://localhost:3000`; change the host if you run the API elsewhere.

### 1. Register an admin user

```bash
curl -s -X POST http://localhost:3000/api/v1/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"password123","name":"Admin","role":"admin"}'
```

Registration creates a new organization for the user. The role defaults to
`viewer` if omitted.

### 2. Log in and keep the JWT

```bash
TOKEN=$(curl -s -X POST http://localhost:3000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"password123"}' \
  | sed -n 's/.*"accessToken":"\([^"]*\)".*/\1/p')
echo "$TOKEN"
```

### 3. Register an application

```bash
curl -s -X POST http://localhost:3000/api/v1/applications \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $TOKEN" \
  -d '{
    "name":"My App",
    "baseUrl":"https://httpbin.org",
    "healthPath":"/get",
    "networkType":"public",
    "environment":"production",
    "tags":["web","api"]
  }'
```

Save `data.apiKey.plaintextKey` from the response — it is shown only once.

### 4. Push a heartbeat with the API key

```bash
KEY="mk_xxxxx_yyyyy"   # use apiKey.plaintextKey from step 3
curl -s -X POST http://localhost:3000/api/v1/ingest/heartbeat \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $KEY" \
  -d '{"status":"up","version":"1.0.0","uptime_s":3600}'
```

### 5. Push metrics

```bash
curl -s -X POST http://localhost:3000/api/v1/ingest/metrics \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $KEY" \
  -d '[{"name":"app.requests","value":100,"labels":{"method":"GET"},"ts":"2026-06-01T00:00:00Z"}]'
```

### 6. Check the dashboard stats

```bash
curl -s http://localhost:3000/api/v1/dashboard/stats
```

> This route is currently unauthenticated and counts all organizations. See the
> repository README for the open follow-up.

## Production mode

```bash
cd implementation

# Copy and edit env vars.
cp .env.example .env

cd docker
docker compose up -d --build
```

In production, only **nginx-proxy-manager** (`80`, `443`, `81`) and
**WireGuard** (`51820/udp`) publish ports to the host. Every other service is
internal to the Compose network.

> **First production start:** `NODE_ENV=production` disables TypeORM schema
> synchronization and the repository does not ship migrations, so the API starts
> without application tables. Until the migrations follow-up lands, start once
> with `NODE_ENV=development` to create the schema, then switch to
> `NODE_ENV=production`.

### nginx-proxy-manager setup

1. Open the admin UI at `http://<SERVER_IP>:81`.
2. Log in with `admin@example.com` / `changeme` and change the password immediately.
3. Create a proxy host for the dashboard:
   - Domain: `app.example.com`
   - Forward hostname: `dashboard`
   - Forward port: `80`
   - Enable WebSocket support
   - Request a new Let's Encrypt certificate
4. Create a proxy host for Grafana:
   - Domain: `grafana.example.com`
   - Forward hostname: `grafana`
   - Forward port: `3000`
   - Request a new Let's Encrypt certificate

The dashboard's nginx proxies `/api/` and `/socket.io/` to `api:3000`, so the
application needs only one proxy host.

## Project structure

```
implementation/
├── api/                 # NestJS backend
│   ├── src/
│   │   ├── modules/
│   │   │   ├── auth/           # Login, user registration, JWT strategy
│   │   │   ├── registration/   # Applications, API keys, connectivity check
│   │   │   ├── ingestion/      # Heartbeats, metrics, events, API-key guard
│   │   │   ├── probing/        # Scheduled HTTP probes, uptime, Socket.IO gateway
│   │   │   ├── testing/        # k6 test definitions and runs
│   │   │   ├── notifications/  # Alert rules, silences, webhook delivery
│   │   │   ├── storage/        # TypeORM entities and TimescaleDB setup
│   │   │   ├── redis/          # Redis client provider
│   │   │   └── dashboard-api/  # Fleet summary endpoint
│   │   ├── common/             # Guards, filters, interceptors, middleware, utils
│   │   └── main.ts
│   ├── test/                   # Jest e2e spec
│   └── Dockerfile
├── dashboard/           # React frontend (Vite)
│   ├── src/
│   │   ├── pages/       # Login, FleetOverview, RegisterApp, AppDetail, Tests, Alerts, Settings
│   │   ├── components/  # UI kit, charts, layout
│   │   └── lib/         # API client, auth store, Socket.IO client
│   ├── docker/nginx.conf
│   └── Dockerfile
├── sdk/                 # TypeScript client SDK
│   ├── src/
│   └── README.md
├── docker/              # Compose files and service configuration
│   ├── docker-compose.yml      # Production-oriented stack
│   ├── docker-compose.dev.yml  # Development port/profile overrides
│   ├── nginx/                  # Reference configs (not used by Compose)
│   ├── prometheus/
│   ├── grafana/
│   ├── loki/
│   ├── k6-runner/
│   └── wireguard/
├── scripts/             # deploy.sh, backup.sh, restore.sh, peer-provision.sh
└── .env.example
```

## Current capabilities

| Capability | Status | How to use |
|------------|--------|------------|
| JWT auth and RBAC (`admin`/`operator`/`viewer`) | Implemented | `POST /auth/login` |
| Application registration | Implemented | `POST /applications` |
| API keys (SHA-256 hash, shown once) | Implemented | `POST /applications/:id/keys` |
| Heartbeat, metrics, and event ingestion | Implemented | `POST /ingest/*` |
| Per-app rate limiting and idempotency | Implemented | `429` / `Idempotency-Key` |
| Connectivity check | Implemented | `POST /applications/:id/check-connectivity` |
| Scheduled outbound probing | Implemented | `GET/PATCH /probing/:appId/config` |
| k6 load tests (manual + cron) | Implemented | `POST /tests`, `POST /tests/:id/run` |
| Alert rules and test webhook | Partial — automatic evaluation not wired | `POST /alert-rules`, `POST /notifications/test` |
| Dashboard and live probe events | Implemented | Vite at `:5173`, Socket.IO |
| Grafana dashboards and data sources | Provisioned | <http://localhost:3001> |
| SDK | Implemented, path bug | See the SDK section below |
| Private apps through WireGuard | Not wired end to end | Design in F5/F4 docs |
| Registry-driven Prometheus scraping | Not implemented | Targets are empty |
| Application events in Loki | Not implemented | Events are stored in TimescaleDB |

## Running locally without Docker for the API

Start only the dependencies with Docker:

```bash
cd implementation

# From implementation/, with .env present.
cd docker
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres timescaledb redis
cd ..

# The API expects localhost connections. Point TimescaleDB at its dev port.
cp api/.env.example api/.env
# Edit api/.env: keep DB_PORT=5432, set TIMESCALE_PORT=5433,
# and make DB_PASSWORD match POSTGRES_PASSWORD from implementation/.env.

cd api
npm ci
npm run start:dev
```

Then, in another terminal:

```bash
cd implementation/dashboard
npm ci
npm run dev
```

## Stopping

```bash
cd implementation/docker

# Development stack
docker compose -f docker-compose.yml -f docker-compose.dev.yml down

# Production stack
docker compose down
```

Add `-v` to also remove volumes (deletes all data).

## Environment variables

Copy `implementation/.env.example` to `implementation/.env` and fill in:

| Variable | Description | Example / default |
|----------|-------------|-------------------|
| `NODE_ENV` | `development` or `production` | `production` |
| `API_PORT` | API listen port | `3000` |
| `DB_HOST` | Postgres hostname | `postgres` |
| `DB_PORT` | Postgres port | `5432` |
| `DB_USERNAME` | Database user | `monitor` |
| `DB_PASSWORD` | Database password (must match `POSTGRES_PASSWORD`) | `change_me` |
| `DB_DATABASE` | Database name | `monitoring` |
| `TIMESCALE_HOST` | TimescaleDB hostname | `timescaledb` |
| `TIMESCALE_PORT` | TimescaleDB port | `5432` |
| `REDIS_HOST` | Redis hostname | `redis` |
| `REDIS_PORT` | Redis port | `6379` |
| `JWT_SECRET` | JWT signing secret | `change_me_jwt_secret` |
| `JWT_EXPIRES_IN` | Token lifetime | `7d` |
| `LOKI_HOST` | Loki URL | `http://loki:3100` |
| `DOMAIN` | Dashboard domain | `app.example.com` |
| `GRAFANA_DOMAIN` | Grafana domain | `grafana.example.com` |
| `CORS_ORIGIN` | Comma-separated allowed origins, or `*` | `https://app.example.com` |
| `POSTGRES_USER` | Postgres container user | `monitor` |
| `POSTGRES_PASSWORD` | Postgres container password | `change_me` |
| `POSTGRES_DB` | Postgres container database | `monitoring` |

Change every default password and secret before exposing the stack.

## Using the TypeScript SDK

```bash
cd implementation/sdk
npm ci
npm run build
npm test          # 10 tests pass
```

The SDK is not yet wire-compatible with the API: it posts to
`/api/v1/{heartbeat,metrics,events}` while the API serves
`/api/v1/ingest/{heartbeat,metrics,events}`. Use the HTTP API directly until the
SDK path fix lands. See [../implementation/sdk/README.md](../implementation/sdk/README.md).

## Verification status

During the documentation pass on 2026-11-20:

- `docker compose config` succeeded for both production and development files.
- PostgreSQL, TimescaleDB, and Redis were started with the development override,
  and the API was run against them outside Compose.
- The API walkthrough (register, login, application, key, connectivity, probe,
  uptime, metrics query, ingest, alert rule, test run, dashboard stats) was
  executed successfully.
- `npm run typecheck` and `npm run build` passed for the API; `npm run build`
  passed for the dashboard; the SDK build and all 10 SDK tests passed.
- The full development Compose command and the production deployment steps were
  **not** executed end to end during the documentation pass.
