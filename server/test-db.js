import {randomUUID} from 'node:crypto'
import {Pool} from 'pg'
import {connection} from './db.js'
import {migrate} from './migrate.mjs'

// Each test owns a fresh schema. Never default tests to the deployed URL.
export async function testDatabase() {
  const connectionString = connection(process.env.LEADERBOARD_TEST_URL)
  if (!connectionString) throw Error('Set LEADERBOARD_TEST_URL to a disposable Postgres database.')
  const schema = 'test_'+randomUUID().replaceAll('-','')
  const db = new Pool({connectionString,options:'-c search_path='+schema})
  await db.query('CREATE SCHEMA '+schema)
  async function close() {
    try { await db.query('DROP SCHEMA '+schema+' CASCADE') }
    finally { await db.end() }
  }
  try {
    await migrate(db)
    return {db,close}
  } catch (error) {
    await close()
    throw error
  }
}
