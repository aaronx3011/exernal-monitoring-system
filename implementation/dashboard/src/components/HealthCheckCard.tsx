import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import api from '@/lib/api'

/** Chooses what decides if a container is healthy: an address, or Docker. */
export function HealthCheckCard({ appId, healthUrl, onSaved }: { appId: string; healthUrl: string | null; onSaved: () => void }) {
  const [url, setUrl] = useState(healthUrl ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const save = async (value: string | null) => {
    setSaving(true)
    setError(null)
    try {
      await api.patch(`/fleet/${appId}/health-url`, { url: value })
      onSaved()
    } catch (err: any) {
      const message = err.response?.data?.message
      setError(Array.isArray(message) ? message.join(', ') : message || 'Could not save the address')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Health check</CardTitle>
        <CardDescription>
          {healthUrl ? 'This address decides if the service is healthy. It is checked every minute.' : 'Docker decides if the service is healthy. Add its public address to check that instead.'}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); save(url.trim()) }}>
          <Label htmlFor="health-url">Address</Label>
          <Input id="health-url" type="url" required placeholder="https://app.example.com/healthz" value={url} onChange={(e) => setUrl(e.target.value)} />
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex gap-2">
            <Button size="sm" type="submit" disabled={saving || url.trim() === (healthUrl ?? '')}>{saving ? 'Checking...' : 'Save address'}</Button>
            {healthUrl && <Button size="sm" type="button" variant="outline" disabled={saving} onClick={() => save(null)}>Use Docker instead</Button>}
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
