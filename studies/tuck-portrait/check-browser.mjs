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
async function sample(page, name, fit = true) {
  await page.waitForSelector('#canvas')
  await redraw(page)
  const rect = await page.locator('#canvas').boundingBox()
  const bytes = await page.screenshot({clip:rect})
  const stats = await page.evaluate(async encoded => {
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
    let ink = 0, orange = 0, navy = 0, edge = 0, mark = 0, detail = 0
    for (let i=0; i<data.length; i+=4) {
      const [r,g,b] = [data[i],data[i+1],data[i+2]]
      if (Math.min(r,g,b) > 211) continue
      ink++
      const x = i/4 % width, y = Math.floor(i/4/width)
      // Only the close-up may crop the figure at the top or bottom.
      if (split && Math.abs(x-cut) < 2) continue
      if (x > cut) detail++
      if (!x || x === width-1 || (x < cut && (!y || y === height-1))) edge++
      if (r > 140 && r-g > 73 && b < 85) orange++
      if (b > 35 && b-r > 14 && r < 66) navy++
      mark = (Math.imul(mark,31)+i+r)|0
    }
    return {ink, orange, navy, edge, mark, split, detail}
  },bytes.toString('base64'))
  const context = name + ' ' + JSON.stringify(stats)
  assert.ok(stats.ink > 430 && stats.ink < 54200, context)
  if (fit) {
    assert.equal(stats.edge, 0, context)
    if (stats.split) {
      assert.ok(stats.detail > 3000, context)
      assert.ok(stats.ink - stats.detail > 650, context)
    }
    assert.ok(stats.orange > 3 && stats.navy > 3, context)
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
      assert.notEqual(await sample(page,'lower body',false),mark)
      await page.click('#reset')
      assert.equal(await sample(page,'overview reset'),mark)
    }
    await save(page,'file','glb',pose)
    await page.click('[data-view=studio]')
    await page.waitForSelector('#still')
    await page.click('#in')
    await page.waitForFunction(() => document.querySelector('#scale').textContent === '140%')
    await save(page,'photo','webp',pose)
    await page.click('[data-view=model]')
  }
  assert.equal(marks.size,poses.length)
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
