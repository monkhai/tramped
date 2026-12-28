import {createHash} from 'node:crypto'
import {leaderboardEnabled} from './leaderboard-flag.js'

export class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}
export function requireValue(condition, message = 'Invalid request', status = 400) {
  if (!condition) throw new RequestError(status,message)
}
export function fields(object, keys) {
  requireValue(object && typeof object === 'object' && !Array.isArray(object)
    && Object.keys(object).length === keys.length && keys.every(key => Object.hasOwn(object,key)))
}
export function checkId(id) {
  requireValue(typeof id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id))
  return id
}
export function checkTicket(ticket) {
  requireValue(typeof ticket === 'string' && /^[\w-]{43}$/.test(ticket))
  return ticket
}
export function checkEvent(event) {
  requireValue(event === 'trampoline' || event === 'dmt')
  return event
}
export const hash = value => createHash('sha256').update(value).digest()

export function nicknameFor(name) {
  requireValue(typeof name === 'string')
  const nickname = name.normalize('NFKC').trim()
  requireValue(/^[\p{L}\p{N}_-]{2,16}$/u.test(nickname),
    'Use 2–16 letters, numbers, underscores or dashes.')
  return nickname
}

export function appTokenHash(req) {
  const token = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization || '')
  return token ? hash(token[1]) : null
}

export function originFor(req) {
  const host = req.headers.host
  requireValue(typeof host === 'string' && /^[a-z0-9.-]+(:[0-9]+)?$/i.test(host))
  const local = !process.env.VERCEL && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)
  const origin = (local ? 'http://' : 'https://') + host
  requireValue(req.headers.origin === origin &&
    (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin'), 'Invalid origin',403)
  return origin
}

const cookieName = req => !process.env.VERCEL && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host)
  ? 'tramped_local' : '__Host-tramped'

function cookie(req,value,suffix='',remember=false) {
  const name = cookieName(req)+suffix
  // Cover leap years. Postgres enforces the exact twelve-month cutoff.
  return name+'='+value+'; Path=/; HttpOnly; SameSite=Strict'+(name.startsWith('__Host-') ? '; Secure' : '')+
    (remember ? '; Max-Age=31622400' : '')
}

function readCookie(req,suffix='') {
  const name = cookieName(req) + suffix + '='
  const token = req.headers.cookie?.split(/;\s*/).find(c => c.startsWith(name))?.slice(name.length)
  return token && /^[\w-]{43}$/.test(token) ? token : null
}

export function tokenHash(req) {
  const secret = readCookie(req)
  return secret ? hash(secret) : null
}

export const browserSecret = req => readCookie(req,'-player')
export const rememberPlayer = req => cookie(req,browserSecret(req),'-player',true)

// Mint both secrets on the first handshake, independently. The player
// cookie remains temporary until a verified post actually claims a name.
export function startCookies(req,start) {
  const headers = []
  if (start.cookie) headers.push(cookie(req,start.cookie))
  if (start.playerCookie) headers.push(cookie(req,start.playerCookie,'-player',start.remember))
  return headers
}

export async function getSession(db, req) {
  const token = tokenHash(req)
  const browser = browserSecret(req)
  if (!token || !browser) return null
  const {rows} = await db.query(`SELECT id FROM sessions WHERE token_hash=$1 AND expires_at>now()
    AND installation_id IS NULL AND browser_hash=$2`,[token,hash(browser)])
  return rows[0] ?? null
}

export async function rate(db, action, subject, limit) {
  const {rows} = await db.query(`INSERT INTO rate_limits(subject) VALUES ($1)
    ON CONFLICT (minute,subject) DO UPDATE SET hits=rate_limits.hits+1 RETURNING hits`,
    [hash(action + '/' + subject)])
  requireValue(rows[0].hits <= limit, 'Too many requests. Try again in a minute.',429)
}

export function address(req) {
  return process.env.VERCEL ? req.headers['x-vercel-forwarded-for'] || req.headers['x-real-ip'] || 'edge'
    : req.socket.remoteAddress
}

const maxBody = 16384
export async function readRequest(req) {
  requireValue(req.headers['content-type']?.split(';')[0] === 'application/json','Expected JSON',415)
  requireValue(!req.headers['content-length'] || Number(req.headers['content-length'])<=maxBody,'Request too large',413)
  if (req.body !== undefined) {
    requireValue(Buffer.byteLength(JSON.stringify(req.body))<=maxBody,'Request too large',413)
    return req.body
  }
  const chunks = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    requireValue(bytes<=maxBody,'Request too large',413)
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString()) }
  catch { throw new RequestError(400,'Invalid JSON') }
}

export function jsonHandler(db,handle,enabled = leaderboardEnabled) {
  return async (req,res) => {
    res.setHeader('Content-Type','application/json; charset=utf-8')
    res.setHeader('Cache-Control','private, no-store')
    res.setHeader('X-Content-Type-Options','nosniff')
    try {
      requireValue(await enabled(),'Not found',404)
      requireValue(db,'Ranked play is offline. Free play is still available.',503)
      const start = performance.now()
      const data = await handle(db,req,res)
      res.setHeader('Server-Timing','leaderboard;dur='+(performance.now()-start).toFixed(1))
      res.end(JSON.stringify(data))
    } catch (error) {
      const known = error instanceof RequestError
      if (!known) console.error('Leaderboard request',error.code || error.name)
      res.statusCode = known ? error.status : 503
      res.end(JSON.stringify({error:known ? error.message : 'Leaderboard unavailable. Try again shortly.'}))
    }
  }
}
