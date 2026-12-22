import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ArrowLeft, Box, Globe, HeartPulse, RefreshCw, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { byUrgency, FleetApp, healthDetail, isHealthy, memory, percent, servicesOf, STATUS, useFleet } from '@/lib/fleet'

const SOURCE = {
  endpoint: { icon: Globe, label: 'Endpoint' },
  docker: { icon: HeartPulse, label: 'Docker health check' },
  running: { icon: Box, label: 'Docker status' },
}

function ServiceRow({ app }: { app: FleetApp }) {
  const source = SOURCE[app.healthSource]
  const Icon = source.icon
  // The last reading of a stopped container is not its current usage.
  const stopped = app.status === 'down' && app.healthSource !== 'endpoint'
  return (
    <li>
      <Link
        to={`/apps/${app.id}`}
        className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1.5fr)_5.5rem_3.5rem_4rem_4.5rem]"
      >
        <span className="font-medium [overflow-wrap:anywhere]">{app.name}</span>
        <span className="col-span-2 row-start-2 min-w-0 text-muted-foreground lg:col-span-1 lg:row-start-auto">
          <span className="flex items-center gap-1.5">
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="truncate" title={app.healthUrl ?? source.label}>
              {app.healthUrl ? app.healthUrl.replace(/^https?:\/\//, '') : source.label}
            </span>
          </span>
          <span className={`block truncate text-xs ${isHealthy(app) ? '' : 'text-red-700'}`}>{healthDetail(app)}</span>
        </span>
        <span className="col-start-2 row-start-1 justify-self-end lg:col-start-auto lg:row-start-auto lg:justify-self-start">
          <Badge variant={STATUS[app.status].variant}>{STATUS[app.status].label}</Badge>
        </span>
        <span className="hidden text-right tabular-nums lg:block">{stopped ? '-' : percent(app.cpuPercent, 1)}</span>
        <span className="hidden text-right tabular-nums lg:block">{stopped ? '-' : memory(app)}</span>
        <span className="hidden text-right tabular-nums lg:block">{percent(app.uptime24h, 1)}</span>
      </Link>
    </li>
  )
}

function ServiceList({ title, apps, empty }: { title: string; apps: FleetApp[]; empty: string }) {
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">{title} <span className="font-normal text-muted-foreground">{apps.length}</span></h2>
      {apps.length === 0 ? (
        <p className="rounded-xl border border-dashed px-4 py-5 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <div className="rounded-xl border">
          <div className="hidden grid-cols-[minmax(0,1.5fr)_minmax(0,1.5fr)_5.5rem_3.5rem_4rem_4.5rem] gap-x-4 border-b px-4 py-2 text-xs text-muted-foreground lg:grid" aria-hidden>
            <span>Service</span><span>Checked by</span><span>Status</span>
            <span className="text-right">CPU</span><span className="text-right">Memory</span><span className="text-right">24h uptime</span>
          </div>
          <ul className="divide-y">{apps.map((a) => <ServiceRow key={a.id} app={a} />)}</ul>
        </div>
      )}
    </section>
  )
}

export default function MachineDetail() {
  const { name = '' } = useParams<{ name: string }>()
  const { apps, loading, error, refresh } = useFleet()
  const [search, setSearch] = useState('')

  const machine = apps.find((a) => a.kind === 'machine' && a.name === name)
  const all = servicesOf(apps, name).sort(byUrgency)
  const q = search.trim().toLowerCase()
  const shown = q ? all.filter((a) => `${a.name} ${a.healthUrl ?? ''}`.toLowerCase().includes(q)) : all
  const healthyCount = all.filter(isHealthy).length

  const back = (
    <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
      <ArrowLeft className="h-4 w-4" /> Machines
    </Link>
  )

  if (loading) return <div className="space-y-6">{back}<Skeleton className="h-10 w-64" /><Skeleton className="h-72" /></div>
  if (!machine) {
    return (
      <div className="space-y-6">
        {back}
        <p role="alert" className="text-sm">{error ?? `There is no machine called ${name}.`}</p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {back}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-bold tracking-tight">
            {machine.name}
            <Badge variant={STATUS[machine.status].variant}>{isHealthy(machine) ? 'Online' : STATUS[machine.status].label}</Badge>
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {healthyCount} of {all.length} services healthy. CPU {percent(machine.cpuPercent)}, memory {memory(machine)}{machine.uptime24h !== null && `, up ${percent(machine.uptime24h, 1)} of the last 24 hours`}.{' '}
            <Link to={`/apps/${machine.id}`} className="underline underline-offset-2 hover:text-foreground">Machine charts</Link>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" aria-hidden />
            <Input aria-label="Search services" placeholder="Search services" value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 w-52 pl-8" />
          </div>
          <Button variant="outline" size="sm" onClick={refresh}><RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Refresh</Button>
        </div>
      </div>

      {error && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800">{error}</p>}
      {!isHealthy(machine) && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          This machine stopped reporting. Services checked by an endpoint are still up to date; the others are unknown.
        </p>
      )}

      <ServiceList title="Not healthy" apps={shown.filter((a) => !isHealthy(a))} empty={q ? 'No match.' : 'Every service on this machine is healthy.'} />
      <ServiceList title="Healthy" apps={shown.filter(isHealthy)} empty={q ? 'No match.' : 'No healthy services.'} />
    </div>
  )
}
