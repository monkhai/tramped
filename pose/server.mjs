import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32 } from 'node:zlib'
import { names, valid } from './poses.js'

const ids = Object.keys(names)
const project = fileURLToPath(new URL('../', import.meta.url))
const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex')

// Verify the canvas export's dimensions and chunk boundaries before replacing
// a previous render. No image bytes need to be decompressed on the server.
function validTurnaround(png) {
  if (png.length < 33 || !png.subarray(0, 8).equals(pngSignature)) return false
  let hasPixels = false
  for (let pos = 8; pos + 12 <= png.length;) {
    const size = png.readUInt32BE(pos)
    const end = pos + 8 + size
    if (end + 4 > png.length || crc32(png.subarray(pos + 4, end)) !== png.readUInt32BE(end)) return false
    const type = png.toString('latin1', pos + 4, pos + 8)
    if (pos === 8) {
      if (type !== 'IHDR' || size !== 13 || png.readUInt32BE(16) !== 1774 || png.readUInt32BE(20) !== 887) return false
    } else if (type === 'IHDR') return false
    if (type === 'IDAT' && size > 0) hasPixels = true
    if (type === 'IEND') return hasPixels && size === 0 && end + 4 === png.length
    pos = end + 4
  }
  return false
}

async function loadPoses(folder) {
  const saved = {}
  for (const name of ids) {
    try {
      const pose = JSON.parse(await readFile(join(folder, name + '.json'), 'utf8'))
      if (valid(pose)) saved[name] = pose
    } catch (error) {
      // One missing or damaged pose should not prevent editing the other two.
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error
    }
  }
  return saved
}

export function createStudioServer(root = project) {
  const folder = join(root, 'design', 'poses')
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
        const html = await readFile(join(root, 'pose-studio.html'))
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        return res.end(html)
      }
      if (req.method === 'GET' && req.url === '/api/poses') {
        return json(200, await loadPoses(folder))
      }

      const name = ids.find(id => req.url === '/api/poses/' + id)
      const render = req.url === '/api/turnaround'
      if (!render && !name) return json(404, { error: 'Unknown path' })
      if (req.method !== 'PUT') return json(405, { error: 'Use PUT to save' })
      if (req.headers.origin !== 'http://' + host) return json(403, { error: 'Unexpected origin' })
      const mime = render ? 'image/png' : 'application/json'
      if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== mime) {
        return json(415, { error: 'Expected ' + mime })
      }

      const maxBytes = render ? 7 * 1024 * 1024 : 8192
      let bytes = 0
      const chunks = []
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        bytes += chunk.length
        if (bytes > maxBytes) {
          res.setHeader('Connection', 'close')
          return json(413, { error: 'File exceeds size limit' })
        }
        chunks.push(chunk)
      }
      let contents = Buffer.concat(chunks)
      if (render) {
        if (!validTurnaround(contents)) return json(400, { error: 'Expected a 1774 × 887 PNG' })
      } else {
        const pose = JSON.parse(contents.toString('utf8'))
        if (!valid(pose)) return json(400, { error: 'Invalid pose angles' })
        contents = JSON.stringify(pose, null, 2) + '\n'
      }

      // Replace the previous version only after the complete file is on disk.
      const destination = render ? join(root, 'design', 'renders') : folder
      const filename = render ? 'athlete.png' : name + '.json'
      await mkdir(destination, { recursive: true })
      const temp = join(destination, '.' + randomUUID() + '.tmp')
      await writeFile(temp, contents, { flag: 'wx' })
      await rename(temp, join(destination, filename))
      return json(200, { ok: true })
    } catch (error) {
      if (error instanceof SyntaxError) return json(400, { error: 'Invalid JSON' })
      console.error(error)
      return json(500, { error: 'Could not access studio files' })
    }
  })
}

if (import.meta.main) {
  const server = createStudioServer()
  server.listen(Number(process.env.PORT ?? 5274), '127.0.0.1', () => {
    console.log('Pose Studio at http://127.0.0.1:' + server.address().port + '/')
  })
}
