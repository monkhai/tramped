import {Pool} from 'pg'
import {attachDatabasePool} from '@vercel/functions'

export function connection(url) {
  // Require certificate and host verification with Vercel's Neon URLs.
  return url?.replace(/([?&]sslmode=)require(?=&|$)/, '$1verify-full')
}

export function database(url = process.env.LEADERBOARD_DATABASE_URL) {
  if (!url) return null
  const pool = new Pool({connectionString:connection(url), max:4, idleTimeoutMillis:5000,
    connectionTimeoutMillis:8000, query_timeout:10000})
  pool.on('error', error => console.error('Leaderboard connection', error.code))
  if (process.env.VERCEL) attachDatabasePool(pool)
  return pool
}

export async function transaction(pool, run) {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const result = await run(client)
    await client.query('COMMIT')
    return result
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {})
    throw error
  } finally {
    client.release()
  }
}
