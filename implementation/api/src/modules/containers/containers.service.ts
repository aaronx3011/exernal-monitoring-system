import { BadRequestException, Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, Like, Repository } from 'typeorm';
import Redis from 'ioredis';
import { REDIS_PROVIDER } from '../redis/redis.module';
import { Application } from '../storage/entities/application.entity';
import { AuditLog } from '../storage/entities/audit-log.entity';
import { ContainerDto } from './dto/container-snapshot.dto';
import { shouldRegister, statusOf } from './container-status';

const SWEEP_MS = 30_000;
const STALE_MS = 120_000;
const RETENTION_DAYS = 14;
const RETENTION_EVERY_MS = 6 * 3600_000;

type Sample = { appId: string; name: string; value: number };

@Injectable()
export class ContainersService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ContainersService.name);
  private readonly startedAt = Date.now();
  private timers: NodeJS.Timeout[] = [];

  constructor(
    @InjectRepository(Application) private readonly apps: Repository<Application>,
    @InjectRepository(AuditLog) private readonly audit: Repository<AuditLog>,
    @InjectDataSource('timescale') private readonly metricsDb: DataSource,
    @Inject(REDIS_PROVIDER) private readonly redis: Redis,
  ) {}

  onModuleInit() {
    const run = (job: () => Promise<void>, name: string) => () =>
      job().catch((e) => this.logger.error(`${name} failed: ${e.message}`));
    this.timers = [
      setInterval(run(() => this.sweep(), 'Machine check'), SWEEP_MS),
      setInterval(run(() => this.prune(), 'Metric cleanup'), RETENTION_EVERY_MS),
    ];
  }

  onModuleDestroy() {
    this.timers.forEach(clearInterval);
  }

  async ingest(machine: Application, containers: ContainerDto[]) {
    if (!machine.baseUrl.startsWith('machine://')) {
      throw new BadRequestException('This key does not belong to a machine');
    }

    const known = new Map((await this.childrenOf(machine)).map((a) => [a.name, a]));
    const nowS = Date.now() / 1000;
    const samples: Sample[] = [];
    const seen = new Set<string>();
    const info = this.redis.pipeline();

    for (const c of containers) {
      seen.add(c.name);
      const status = statusOf(c);
      let app = known.get(c.name);

      if (!app) {
        if (!shouldRegister(c, nowS)) continue;
        app = await this.apps.save(
          this.apps.create({
            name: c.name,
            baseUrl: `docker://${machine.name}/${c.name}`,
            healthPath: '/',
            networkType: 'private',
            environment: machine.name,
            owner: this.ownerTag(machine),
            tags: ['container'],
            orgId: machine.orgId,
            status,
          }),
        );
        this.logger.log(`Discovered container ${machine.name}/${c.name}`);
      } else {
        await this.setStatus(app, status, c.status_text);
      }

      samples.push({ appId: app.id, name: 'probe_up', value: status === 'down' ? 0 : 1 });
      if (c.cpu_percent !== undefined) samples.push({ appId: app.id, name: 'container_cpu_percent', value: c.cpu_percent });
      if (c.memory_mb !== undefined) samples.push({ appId: app.id, name: 'container_memory_mb', value: c.memory_mb });
      info.set(`container:info:${app.id}`, JSON.stringify({ image: c.image, statusText: c.status_text }));
    }

    for (const [name, app] of known) {
      if (seen.has(name)) continue;
      await this.setStatus(app, 'down', 'Container no longer exists');
      samples.push({ appId: app.id, name: 'probe_up', value: 0 });
      info.set(`container:info:${app.id}`, JSON.stringify({ image: '', statusText: 'Removed' }));
    }

    await Promise.all([this.store(samples), info.exec()]);
    return { accepted: containers.length };
  }

  /** Records machine uptime, and flags machines that stopped reporting. */
  async sweep() {
    // Reports could not arrive while this service was down, so wait for them first.
    if (Date.now() - this.startedAt < STALE_MS) return;

    const machines = await this.apps.find({ where: { baseUrl: Like('machine://%') } });
    const samples: Sample[] = [];

    for (const machine of machines) {
      const last = await this.redis.get(`last_heartbeat:${machine.id}`);
      if (!last) continue; // registered, but Pulse is not installed yet
      const alive = Date.now() - new Date(last).getTime() < STALE_MS;
      samples.push({ appId: machine.id, name: 'probe_up', value: alive ? 1 : 0 });
      if (alive) continue;

      await this.setStatus(machine, 'down', 'No report from Pulse');
      for (const child of await this.childrenOf(machine)) {
        await this.setStatus(child, 'unknown', 'Machine is not reporting');
      }
    }
    await this.store(samples);
  }

  async overview(orgId: string) {
    const apps = await this.apps.find({ where: { orgId }, order: { name: 'ASC' } });
    if (apps.length === 0) return [];
    const ids = apps.map((a) => a.id);

    const [uptime, latest, infos] = await Promise.all([
      this.metricsDb.query(
        `SELECT application_id AS id,
                100 * avg(value) FILTER (WHERE time >= now() - interval '5 minutes') AS u5,
                100 * avg(value) FILTER (WHERE time >= now() - interval '30 minutes') AS u30,
                100 * avg(value) AS u24
         FROM metrics
         WHERE metric_name = 'probe_up' AND time >= now() - interval '24 hours' AND application_id = ANY($1)
         GROUP BY application_id`,
        [ids],
      ),
      this.metricsDb.query(
        `SELECT DISTINCT ON (application_id, metric_name) application_id AS id, metric_name AS name, value
         FROM metrics
         WHERE time >= now() - interval '3 minutes' AND application_id = ANY($1)
           AND metric_name IN ('cpu_usage_percent', 'memory_usage_percent', 'container_cpu_percent', 'container_memory_mb')
         ORDER BY application_id, metric_name, time DESC`,
        [ids],
      ),
      this.redis.mget(ids.map((id) => `container:info:${id}`)),
    ]);

    const up = new Map<string, any>(uptime.map((r: any) => [r.id, r]));
    const now = new Map<string, number>(latest.map((r: any) => [`${r.id}:${r.name}`, r.value]));
    const pick = (id: string, name: string) => now.get(`${id}:${name}`) ?? null;

    return apps.map((a, i) => {
      const info = infos[i] ? JSON.parse(infos[i] as string) : null;
      const u = up.get(a.id);
      return {
        id: a.id,
        name: a.name,
        baseUrl: a.baseUrl,
        kind: a.baseUrl.startsWith('machine://') ? 'machine' : a.baseUrl.startsWith('docker://') ? 'container' : 'site',
        environment: a.environment,
        tags: a.tags,
        status: a.status,
        createdAt: a.createdAt,
        uptime5m: u?.u5 ?? null,
        uptime30m: u?.u30 ?? null,
        uptime24h: u?.u24 ?? null,
        cpuPercent: pick(a.id, 'cpu_usage_percent') ?? pick(a.id, 'container_cpu_percent'),
        memoryPercent: pick(a.id, 'memory_usage_percent'),
        memoryMb: pick(a.id, 'container_memory_mb'),
        image: info?.image || null,
        statusText: info?.statusText || null,
      };
    });
  }

  /** Container samples only; everything else keeps its full history. */
  async prune() {
    const children = await this.apps.find({ select: ['id'], where: { baseUrl: Like('docker://%') } });
    if (children.length === 0) return;
    await this.metricsDb.query(
      `DELETE FROM metrics WHERE time < now() - make_interval(days => $1) AND application_id = ANY($2)`,
      [RETENTION_DAYS, children.map((c) => c.id)],
    );
  }

  private ownerTag(machine: Application) {
    return `pulse:${machine.id}`;
  }

  private childrenOf(machine: Application) {
    return this.apps.find({ where: { orgId: machine.orgId, owner: this.ownerTag(machine) } });
  }

  private async setStatus(app: Application, status: string, reason: string) {
    if (app.status === status) return;
    const oldState = app.status;
    await this.apps.update(app.id, { status });
    app.status = status;
    await this.audit.save({
      actor: 'pulse',
      action: `container.state_change.${status}`,
      targetType: 'application',
      targetId: app.id,
      metadata: { name: app.name, machine: app.environment, oldState, newState: status, reason },
    });
  }

  private async store(samples: Sample[]) {
    if (samples.length === 0) return;
    await this.metricsDb.query(
      `INSERT INTO metrics (time, application_id, metric_name, value)
       SELECT now(), * FROM unnest($1::uuid[], $2::text[], $3::float8[])`,
      [samples.map((s) => s.appId), samples.map((s) => s.name), samples.map((s) => s.value)],
    );
  }
}
