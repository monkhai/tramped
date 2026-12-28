import test from 'node:test'
import assert from 'node:assert/strict'
import {arenaById,gym} from '../arenas/catalog.js'
import {roomLibrary} from './rooms.js'

test('opening a gym needs no competition geometry and a ready room mounts synchronously',async()=>{
  const calls=[]
  const loader=part=>async type=>{
    calls.push(part+' '+type)
    if(type!=='gym')throw Error('unavailable stadium')
    return part
  }
  const rooms=roomLibrary(loader('wall'),loader('storage'))
  await rooms.prepareRoom(gym)
  assert.equal(rooms.prepareRoom(gym),undefined)
  assert.deepEqual(rooms.images,{gym:'wall',gear:'storage',seats:{}})
  assert.deepEqual(calls,['wall gym','storage gym'])
})

test('two selections share one transfer and the room becomes available as a pair',async()=>{
  let finish,count=0
  const rooms=roomLibrary(async type=>{count++;return type},()=>new Promise(ok=>{finish=ok}))
  const first=rooms.prepareRoom(arenaById('birmingham-2023'))
  const second=rooms.prepareRoom(arenaById('sofia-2022'))
  assert.equal(first,second)
  await Promise.resolve()
  assert.equal(count,1)
  assert.deepEqual(rooms.images,{seats:{}})
  finish('chairs')
  await first
  assert.deepEqual(rooms.images,{bowl:'bowl',seats:{bowl:'chairs'}})
})

test('a failed switch leaves the previous interior intact and can be retried',async()=>{
  let attempt=0
  const rooms=roomLibrary(async type=>type+' photo',async type=>{
    if(type==='timber'&&++attempt===1)throw Error('missing seats')
    return type+' geometry'
  })
  const tokyo=arenaById('tokyo-2019')
  await rooms.prepareRoom(arenaById('st-petersburg-2018'))
  await assert.rejects(rooms.prepareRoom(tokyo),/missing seats/)
  assert.deepEqual(rooms.images,{drape:'drape photo',seats:{drape:'drape geometry'}})
  await rooms.prepareRoom(tokyo)
  assert.equal(rooms.images.seats.timber,'timber geometry')
  assert.equal(rooms.images.timber,'timber photo')
  assert.equal(attempt,2)
})

test('the crowd is lazy, shared by all events and retried with the first hall',async()=>{
  const calls=[]
  const rooms=roomLibrary(async kind=>kind,async kind=>kind+' rails',async()=>{
    calls.push('crowd')
    if(calls.length===1)throw Error('missing sheet')
    return 'portraits'
  })
  await rooms.load('gym')
  assert.equal(calls.length,0)
  await assert.rejects(rooms.load('timber'),/missing sheet/)
  assert.deepEqual(rooms.images,{seats:{},gym:'gym',gear:'gym rails'})
  await Promise.all(['timber','bowl','drape'].map(rooms.load))
  assert.equal(calls.length,2)
  assert.equal(rooms.images.gallery,'portraits')
  assert.equal(rooms.images.seats.drape,'drape rails')
})

test('only the 2018 panorama requests a mural and a failed print never publishes a half-built room',async()=>{
  let attempts=0
  const rooms=roomLibrary(async type=>type,async()=>true,async()=>true,async()=>{
    if(++attempts===1)throw Error('missing print')
    return 'skyline'
  })
  for(const id of ['st-petersburg-2012','tokyo-2019'])await rooms.prepareRoom(arenaById(id))
  assert.equal(attempts,0)
  const entry=arenaById('st-petersburg-2018')
  await assert.rejects(rooms.prepareRoom(entry),/missing print/)
  assert.equal(rooms.images.drape,undefined)
  assert.equal(rooms.images.skyline,undefined)
  await rooms.prepareRoom(entry)
  assert.equal(rooms.images.skyline,'skyline')
  assert.equal(rooms.prepareRoom(entry),undefined)
  assert.equal(attempts,2)
})
