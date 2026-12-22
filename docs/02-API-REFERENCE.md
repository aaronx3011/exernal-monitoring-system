# API Reference

The API is a NestJS service. All routes below are prefixed with `/api/v1`.
Interactive documentation (Swagger UI) is served at `/api/docs` once the API is
running, for example <http://localhost:3000/api/docs>.

- **Base URL (local):** `http://localhost:3000/api/v1`
- **Management auth:** `Authorization: Bearer <JWT>` from `/auth/login`
- **Ingestion auth:** `Authorization: Bearer mk_<prefix>_<secret>` from an application key
- **Content type:** `application/json`

## Response envelope

Successful responses are wrapped by a global interceptor:

```json
{
  "success": true,
  "data": { "status": "ok" },
  "timestamp": "2026-11-20T13:36:59.357Z",
  "requestId": "0ce03f63-8fda-41f6-bff3-d88cf5896cdf"
}
```

Errors are returned by a global exception filter:

```json
{
  "success": false,
  "statusCode": 400,
  "message": "Validation failed",
  "errors": [{ "property": "baseUrl", "constraints": { "isUrl": "baseUrl must be a URL address" } }],
  "timestamp": "2026-11-20T13:38:32.544Z",
  "requestId": "721444d9-af49-4c03-9489-61dd0e5b7163"
}
```

`POST /ingest/*` handlers return their own `{ "status": 202, "message": "..." }`
payload as `data`; they do not set the HTTP status to 202.

## Roles

JWTs carry a `role` claim. Management routes use a `RolesGuard`.

| Role | Read | Create/update apps, keys, tests, alerts | Delete alert rules |
|------|------|------------------------------------------|--------------------|
| `admin` | yes | yes | yes |
| `operator` | yes | yes | no |
| `viewer` | yes | no | no |

New users default to `viewer` when `role` is omitted at registration.
Each registration creates a new organization; all application queries are scoped
to the caller's `orgId`.

## Rate limits

| Scope | Limit | Behaviour |
|-------|-------|-----------|
| All routes, per client IP | 10,000 requests / 15 minutes | `429` |
| Ingestion, per application | Token bucket: capacity 100, refill 10 tokens/s | `429` with `retryAfter` seconds |

Ingestion requests may also send `Idempotency-Key: <value>`. A duplicate key for
the same application is ignored for one hour and returns
`{ "status": 200, "message": "Duplicate request (idempotency)" }`.

## Health

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `GET` | `/healthz` | none | Liveness |
| `GET` | `/readyz` | none | Checks the Postgres connection |

```bash
curl -s http://localhost:3000/api/v1/healthz
curl -s http://localhost:3000/api/v1/readyz
```

`/readyz` returns `status: "ok"` with `checks.database: "up"`, or
`status: "degraded"` when the database query fails.

## Auth

### `POST /auth/register`

Creates a user and a new organization.

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `email` | string | yes | Must be an email address |
| `password` | string | yes | Minimum 8 characters |
| `name` | string | yes | |
| `role` | `admin` \| `operator` \| `viewer` | no | Defaults to `viewer` |

```bash
curl -s -X POST http://localhost:3000/api/v1/auth/register \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"password123","name":"Admin","role":"admin"}'
```

Returns the created user (`id`, `email`, `name`, `role`). It does **not** return
a token; call `/auth/login` next.

### `POST /auth/login`

```bash
curl -s -X POST http://localhost:3000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"password123"}'
```

Returns `data.accessToken` and `data.user`. Export the token for later calls:

```bash
TOKEN=$(curl -s -X POST http://localhost:3000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"admin@example.com","password":"password123"}' \
  | sed -n 's/.*"accessToken":"\([^"]*\)".*/\1/p')
```

### `GET /auth/me`

Returns the current user. Requires a JWT.

## Applications

All application routes require a JWT.

### `POST /applications`

Requires `admin` or `operator`.

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `name` | string | yes | Unique per organization |
| `baseUrl` | string | yes | URL; a TLD is not required |
| `healthPath` | string | no | Defaults to `/healthz` |
| `networkType` | `public` \| `private` | yes | |
| `environment` | string | no | Free-form, e.g. `production` |
| `owner` | string | no | |
| `tags` | string[] | no | |

The response contains the application and a **one-time** key:

```json
{
  "application": { "id": "...", "name": "My App", "baseUrl": "https://httpbin.org", "...": "..." },
  "apiKey": {
    "id": "...",
    "prefix": "VnKFXQ",
    "label": "default",
    "createdAt": "2026-11-20T13:38:32.852Z",
    "plaintextKey": "mk_VnKFXQ_..."
  }
}
```

Save `plaintextKey` immediately; it is not retrievable again.

### `GET /applications`

Optional query filters: `environment`, `tag`, `status`.

### `GET /applications/:id`

Returns the application with its non-revoked `apiKeys` metadata.

### `POST /applications/:id/keys`

Requires `admin` or `operator`. Optional body `{ "label": "..." }`.
Returns `{ key, plaintext }`.

### `POST /keys/:id/rotate`

Requires `admin` or `operator`. Revokes the key and creates a replacement.
Returns `{ key, plaintext }`.

### `DELETE /keys/:id`

Requires `admin` or `operator`. Returns `{ "revoked": true }`.

### `DELETE /applications/:id`

Requires `admin` or `operator`. Deletes the application and its keys.
Returns `{ "deleted": true }`.

### `POST /applications/:id/check-connectivity`

Requires `admin` or `operator`. Fetches `baseUrl + healthPath` with a 10 second
timeout.

```json
{ "reachable": true, "statusCode": 200, "latencyMs": 316, "error": null }
```

Private applications currently return `reachable: false` with
`error: "Reachability check pending for private applications"`.

## Ingestion

All ingestion routes require an application API key:
`Authorization: Bearer mk_<prefix>_<secret>`.

### `POST /ingest/heartbeat`

| Field | Type | Required | Notes |
|-------|------|----------|-------|
| `status` | `up` \| `degraded` \| `down` | yes | |
| `version` | string | no | |
| `uptime_s` | number | no | |
| `custom` | object | no | |

```bash
KEY="mk_xxxxx_yyyyy"
curl -s -X POST http://localhost:3000/api/v1/ingest/heartbeat \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $KEY" \
  -d '{"status":"up","version":"1.0.0","uptime_s":3600}'
```

### `POST /ingest/metrics`

Body is an array of samples. `ts` is required.

| Field | Type | Required |
|-------|------|----------|
| `name` | string | yes |
| `value` | number | yes |
| `labels` | object (string values) | no |
| `ts` | ISO date string | yes |

```bash
curl -s -X POST http://localhost:3000/api/v1/ingest/metrics \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $KEY" \
  -d '[{"name":"app.requests","value":100,"labels":{"method":"GET"},"ts":"2026-06-01T00:00:00Z"}]'
```

### `POST /ingest/events`

Body is an array of events. `ts` is required.

| Field | Type | Required |
|-------|------|----------|
| `level` | `info` \| `warn` \| `error` \| `fatal` | yes |
| `message` | string | yes |
| `attributes` | object | no |
| `ts` | ISO date string | yes |

```bash
curl -s -X POST http://localhost:3000/api/v1/ingest/events \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $KEY" \
  -d '[{"level":"info","message":"started","ts":"2026-06-01T00:00:00Z"}]'
```

### Where ingestion data goes

Writes are queued in Redis (BullMQ) and drained by an in-process worker. The
current implementation writes every heartbeat, metric, and event as a row in the
TimescaleDB `metrics` table:

| Ingested data | `metric_name` |
|---------------|---------------|
| Heartbeat | `heartbeat_status` (labels carry status/version/uptime) |
| Metric sample | the supplied `name` |
| Event | `event.<level>` (labels carry message/attributes) |

Application events are **not** written to Loki by the API today.

## Probing

All probing routes require a JWT.

Probe configuration is stored in Redis, not in Postgres. Defaults are shown
below. Scheduled probes run only for applications with `status = "active"`.

| Method | Path | Roles | Description |
|--------|------|-------|-------------|
| `GET` | `/probing/:appId/config` | all | Read config |
| `PATCH` | `/probing/:appId/config` | admin, operator | Update config |
| `POST` | `/probing/:appId/probe-now` | admin, operator | Run a probe immediately |
| `GET` | `/probing/:appId/uptime?period=24h` | all | Uptime percentage |
| `GET` | `/probing/:appId/metrics` | all | Query raw metric rows |

`PATCH /probing/:appId/config` body: `interval_s` is required and must be at
least 10. Optional: `method` (default `GET`), `expected_status` (default 200),
`body_match`, `timeout_ms` (default 10000, minimum 100), `follow_redirects`
(default true), `verify_tls` (default true).

`GET /probing/:appId/uptime` accepts `period` = `5m`, `30m`, `1h`, `6h`, `24h`
(default), `7d`, or `30d`. It is computed from `probe_up` samples.

`GET /probing/:appId/metrics` accepts `metricNames` (comma-separated), `from`,
`to`, and `limit` (default 500, max enforced by the query only).

`POST /probing/:appId/probe-now` returns:

```json
{ "reachable": true, "statusCode": 200, "latencyMs": 444, "error": null }
```

## Load tests

All test routes require a JWT. Runs are executed by `grafana/k6` through the
host Docker socket (`docker run --rm --network=host`).

### `POST /tests`

Requires `admin` or `operator`.

| Field | Type | Required | Limits / default |
|-------|------|----------|------------------|
| `applicationId` | UUID | yes | |
| `name` | string | yes | |
| `targetPath` | string | yes | Full URL used by the k6 script |
| `method` | string | no | Default `GET` |
| `headers` | object | no | |
| `body` | string | no | |
| `vus` | number | no | 1–500, default 10 |
| `duration_s` | number | no | 1–3600, default 30 |
| `stages` | array of `{ target, duration_s }` | no | |
| `thresholds` | object | no | e.g. `{ "http_req_duration": "p(95)<500" }` |
| `schedule_cron` | string | no | BullMQ repeat pattern |
| `max_vus_cap` | number | no | Maximum 500 |

`vus` greater than `max_vus_cap` is rejected with `400`.

| Method | Path | Roles | Description |
|--------|------|-------|-------------|
| `GET` | `/tests?applicationId=` | all | List definitions |
| `GET` | `/tests/:id` | all | Definition plus runs |
| `POST` | `/tests/:id/run` | admin, operator | Queue a manual run |
| `POST` | `/tests/:id/abort` | admin, operator | Mark a run cancelled |
| `GET` | `/tests/:id/runs?limit=&offset=` | all | Run history |
| `GET` | `/tests/:id/run/:runId` | all | Single run |
| `GET` | `/tests/:id/comparison?lastN=5` | all | Compare completed runs |

Run status values: `pending`, `running`, `completed`, `failed`, `cancelled`.

> The abort handler currently looks up the path parameter as a **run** id, so
> `POST /tests/:id/abort` with a test id returns `404`. See the known issues in
> the repository README.

## Alerts and notifications

All routes require a JWT.

| Method | Path | Roles | Description |
|--------|------|-------|-------------|
| `POST` | `/alert-rules` | admin, operator | Create a rule |
| `GET` | `/alert-rules?applicationId=` | all | List rules |
| `PATCH` | `/alert-rules/:id` | admin, operator | Update a rule |
| `DELETE` | `/alert-rules/:id` | admin | Delete a rule |
| `GET` | `/alerts` | all | Alert timeline from the audit log |
| `POST` | `/notifications/test` | admin, operator | Send a test webhook |
| `POST` | `/alert-rules/:id/silence` | admin, operator | Add a silence window |

The webhook URL and optional bearer token are read from Redis keys
`notifications:webhook_url` and `notifications:webhook_auth_token`. If no URL is
configured, `POST /notifications/test` accepts `{ "webhookUrl": "..." }`.

Webhook delivery retries up to 5 times with exponential backoff (1s, 2s, 4s,
8s, 16s) and logs each attempt to the audit log. Notifications are throttled to
one per application/severity per minute.

> **Not wired yet:** `evaluateRules()` and `dispatch()` have no callers, so probe
> and test state changes do not create alerts or send webhooks automatically.
> Rule CRUD and `POST /notifications/test` work; `GET /alerts` stays empty until
> evaluation is wired (task #426).

## Dashboard

### `GET /dashboard/stats`

Returns fleet counts:

```json
{
  "totalApplications": 1,
  "activeApplications": 1,
  "totalTestRuns": 0,
  "passedTestRuns": 0,
  "failedTestRuns": 0,
  "passRate": 0
}
```

> This route currently has **no auth guard** and counts all organizations. A
> follow-up task tracks adding JWT auth and org scoping.

## Verified examples

The walkthrough above was executed on 2026-11-20 against the API built from
`main` with local Postgres, TimescaleDB, and Redis containers. Verified:

- register, login, `GET /auth/me`, create/list/get application
- create/revoke key, connectivity check, probe-now, uptime, metrics query
- heartbeat, metrics, events ingestion
- create/list alert rules, alert timeline
- create test, queue a manual run
- `/healthz`, `/readyz`, `/api/docs`, `/dashboard/stats`
