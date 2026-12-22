import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Search, Filter, ArrowUpDown, RefreshCw, Globe, AlertTriangle, Box, Server,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import api from '@/lib/api'

type AppStatus = 'active' | 'degraded' | 'down' | 'unknown'

interface App {
  id: string
  name: string
  baseUrl: string
  environment: string
  tags: string[]
  status: AppStatus
  createdAt: string
  uptime5m: number | null
  uptime30m: number | null
  uptime24h: number | null
  kind: 'machine' | 'container' | 'site'
  cpuPercent: number | null
  memoryPercent: number | null
  memoryMb: number | null
  image: string | null
  statusText: string | null
}

const REFRESH_MS = 30_000

const KIND_ICON = { machine: Server, container: Box, site: Globe }

function formatMemory(app: App) {
  if (app.memoryPercent !== null) return `${app.memoryPercent.toFixed(0)}%`
  if (app.memoryMb === null) return '-'
  return app.memoryMb >= 1024 ? `${(app.memoryMb / 1024).toFixed(1)} GB` : `${app.memoryMb.toFixed(0)} MB`
}

/** One group per machine, with the machine itself first; sites come last. */
function groupApps(apps: App[]): [string, App[]][] {
  const groups = new Map<string, App[]>()
  for (const app of apps) {
    const key = app.kind === 'site' ? 'Sites' : app.environment
    groups.set(key, [...(groups.get(key) ?? []), app])
  }
  for (const list of groups.values()) {
    list.sort((a, b) => Number(b.kind === 'machine') - Number(a.kind === 'machine') || a.name.localeCompare(b.name))
  }
  return [...groups].sort(([a], [b]) => Number(a === 'Sites') - Number(b === 'Sites') || a.localeCompare(b))
}

const STATUS_CONFIG: Record<AppStatus, { variant: 'success' | 'warning' | 'danger' | 'default'; label: string }> = {
  active: { variant: 'success', label: 'Up' },
  degraded: { variant: 'warning', label: 'Degraded' },
  down: { variant: 'danger', label: 'Down' },
  unknown: { variant: 'default', label: 'Unknown' },
}

export default function FleetOverview() {
  const navigate = useNavigate()
  const [apps, setApps] = useState<App[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [envFilter, setEnvFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')

  const fetchApps = useCallback(async (background = false) => {
    if (!background) setLoading(true)
    try {
      const res = await api.get('/fleet')
      setApps((res.data.data || []).map((app: App) => ({
        ...app,
        environment: app.environment || 'unknown',
        tags: app.tags || [],
        status: app.status || 'unknown',
      })))
      setError(null)
    } catch (err: any) {
      setError(err.response?.data?.message || err.message || 'Failed to fetch applications')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchApps()
    const timer = setInterval(() => fetchApps(true), REFRESH_MS)
    return () => clearInterval(timer)
  }, [fetchApps])

  const filteredApps = apps.filter((app) => {
    if (search && !app.name.toLowerCase().includes(search.toLowerCase()) &&
        !app.tags.some((t) => t.toLowerCase().includes(search.toLowerCase()))) return false
    if (envFilter !== 'all' && app.environment !== envFilter) return false
    if (statusFilter !== 'all' && app.status !== statusFilter) return false
    return true
  })

  const downCount = apps.filter((a) => a.status === 'down').length
  const environments = [...new Set(apps.map((a) => a.environment))]

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Fleet Overview</h1>
          <p className="text-sm text-muted-foreground">
            {loading ? 'Loading...' : `${apps.length} applications monitored`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => fetchApps()}>
            <RefreshCw className="h-3.5 w-3.5 mr-1.5" /> Refresh
          </Button>
          <Button onClick={() => navigate('/register')} size="sm">Register App</Button>
        </div>
      </div>

      {error && (
        <Card className="border-red-200 bg-red-50 dark:bg-red-950/20 dark:border-red-900">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 text-red-600 dark:text-red-400" />
            <p className="text-sm font-medium text-red-700 dark:text-red-300">{error}</p>
          </CardContent>
        </Card>
      )}

      {downCount > 0 && (
        <Card className="border-red-200 bg-red-50 dark:bg-red-950/20 dark:border-red-900">
          <CardContent className="flex items-center gap-3 p-4">
            <AlertTriangle className="h-5 w-5 text-red-600 dark:text-red-400" />
            <p className="text-sm font-medium text-red-700 dark:text-red-300">
              {downCount} {downCount === 1 ? 'application is' : 'applications are'} currently down
            </p>
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search apps or tags..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8 h-9"
          />
        </div>
        <Select value={envFilter} onValueChange={setEnvFilter}>
          <SelectTrigger className="w-[140px] h-9">
            <Filter className="h-3.5 w-3.5 mr-1" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Environments</SelectItem>
            {environments.map((env) => (
              <SelectItem key={env} value={env}>{env}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[130px] h-9">
            <ArrowUpDown className="h-3.5 w-3.5 mr-1" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="active">Up</SelectItem>
            <SelectItem value="degraded">Degraded</SelectItem>
            <SelectItem value="down">Down</SelectItem>
            <SelectItem value="unknown">Unknown</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i}>
              <CardHeader className="pb-3">
                <Skeleton className="h-5 w-32" />
                <Skeleton className="h-3 w-20 mt-1" />
              </CardHeader>
              <CardContent>
                <Skeleton className="h-4 w-16 mb-2" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : filteredApps.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Globe className="h-12 w-12 text-muted-foreground mb-4" />
          <h3 className="text-lg font-semibold">No applications found</h3>
          <p className="text-sm text-muted-foreground mt-1">
            {search || envFilter !== 'all' || statusFilter !== 'all'
              ? 'Try adjusting your filters'
              : 'Register your first application to get started'}
          </p>
          {!search && envFilter === 'all' && statusFilter === 'all' && (
            <Button className="mt-4" onClick={() => navigate('/register')}>Register App</Button>
          )}
        </div>
      ) : (
        <div className="space-y-8">
        {groupApps(filteredApps).map(([group, members]) => (
        <section key={group} className="space-y-3">
          <h2 className="flex items-baseline gap-2 text-lg font-semibold">
            {group}
            <span className="text-sm font-normal text-muted-foreground">
              {members.filter((a) => a.status === 'active').length} of {members.length} up
            </span>
          </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {members.map((app) => {
            const KindIcon = KIND_ICON[app.kind]
            const statusCfg = STATUS_CONFIG[app.status] || STATUS_CONFIG.unknown
            return (
              <Card
                key={app.id}
                className="cursor-pointer transition-all hover:shadow-md hover:border-primary/30"
                onClick={() => navigate(`/apps/${app.id}`)}
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between">
                    <div className="min-w-0">
                      <CardTitle className="text-base truncate">{app.name}</CardTitle>
                      <CardDescription className="flex items-center gap-1.5 mt-0.5">
                        <KindIcon className="h-3 w-3 shrink-0" />
                        <span className="truncate">{app.statusText || app.kind}</span>
                      </CardDescription>
                    </div>
                    <Badge variant={statusCfg.variant}>{statusCfg.label}</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-2">
                  <div className="grid grid-cols-3 gap-1 text-xs text-center">
                    <div>
                      <div className="font-medium">{app.uptime5m !== null ? `${app.uptime5m.toFixed(0)}%` : '-'}</div>
                      <div className="text-muted-foreground">5m</div>
                    </div>
                    <div>
                      <div className="font-medium">{app.uptime30m !== null ? `${app.uptime30m.toFixed(0)}%` : '-'}</div>
                      <div className="text-muted-foreground">30m</div>
                    </div>
                    <div>
                      <div className="font-medium">{app.uptime24h !== null ? `${app.uptime24h.toFixed(0)}%` : '-'}</div>
                      <div className="text-muted-foreground">24h</div>
                    </div>
                  </div>
                  {app.kind !== 'site' && (
                    <div className="flex justify-between border-t pt-2 text-xs text-muted-foreground">
                      <span>CPU {app.cpuPercent !== null ? `${app.cpuPercent.toFixed(1)}%` : '-'}</span>
                      <span>Memory {formatMemory(app)}</span>
                    </div>
                  )}
                  {app.image && (
                    <p className="truncate text-xs text-muted-foreground" title={app.image}>{app.image}</p>
                  )}
                  {app.kind === 'site' && app.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {app.tags.map((tag) => (
                        <Badge key={tag} variant="outline" className="text-[10px] px-1.5 py-0">
                          {tag}
                        </Badge>
                      ))}
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
        </section>
        ))}
        </div>
      )}
    </div>
  )
}

