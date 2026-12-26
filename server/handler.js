import {standings,begin,publish,discard,cancelStart,expire} from './standings.js'
import {fields,checkEvent,checkId,checkTicket,nicknameFor,originFor,requireValue,rate,address,readRequest,
  jsonHandler,getSession} from './requests.js'
import {build} from './simulation.js'

async function handle(db,req,res) {
  const params = new URL(req.url,'http://localhost').searchParams
  if (req.method === 'GET') {
    requireValue(params.size === 1)
    return standings(db,checkEvent(params.get('event')))
  }
  requireValue(req.method === 'POST','Method not allowed',405)
  originFor(req)
  const request = await readRequest(req)
  const action = request?.action
  requireValue(['begin','publish','discard','cancel'].includes(action) && !params.size)
  await rate(db,'write',address(req),60)
  if (action === 'begin') {
    fields(request,['action','event'])
    const event = checkEvent(request.event)
    if (Math.random()<.02) await expire(db)
    return begin(db,event,await getSession(db,req,res),build)
  }
  if (action==='cancel') {
    fields(request,['action','id'])
    return cancelStart(db,checkId(request.id),await getSession(db,req))
  }
  fields(request,action==='publish' ? ['action','id','ticket','nickname'] : ['action','id','ticket'])
  const id = checkId(request.id)
  const ticket = checkTicket(request.ticket)
  const session = await getSession(db,req)
  requireValue(session,'Attempt expired',401)
  if (action==='discard') return discard(db,id,session,ticket)
  return publish(db,id,session,ticket,nicknameFor(request.nickname))
}

export const handler = db => jsonHandler(db,handle)
