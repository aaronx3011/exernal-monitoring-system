import { ContainerDto } from './dto/container-snapshot.dto';

export type AppStatus = 'active' | 'degraded' | 'down' | 'unknown';

/** Containers younger than this are not registered, so deploy leftovers never become apps. */
export const MIN_AGE_S = 120;

export function statusOf(c: Pick<ContainerDto, 'state' | 'health'>): AppStatus {
  if (c.state === 'paused') return 'degraded';
  if (c.state !== 'running') return 'down';
  return c.health === 'unhealthy' ? 'degraded' : 'active';
}

/** Only running containers are discovered. Once registered, stopping one shows it as down. */
export function shouldRegister(c: Pick<ContainerDto, 'state' | 'created'>, nowS: number): boolean {
  return c.state === 'running' && nowS - c.created >= MIN_AGE_S;
}

/** Machines and containers are reported by Pulse; only real web addresses can be probed. */
export function isProbeable(baseUrl: string): boolean {
  return /^https?:\/\//i.test(baseUrl);
}
