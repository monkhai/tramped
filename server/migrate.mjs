import {readdir, readFile} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import {database, transaction} from './db.js'

const directory = new URL('./migrations/', import.meta.url)
export async function migrate(pool, role) {
  if (role && !/^[a-z][a-z0-9_]{0,62}$/.test(role)) throw Error('Invalid API role')
  await transaction(pool, async db => {
    await db.query('SELECT pg_advisory_xact_lock(1236718)')
    await db.query('CREATE TABLE IF NOT EXISTS leaderboard_migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())')
    for (const name of (await readdir(directory)).filter(name => name.endsWith('.sql')).sort()) {
      const applied = await db.query('SELECT 1 FROM leaderboard_migrations WHERE name=$1', [name])
      if (applied.rowCount) continue
      await db.query(await readFile(new URL(name, directory), 'utf8'))
      await db.query('INSERT INTO leaderboard_migrations (name) VALUES ($1)', [name])
    }
    if (role) {
      await db.query(`GRANT USAGE ON SCHEMA public TO ${role};
        GRANT SELECT ON boards,active_bests TO ${role};
        GRANT SELECT, INSERT, UPDATE(counter) ON app_installations TO ${role};
        GRANT SELECT, INSERT, DELETE ON app_challenges TO ${role};
        GRANT SELECT, INSERT, UPDATE, DELETE ON sessions,rate_limits,runs TO ${role};
        GRANT SELECT, INSERT, UPDATE(expires_at), DELETE ON nickname_claims TO ${role};
        GRANT SELECT, INSERT, UPDATE ON leaderboard_bests TO ${role}`)
    }
  })
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const url = process.env.LEADERBOARD_ADMIN_URL
  if (!url) throw Error('Provide LEADERBOARD_ADMIN_URL for the target database')
  const pool = database(url)
  try {
    await migrate(pool, process.env.LEADERBOARD_API_ROLE)
    console.log('Leaderboard migrations are up to date.')
  } finally { await pool.end() }
}
