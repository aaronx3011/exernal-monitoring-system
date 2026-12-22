import { useCallback, useEffect, useState } from 'react'
import api from '@/lib/api'

export type AppStatus = 'active' | 'degraded' | 'down' | 'unknown'

export interface FleetApp {
  id: string
  name: string
  baseUrl: string
  kind: 'machine' | 'container' | 'site'
  environment: string
  status: AppStatus
  uptime5m: number | null
  uptime30m: number | null
  uptime24h: number | null
  cpuPercent: number | null
  memoryPercent: number | null
  memoryMb: number | null
  image: string | null
  statusText: string | null
  healthUrl: string | null
  healthSource: 'endpoint' | 'docker' | 'running'
  endpoint: { code: number | null; latencyMs: number; error: string | null } | null
}

export const STATUS: Record<AppStatus, { variant: 'success' | 'warning' | 'danger' | 'outline'; label: string }> = {
  active: { variant: 'success', label: 'Healthy' },
  degraded: { variant: 'warning', label: 'Unhealthy' },
  down: { variant: 'danger', label: 'Down' },
  unknown: { variant: 'outline', label: 'Unknown' },
}

/** Worst first, then by name. */
const RANK: Record<AppStatus, number> = { down: 0, degraded: 1, unknown: 2, active: 3 }
export const byUrgency = (a: FleetApp, b: FleetApp) =>
  RANK[a.status] - RANK[b.status] || a.name.localeCompare(b.name)

export const isHealthy = (app: FleetApp) => app.status === 'active'
export const servicesOf = (apps: FleetApp[], machine: string) =>
  apps.filter((a) => a.kind === 'container' && a.environment === machine)

export const percent = (v: number | null, digits = 0) => (v === null ? '-' : `${v.toFixed(digits)}%`)

export function memory(app: FleetApp) {
  if (app.memoryPercent !== null) return percent(app.memoryPercent)
  if (app.memoryMb === null) return '-'
  return app.memoryMb >= 1024 ? `${(app.memoryMb / 1024).toFixed(1)} GB` : `${app.memoryMb.toFixed(0)} MB`
}

/** Plain words for what was checked and what it said. */
export function healthDetail(app: FleetApp) {
  if (app.healthSource === 'endpoint') {
    if (!app.endpoint) return 'First check pending'
    return app.endpoint.error ?? `Answered ${app.endpoint.code} in ${app.endpoint.latencyMs} ms`
  }
  return app.statusText || 'No report yet'
}

const REFRESH_MS = 30_000

export function useFleet() {
  const [apps, setApps] = useState<FleetApp[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    try {
      const res = await api.get('/fleet')
      setApps((res.data.data || []).map((a: FleetApp) => ({
        ...a,
        environment: a.environment || 'unknown',
        status: a.status in STATUS ? a.status : 'unknown',
      })))
      setError(null)
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || 'Could not load the fleet')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    refresh()
    const timer = setInterval(refresh, REFRESH_MS)
    return () => clearInterval(timer)
  }, [refresh])

  return { apps, loading, error, refresh }
}
