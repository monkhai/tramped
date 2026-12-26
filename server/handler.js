import {standings,startWeb,publish,discard,cancelStart} from './standings.js'
import {fields,checkEvent,checkId,checkTicket,nicknameFor,originFor,requireValue,rate,address,readRequest,
  jsonHandler,getSession,guestCookie,tokenHash} from './requests.js'
import {build} from './build.js'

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
  // Cached pages can still request a 25-second reservation. Current Web
  // clients go directly to /api/ranked with the event instead.
  if (action === 'begin') {
    fields(request,['action','event'])
    const event = checkEvent(request.event)
    const {id,cookie} = await startWeb(db,event,tokenHash(req),address(req),build,{reserve:true})
    if (cookie) res.setHeader('Set-Cookie',guestCookie(req,cookie))
    return {id,event}
  }
  await rate(db,'write',address(req),60)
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
