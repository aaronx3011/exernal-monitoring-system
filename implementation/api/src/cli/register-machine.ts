/**
 * Registers a machine and prints its API key once, on stdout.
 *   node dist/cli/register-machine.js <machine-name> <admin-email>
 * Running it again for the same machine revokes the old key and issues a new one.
 */
import * as crypto from 'crypto';
import { Client } from 'pg';

async function main() {
  const [name, email] = process.argv.slice(2);
  if (!name || !email || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name)) {
    throw new Error('Usage: register-machine <machine-name> <admin-email>');
  }

  const db = new Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 5432),
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_DATABASE,
  });
  await db.connect();
  try {
    await db.query('BEGIN');
    const user = await db.query(`SELECT org_id FROM users WHERE email = $1 AND role = 'admin'`, [email]);
    if (user.rowCount !== 1) throw new Error('No admin with that email');
    const orgId = user.rows[0].org_id;

    const found = await db.query(`SELECT id FROM applications WHERE org_id = $1 AND base_url = $2`, [orgId, `machine://${name}`]);
    const id = found.rowCount
      ? found.rows[0].id
      : (
          await db.query(
            `INSERT INTO applications (org_id, name, base_url, health_path, network_type, environment, tags, status)
             VALUES ($1, $2, $3, '/', 'private', $2, '{machine}', 'unknown') RETURNING id`,
            [orgId, name, `machine://${name}`],
          )
        ).rows[0].id;

    await db.query(`UPDATE api_keys SET revoked_at = now() WHERE application_id = $1 AND revoked_at IS NULL`, [id]);
    // Hex only: the key is split on "_", which base64url can also produce.
    const prefix = crypto.randomBytes(4).toString('hex');
    const key = `mk_${prefix}_${crypto.randomBytes(32).toString('hex')}`;
    const hash = crypto.createHash('sha256').update(key).digest('hex');
    await db.query(
      `INSERT INTO api_keys (application_id, key_hash, prefix, scopes, label) VALUES ($1, $2, $3, '{}', 'pulse')`,
      [id, hash, prefix],
    );
    await db.query(
      `INSERT INTO audit_log (actor, action, target_type, target_id, metadata) VALUES ('cli', 'machine.registered', 'application', $1, $2)`,
      [id, JSON.stringify({ name })],
    );
    await db.query('COMMIT');
    process.stdout.write(key + '\n');
  } finally {
    await db.end();
  }
}

main().catch((e) => {
  process.stderr.write(`${e.message}\n`);
  process.exit(1);
});
