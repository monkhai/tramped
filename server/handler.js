import {standings,publish,discard} from './standings.js'
import {fields,checkEvent,checkId,checkTicket,nicknameFor,originFor,requireValue,rate,address,readRequest,
  jsonHandler,getSession,rememberPlayer} from './requests.js'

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
  requireValue(['publish','discard'].includes(action) && !params.size)
  await rate(db,'write',address(req),60)
  fields(request,action==='publish' ? ['action','id','ticket','nickname'] : ['action','id','ticket'])
  const id = checkId(request.id)
  const ticket = checkTicket(request.ticket)
  const session = await getSession(db,req)
  requireValue(session,'Attempt expired',401)
  if (action==='discard') return discard(db,id,session,ticket)
  const receipt = await publish(db,id,session,ticket,nicknameFor(request.nickname))
  // Reissue even when retrying an identical post after a lost response.
  res.setHeader('Set-Cookie',rememberPlayer(req))
  return receipt
}

export const handler = (db,enabled) => jsonHandler(db,handle,enabled)
