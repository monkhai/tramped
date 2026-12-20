import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { names, valid } from '../pose/poses.js'
import { validClip } from './clips.js'
import { ids } from './motion.js'

const project = fileURLToPath(new URL('../', import.meta.url))
const api = '/api/transitions'
// Allow a full pose at each of the 181 sample points, including fractional angles.
const maxBytes = 384 * 1024

async function load(folder, allowed, check) {
  const saved = {}
  for (const id of allowed) {
    try {
      const data = JSON.parse(await readFile(join(folder, id + '.json'), 'utf8'))
      if (check(data, id)) saved[id] = data
    } catch (error) {
      // Each missing or malformed file falls back to its own starting values.
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error
    }
  }
  return saved
}

async function save(folder, id, clip) {
  await mkdir(folder, { recursive: true })
  const temp = join(folder, '.' + randomUUID() + '.tmp')
  try {
    await writeFile(temp, JSON.stringify(clip, null, 2) + '\n', { flag: 'wx' })
    await rename(temp, join(folder, id + '.json'))
  } catch (error) {
    if (error.code !== 'EEXIST') await unlink(temp).catch(() => {})
    throw error
  }
}

export function createTransitionServer(root = project) {
  const poses = join(root, 'design', 'poses')
  const transitions = join(root, 'design', 'transitions')
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    function json(code, data) {
      res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify(data))
    }

    const port = req.socket.localPort
    const host = '127.0.0.1' + (port === 80 ? '' : ':' + port)
    if (req.headers.host !== host) return json(403, { error: 'Unexpected host' })
    try {
      if (req.method === 'GET' && req.url === '/') {
        const html = await readFile(join(root, 'transition-studio.html'))
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        return res.end(html)
      }
      if (req.method === 'GET' && req.url === api) {
        return json(200, {
          poses: await load(poses, Object.keys(names), valid),
          clips: await load(transitions, ids, validClip)
        })
      }

      const id = ids.find(name => req.url === api + '/' + name)
      if (!id) return json(404, { error: 'Unknown path' })
      if (req.method !== 'PUT') return json(405, { error: 'Use PUT to save' })
      if (req.headers.origin !== 'http://' + host) return json(403, { error: 'Unexpected origin' })
      if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
        return json(415, { error: 'Expected application/json' })
      }

      const chunks = []
      let bytes = 0
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        bytes += chunk.length
        if (bytes > maxBytes) {
          res.setHeader('Connection', 'close')
          return json(413, { error: 'File exceeds size limit' })
        }
        chunks.push(chunk)
      }
      const clip = JSON.parse(Buffer.concat(chunks).toString('utf8'))
      if (!validClip(clip, id)) return json(400, { error: 'Invalid transition' })
      await save(transitions, id, clip)
      return json(200, { ok: true })
    } catch (error) {
      if (error instanceof SyntaxError) return json(400, { error: 'Invalid JSON' })
      console.error(error)
      return json(500, { error: 'Could not access studio files' })
    }
  })
}

if (import.meta.main) {
  const server = createTransitionServer()
  server.listen(Number(process.env.PORT ?? 5275), '127.0.0.1', () => {
    console.log('Transition Studio at http://127.0.0.1:' + server.address().port + '/')
  })
}
