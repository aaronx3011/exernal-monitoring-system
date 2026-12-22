# Feature Design Specs

The files in this directory are the **original design specs and delivery
backlog** for the platform, written before implementation. They describe intended
scope, implementation steps, and acceptance criteria.

They are useful for understanding why the system is shaped the way it is, but
they are **not** a description of the current build and they contain planned
work that is not implemented yet (for example WireGuard routing for private
probes, Loki storage for application events, and registry-driven Prometheus
scraping).

For the current state, use:

- [../README.md](../README.md) — overview, quick start, known limitations
- [../docs/01-GETTING-STARTED.md](../docs/01-GETTING-STARTED.md) — setup and walkthrough
- [../docs/02-API-REFERENCE.md](../docs/02-API-REFERENCE.md) — actual API surface
- [../docs/00-ARCHITECT.md](../docs/00-ARCHITECT.md) — architecture and build order

## Index

| File | Feature |
|------|---------|
| `00-BACKLOG.md` | Master product backlog, phases, open questions |
| `F1-core-platform-and-infra.md` | Core platform, gateway, Docker, nginx |
| `F2-registration-and-api-keys.md` | Application registration and API keys |
| `F3-inbound-ingestion.md` | Heartbeats, metrics, events |
| `F4-outbound-probing.md` | Scheduled active health checks |
| `F5-wireguard-connectivity.md` | Private-app connectivity |
| `F6-k6-testing-engine.md` | Scheduled and on-demand load tests |
| `F7-logs-and-metrics-storage.md` | Postgres, TimescaleDB, Loki, retention |
| `F8-observability-integration.md` | Prometheus, Grafana, Node Exporter, Uptime Kuma |
| `F9-dashboard-ui.md` | React dashboard |
| `F10-notifications-and-alerting.md` | Alert rules and webhooks |
| `F11-security-and-auth.md` | Authentication, RBAC, tenancy |
| `F12-agent-sdk.md` | Client SDK and agents |
