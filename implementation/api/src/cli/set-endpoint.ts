/**
 * Sets the address used as a service's health check.
 *   node dist/cli/set-endpoint.js <machine>/<container> <url>
 */
import { Client } from 'pg';
import { validateTargetUrl } from '../common/middleware/ssrf-protection.middleware';

async function main() {
  const [service, url] = process.argv.slice(2);
  if (!service || !url) throw new Error('Usage: set-endpoint <machine>/<container> <url>');
  validateTargetUrl(url);

  const db = new Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
  });
  await db.connect();
  try {
    const r = await db.query(`UPDATE applications SET health_url = $1 WHERE base_url = $2`, [url, `docker://${service}`]);
    if (r.rowCount !== 1) throw new Error(`${service}: expected one service, matched ${r.rowCount}`);
    process.stdout.write(`${service} -> ${url}\n`);
  } finally {
    await db.end();
  }
}

main().catch((e) => {
  process.stderr.write(`${e.message}\n`);
  process.exit(1);
});
