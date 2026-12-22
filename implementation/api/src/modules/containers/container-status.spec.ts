import { endpointOk, healthSource, isProbeable, shouldRegister, statusOf } from './container-status';

describe('container status', () => {
  it.each([
    ['running', 'healthy', 'active'],
    ['running', 'none', 'active'],
    ['running', 'starting', 'active'],
    ['running', 'unhealthy', 'degraded'],
    ['paused', 'none', 'degraded'],
    ['restarting', 'none', 'down'],
    ['exited', 'none', 'down'],
    ['dead', 'none', 'down'],
  ] as const)('%s/%s is %s', (state, health, expected) => {
    expect(statusOf({ state, health })).toBe(expected);
  });

  it('registers only running containers that are not brand new', () => {
    expect(shouldRegister({ state: 'running', created: 0 }, 1000)).toBe(true);
    expect(shouldRegister({ state: 'running', created: 950 }, 1000)).toBe(false);
    expect(shouldRegister({ state: 'exited', created: 0 }, 1000)).toBe(false);
  });

  it('accepts success and redirects from an endpoint, nothing else', () => {
    expect([200, 204, 302, 399].every(endpointOk)).toBe(true);
    expect([101, 400, 401, 404, 500, 502].some(endpointOk)).toBe(false);
  });

  it('prefers the endpoint, then Docker, then just running', () => {
    expect(healthSource('https://a.example', 'unhealthy')).toBe('endpoint');
    expect(healthSource(null, 'healthy')).toBe('docker');
    expect(healthSource(null, 'none')).toBe('running');
    expect(healthSource(null)).toBe('running');
  });

  it('never probes machines or containers', () => {
    expect(isProbeable('https://example.com')).toBe(true);
    expect(isProbeable('docker://prod/web')).toBe(false);
    expect(isProbeable('machine://prod')).toBe(false);
  });
});
