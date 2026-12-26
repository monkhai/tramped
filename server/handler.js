import {challenge, authenticate} from './accounts.js'
import {standings,status,begin,publish,expire} from './standings.js'
import {fields,checkEvent,checkId,originFor,requireValue,rate,address,readRequest,jsonHandler,
  getSession,newToken,hash} from './requests.js'
import {randomBytes} from 'node:crypto'
import {build} from './simulation.js'

async function handle(db,req,res) {
  const params = new URL(req.url,'http://localhost').searchParams
  if (req.method === 'GET') {
    requireValue(params.size === 1)
    const session = await getSession(db,req)
    if (params.has('event')) return standings(db,checkEvent(params.get('event')),session)
    requireValue(session,'Sign in to view this result',401)
    return status(db,checkId(params.get('run')),session)
  }
  requireValue(req.method === 'POST','Method not allowed',405)
  const origin = originFor(req)
  const request = await readRequest(req)
  requireValue(request && typeof request.action === 'string' && !params.size)
  const {action} = request
  const ip = address(req)
  const auth = ['register','signin','verify'].includes(action)
  requireValue(auth || ['begin','publish','signout'].includes(action))
  await rate(db,auth?'auth':'write',ip,auth?30:60)
  const session = await getSession(db,req,action==='begin'||action==='signin'||action==='register' ? res : null)
  requireValue(session,'Session expired',401)
  switch (action) {
    case 'begin':
      fields(request,['action','event'])
      if (Math.random()<.02) await expire(db)
      return begin(db,checkEvent(request.event),session,build)
    case 'publish':
      fields(request,['action','id'])
      return publish(db,checkId(request.id),session)
    case 'register': case 'signin':
      return challenge(db,session,request,origin)
    case 'verify': {
      fields(request,['action','response'])
      const value = randomBytes(32).toString('base64url')
      const signedIn = await authenticate(db,session,request.response,origin,hash(value))
      newToken(req,res,value)
      return signedIn
    }
    case 'signout':
      fields(request,['action'])
      await db.query('DELETE FROM sessions WHERE id=$1',[session.id])
      newToken(req,res,'')
      return {}
  }
}

export const handler = db => jsonHandler(db,handle)
