// Exercise the distributed file and the optional local preview.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {mkdir, readFile, stat} from 'node:fs/promises'
import {spawn} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {once} from 'node:events'

const {chromium} = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright-core')
const url = new URL('../../dist/flight-poses/index.html', import.meta.url).href
const output = process.env.FLIGHT_SCREENSHOTS
if (output) await mkdir(output, {recursive:true})
const poses = ['Tuck','Pike','Straight','Twist','Takeoff']
const browser = await chromium.launch({
  executablePath:process.env.CHROMIUM_PATH,
  args:['--enable-unsafe-swiftshader','--ignore-gpu-blocklist'],
})
const errors = []
const redraw = page => page.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))

async function open(href, width, height, touch = false, fallback = false) {
  const page = await browser.newPage({
    viewport:{width,height}, hasTouch:touch, isMobile:touch, reducedMotion:'reduce',
  })
  page.setDefaultTimeout(20000)
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0,300)) })
  page.on('request', r => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== new URL(href).origin) {
      errors.push('External dependency ' + r.url())
    }
  })
  if (fallback) {
    await page.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext
      HTMLCanvasElement.prototype.getContext = function(type,...args) {
        return type === 'webgl2' ? null : get.call(this,type,...args)
      }
    })
  }
  await page.goto(href)
  await page.waitForSelector(fallback ? 'body[data-fallback] #still' : '#canvas')
  await redraw(page)
  return page
}

async function snap(page,name) {
  await page.mouse.move(1,1)
  await redraw(page)
  const overflow = await page.evaluate(() => [
    document.documentElement.scrollWidth - innerWidth,
    document.documentElement.scrollHeight - innerHeight,
  ])
  assert.ok(overflow.every(n => n <= 1), name + ' overflow ' + overflow)
  if (output) await page.screenshot({path:output + '/' + name + '.png'})
}

// Check the actual browser output. Re-upload the screenshot locally to a
// 2D canvas so the WebGL renderer can discard its drawing buffer normally.
async function sample(page, name, {fit = true, aspect, detail = false} = {}) {
  await page.waitForSelector('#canvas')
  await redraw(page)
  const rect = await page.locator('#canvas').boundingBox()
  const bytes = await page.screenshot({clip:rect})
  const stats = await page.evaluate(async ({encoded,silhouette}) => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + encoded
    await img.decode()
    const canvas = document.createElement('canvas')
    const width = canvas.width = 254
    const height = canvas.height = 220
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img,0,0,width,height)
    const data = ctx.getImageData(0,0,width,height).data
    const stage = document.getElementById('stage')
    const split = stage.classList.contains('split')
    const cut = split ? Math.round(parseFloat(stage.style.getPropertyValue('--line'))*width/stage.clientWidth) : width
    const fullRight = split ? cut-2 : width-1
    let ink = 0, orange = 0, navy = 0, edge = 0, mark = 0, detail = 0
    let left = width, right = -1, top = height, bottom = -1
    for (let i=0; i<data.length; i+=4) {
      const [r,g,b] = [data[i],data[i+1],data[i+2]]
      // Include pale socks in the outline by sampling the paper in the corner.
      const paper = silhouette ? Math.max(Math.abs(r-data[0]),Math.abs(g-data[1]),Math.abs(b-data[2])) < 8 :
        Math.min(r,g,b) > 211
      if (paper) continue
      ink++
      const x = i/4 % width, y = Math.floor(i/4/width)
      // Only the close-up may crop the figure at the top or bottom.
      if (split && Math.abs(x-cut) < 2) continue
      if (x > cut) {
        detail++
        if (x === width-1) edge++
      } else {
        if (!x || x === fullRight || !y || y === height-1) edge++
        left = Math.min(left,x)
        right = Math.max(right,x)
        top = Math.min(top,y)
        bottom = Math.max(bottom,y)
      }
      if (r > 140 && r-g > 73 && b < 85) orange++
      if (b > 35 && b-r > 14 && r < 66) navy++
      mark = (Math.imul(mark,31)+i+r)|0
    }
    // Undo the nonuniform resize when measuring the full figure.
    const span = (right-left+1)*img.width/width
    const rise = (bottom-top+1)*img.height/height
    return {ink, orange, navy, edge, mark, split, detail, aspect:span/rise}
  },{encoded:bytes.toString('base64'),silhouette:aspect !== undefined})
  const context = name + ' ' + JSON.stringify(stats)
  assert.ok(stats.ink > 430 && stats.ink < 54200, context)
  if (detail) assert.ok(stats.split && stats.detail > 500, context)
  if (fit) {
    assert.equal(stats.edge, 0, context)
    if (stats.split) {
      assert.ok(stats.detail > 3000, context)
      assert.ok(stats.ink - stats.detail > 650, context)
    }
    // The shins can hide the singlet head-on. Check both colours at home.
    if (aspect === undefined) assert.ok(stats.orange > 3 && stats.navy > 3, context)
    else assert.ok(Math.abs(stats.aspect/aspect - 1) < .2, context + ' expected aspect ' + aspect)
  }
  return stats.mark
}

async function save(page, button, extension, pose) {
  await page.click('summary')
  const [result] = await Promise.all([page.waitForEvent('download'),page.click('#'+button)])
  assert.equal(result.suggestedFilename(),'Tramped-' + pose + '.' + extension)
  const actual = await readFile(await result.path())
  const expected = await readFile(extension === 'blend' ?
    new URL(pose + '.blend',url) :
    new URL('../../design/renders/flight/' + pose.toLowerCase() + '.' + extension,import.meta.url))
  assert.ok(actual.equals(expected),'Different bytes in ' + pose + '.' + extension)
  await result.delete()
  return actual
}

// The study replaces the material after loading. Check what a regular
// glTF viewer gets from the download, including the baked vertex colours.
function modelSize(bytes, pose) {
  assert.equal(bytes.toString('ascii',0,4),'glTF',pose)
  assert.equal(bytes.readUInt32LE(4),2,pose)
  assert.equal(bytes.readUInt32LE(8),bytes.length,pose)
  assert.equal(bytes.toString('ascii',16,20),'JSON',pose)
  const doc = JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)))
  assert.ok(doc.extensionsUsed.includes('KHR_draco_mesh_compression'),pose)
  assert.ok(doc.extensionsUsed.includes('KHR_materials_unlit'),pose)
  assert.equal(doc.meshes.length,1,pose)
  const [mesh] = doc.meshes
  assert.equal(mesh.name,pose)
  assert.equal(mesh.primitives.length,1,pose)
  const [part] = mesh.primitives
  const draco = part.extensions?.KHR_draco_mesh_compression
  assert.ok(doc.bufferViews[draco?.bufferView]?.byteLength > 0,pose + ' Draco buffer')
  const position = doc.accessors[part.attributes.POSITION]
  const ids = new Set()
  for (const [name,type] of Object.entries({POSITION:'VEC3', NORMAL:'VEC3', COLOR_0:'VEC4'})) {
    const id = draco.attributes?.[name]
    const accessor = doc.accessors[part.attributes[name]]
    assert.ok(Number.isInteger(id) && id >= 0 && !ids.has(id),pose + ' Draco ' + name)
    ids.add(id)
    assert.equal(accessor?.type,type,pose + ' ' + name)
    assert.equal(accessor.count,position.count,pose + ' ' + name)
  }
  assert.ok(Number.isInteger(part.material),pose + ' material binding')
  const material = doc.materials?.[part.material]
  assert.equal(material?.doubleSided,true,pose)
  assert.equal(material.alphaMode ?? 'OPAQUE','OPAQUE',pose)
  assert.deepEqual(material.extensions?.KHR_materials_unlit,{},pose)
  const pbr = material.pbrMetallicRoughness
  assert.equal(pbr?.baseColorTexture,undefined,pose)
  assert.deepEqual(pbr?.baseColorFactor ?? [1,1,1,1],[1,1,1,1],pose)
  return position.max.map((n,i) => n-position.min[i])
}

async function rotate(page) {
  const area = await page.locator('#canvas').boundingBox()
  const initial = await page.textContent('#angle')
  await page.mouse.move(area.x+area.width*.44,area.y+area.height*.47)
  await page.mouse.down()
  await page.mouse.move(area.x+area.width*.72,area.y+area.height*.58,{steps:3})
  await page.mouse.up()
  await redraw(page)
  assert.notEqual(await page.textContent('#angle'),initial)
}

async function inspect() {
  const page = await open(url,1376,920)
  assert.equal(await page.getAttribute('body','data-mode'),'compare')
  assert.equal(await page.locator('.slot button:visible').count(),5)
  const marks = new Set()
  for (const [i,pose] of poses.entries()) {
    await page.keyboard.press(String(i+1))
    await page.waitForSelector('#canvas')
    await snap(page,pose.toLowerCase())
    const mark = await sample(page,pose)
    marks.add(mark)
    assert.equal(await page.locator('#stage.split').count(),Number(i>1))
    if (i === 2) {
      const stage = await page.locator('#stage').boundingBox()
      await page.mouse.click(stage.x+stage.width*0.18,stage.y+stage.height*0.81)
      assert.notEqual(await sample(page,'lower body',{fit:false,detail:true}),mark)
      // A fixed offset in pixels sends the detail camera off the toes
      // as the camera tilts. The selected region must survive the turn.
      await page.click('[data-angle="90"]')
      await redraw(page)
      await page.mouse.click(stage.x+stage.width*.18,stage.y+stage.height*.932)
      const feet = await sample(page,'feet',{fit:false,detail:true})
      for (let turn=0; turn<9; turn++) await page.keyboard.press('ArrowUp')
      assert.notEqual(await sample(page,'overhead',{fit:false,detail:true}),feet)
      for (let turn=0; turn<9; turn++) await page.keyboard.press('ArrowDown')
      assert.equal(await sample(page,'return to feet',{fit:false,detail:true}),feet)
      await page.click('#reset')
      assert.equal(await sample(page,'overview reset'),mark)
      const initial = page.viewportSize()
      await page.setViewportSize({width:3840,height:2880})
      await redraw(page)
      const pixels = await page.locator('#canvas').evaluate(canvas => canvas.width * canvas.height)
      assert.ok(pixels > 0 && pixels <= 4_000_000, 'Oversized drawing buffer ' + pixels)
      await page.setViewportSize(initial)
      assert.equal(await sample(page,'restored size'),mark)
    }
    const [x,y,z] = modelSize(await save(page,'file','glb',pose),pose)
    // Orthographic profile and front project the mesh onto XY and ZY.
    for (const [angle,span] of [[0,x],[90,z]]) {
      await page.click('[data-angle="' + angle + '"]')
      const view = pose + ' ' + angle + '°'
      marks.add(await sample(page,view,{aspect:span/y}))
      assert.equal(await page.textContent('#angle'),angle + '°',view)
      assert.equal(await page.textContent('#scale'),'100%',view)
    }
    await page.click('[data-view=studio]')
    await page.waitForSelector('#still')
    await page.click('#in')
    await page.waitForFunction(() => document.querySelector('#scale').textContent === '140%')
    await save(page,'photo','webp',pose)
    await page.click('[data-view=model]')
  }
  assert.equal(marks.size,poses.length*3)
  await page.keyboard.press('2')
  await page.waitForSelector('#canvas')
  const before = await sample(page,'pike')
  await rotate(page)
  assert.notEqual(await sample(page,'rotated'),before)
  await page.click('#reset')
  await page.click('[data-angle="90"]')
  await redraw(page)
  assert.equal(await page.textContent('#angle'),'90°')
  await page.click('[data-angle="0"]')
  await snap(page,'profile')
  await page.click('[data-angle="-90"]')
  await snap(page,'rear')
  await page.click('#reset')
  await page.click('#in')
  await snap(page,'zoom')
  await page.click('#out')
  await page.click('#turn')
  await page.waitForFunction(() => document.querySelector('#angle').textContent !== '28°')
  await page.click('#turn')
  await page.click('#reset')
  await page.click('[data-view=compare]')
  await page.waitForSelector('#canvas')
  await snap(page,'lineup')
  await rotate(page)
  await snap(page,'tilt')
  assert.equal(await page.getAttribute('body','data-mode'),'compare')
  const angle = await page.textContent('#angle')
  await page.click('.slot:nth-child(3) div')
  await page.waitForSelector('#stage.split')
  assert.equal(await page.textContent('#angle'),angle)
  assert.equal(await page.textContent('#shapes [aria-pressed=true]'),'Straight')
  await page.click('[data-view=compare]')
  await page.click('.slot:nth-child(4) button')
  assert.equal(await page.textContent('#shapes [aria-pressed=true]'),'Twist')
  await page.close()
  console.log('Five distinct uncropped silhouettes, orbit, zoom, playback, selection and ten downloads passed')
}


async function layouts(address) {
  const page = await open(address+'#pike',390,844,true)
  for (const [width,height] of [[390,844],[820,1032],[800,380],[320,568],[1024,720]]) {
    await page.setViewportSize({width,height})
    await page.tap('#shapes button:nth-child(2)')
    await page.waitForSelector('#canvas')
    await snap(page,'solo'+width)
    await page.tap('[data-view=compare]')
    await page.waitForSelector('#canvas')
    await snap(page,'all'+width)
    await page.tap('.slot:last-child div')
    assert.equal(await page.textContent('#shapes [aria-pressed=true]'),'Takeoff')
    await page.tap('#reset')
    await page.waitForSelector('#canvas')
    await snap(page,'reach'+width)
  }
  await page.close()
  const flat = await open(url+'#pike',390,844,true,true)
  await flat.tap('#shapes button:last-child')
  await flat.waitForFunction(() => document.querySelector('#still').naturalHeight > 400)
  await snap(flat,'fallback')
  await flat.tap('[data-view=compare]')
  assert.equal(await flat.locator('.slot img:visible').count(), 5)
  await flat.tap('.slot:nth-child(2) div')
  assert.equal(await flat.getAttribute('body','data-mode'),'studio')
  assert.equal(await flat.textContent('#shapes [aria-pressed=true]'),'Pike')
  await flat.close()
  console.log('Preview, touch layouts, file without WebGL and studio fallback passed')
}

async function scenes(address) {
  const page = await open(address+'#all',1280,900)
  assert.equal(await page.getAttribute('body','data-mode'),'compare')
  let count = 0
  for (const [i, pose] of poses.entries()) {
    const name = pose + '.blend'
    const source = await stat(new URL(name, url)).catch(() => null)
    const head = await fetch(address+name,{method:'HEAD'})
    await page.keyboard.press(String(i+1))
    await page.waitForSelector('#canvas')
    await page.click('summary')
    await redraw(page)
    assert.equal(await page.isVisible('#blend'),!!source?.isFile())
    if (i === 1) await snap(page,'menu')
    await page.keyboard.press('Escape')
    if (!source?.isFile()) {
      assert.equal(head.status,404)
      continue
    }
    assert.equal(head.status,200)
    assert.equal(Number(head.headers.get('content-length')), source.size)
    await save(page,'blend','blend',pose)
    count++
  }
  await page.close()
  console.log('Optional scene links and ' + count + ' Blender downloads checked')
}

const server = spawn(process.execPath, [fileURLToPath(new URL('build.mjs',import.meta.url)), '--serve-only'],
  {env:{...process.env,PORT:'0'}, stdio:['ignore','pipe','inherit']})
try {
  const address = await Promise.race([
    once(server.stdout,'data').then(([data]) => data.toString().trim()),
    once(server,'exit').then(() => {throw new Error('Local preview did not start')}),
  ])
  assert.match(address,/^http:\/\/127\.0\.0\.1:\d+\/$/)
  assert.equal((await fetch(address+'unexpected')).status,404)
  assert.equal((await fetch(address,{method:'POST'})).status,404)
  await inspect()
  await layouts(address)
  await scenes(address)
  assert.deepEqual(errors, [])
} catch (error) {
  if (errors.length) console.error(errors.slice(0,3))
  throw error
} finally {
  server.kill()
  await browser.close()
}
