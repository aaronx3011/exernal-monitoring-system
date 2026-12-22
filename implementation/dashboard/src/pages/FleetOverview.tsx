import { Link, useNavigate } from 'react-router-dom'
import { AlertTriangle, ChevronRight, RefreshCw, Server } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { byUrgency, FleetApp, isHealthy, memory, percent, servicesOf, STATUS, useFleet } from '@/lib/fleet'

function MachineCard({ machine, services }: { machine: FleetApp; services: FleetApp[] }) {
  const healthy = services.filter(isHealthy).length
  const failing = services.length - healthy
  return (
    <Link
      to={`/machines/${encodeURIComponent(machine.name)}`}
      className="group rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Card className="h-full space-y-5 p-5 transition-shadow group-hover:shadow-md">
        <div className="flex items-center gap-3">
          <Server className="h-5 w-5 shrink-0 text-muted-foreground" />
          <h2 className="min-w-0 flex-1 truncate text-lg font-semibold">{machine.name}</h2>
          <Badge variant={STATUS[machine.status].variant}>{isHealthy(machine) ? 'Online' : STATUS[machine.status].label}</Badge>
        </div>

        <div>
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span><span className="text-2xl font-semibold tabular-nums">{healthy}</span> healthy</span>
            <span className={failing ? 'font-medium text-red-600' : 'text-muted-foreground'}>
              {failing ? `${failing} not healthy` : 'Nothing failing'}
            </span>
          </div>
          <div className="mt-2 flex h-1.5 gap-0.5" aria-hidden>
            {[...services].sort(byUrgency).reverse().map((s) => (
              <span
                key={s.id}
                className={`flex-1 rounded-full ${s.status === 'active' ? 'bg-emerald-500' : s.status === 'degraded' ? 'bg-amber-500' : s.status === 'down' ? 'bg-red-500' : 'bg-gray-300'}`}
              />
            ))}
          </div>
        </div>

        <div className="flex items-center gap-4 text-sm text-muted-foreground">
          <span>CPU {percent(machine.cpuPercent)}</span>
          <span>Memory {memory(machine)}</span>
          <span className="flex-1">{machine.uptime24h !== null && `Uptime ${percent(machine.uptime24h, 1)}`}</span>
          <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
        </div>
      </Card>
    </Link>
  )
}

export default function FleetOverview() {
  const navigate = useNavigate()
  const { apps, loading, error, refresh } = useFleet()

  const machines = apps.filter((a) => a.kind === 'machine').sort((a, b) => a.name.localeCompare(b.name))
  const services = apps.filter((a) => a.kind !== 'machine')
  const sites = services.filter((a) => a.kind === 'site')
  const failing = services.filter((a) => !isHealthy(a)).sort(byUrgency)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Machines</h1>
          <p className="text-sm text-muted-foreground">
            {loading ? 'Loading...' : `${machines.length} machines, ${services.length - failing.length} of ${services.length} services healthy`}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={refresh}>
            <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Refresh
          </Button>
          <Button onClick={() => navigate('/register')} size="sm">Register App</Button>
        </div>
      </div>

      {error && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">{error}</p>}

      {failing.length > 0 && (
        <section className="rounded-xl border border-red-300 bg-red-50 p-4 text-red-900">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle className="h-4 w-4" />
            {failing.length === 1 ? '1 service needs attention' : `${failing.length} services need attention`}
          </h2>
          <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
            {failing.slice(0, 12).map((s) => (
              <li key={s.id}>
                <Link className="underline underline-offset-2 hover:no-underline" to={`/apps/${s.id}`}>{s.name}</Link>
                {s.kind === 'container' && ` on ${s.environment}`}
              </li>
            ))}
            {failing.length > 12 && <li>and {failing.length - 12} more</li>}
          </ul>
        </section>
      )}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-44" />)}
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {machines.map((m) => <MachineCard key={m.id} machine={m} services={servicesOf(apps, m.name)} />)}
        </div>
      )}

      {!loading && !error && machines.length === 0 && (
        <p className="py-16 text-center text-sm text-muted-foreground">No machines yet. Install Pulse on one and it will appear here.</p>
      )}

      {sites.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-semibold">Other sites</h2>
          <ul className="divide-y rounded-xl border">
            {sites.sort(byUrgency).map((s) => (
              <li key={s.id}>
                <Link to={`/apps/${s.id}`} className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-accent">
                  <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
                  <Badge variant={STATUS[s.status].variant}>{STATUS[s.status].label}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
