export const title = event => event === 'dmt' ? 'Double Mini' : 'Trampoline'
export const startLabel = event => event === 'dmt' ? 'Start pass' : 'Start routine'
export const score = value => (value/100).toFixed(2)

export function rankedSocket(event) {
  const url = new URL('/api/ranked',location.href)
  url.protocol = location.protocol==='https:' ? 'wss:' : 'ws:'
  url.searchParams.set('event',event)
  return new WebSocket(url)
}

async function api(path,body) {
  const timeout = new AbortController()
  const timer = setTimeout(() => timeout.abort(),15000)
  try {
    const response = await fetch('/api/leaderboard'+path,{
      method:body?'POST':'GET',keepalive:['discard','cancel'].includes(body?.action),signal:timeout.signal,credentials:'same-origin',cache:'no-store',
      headers:body ? {'Content-Type':'application/json'} : {},body:JSON.stringify(body)
    })
    const data = await response.json()
    if (!response.ok) throw Object.assign(Error(data.error),{status:response.status})
    return data
  } catch (error) {
    if (error.status) throw error
    throw Error('Connection lost. Try again when you’re online.')
  } finally { clearTimeout(timer) }
}
export const request = (action,values) => api('',{action,...values})
export const board = event => api('?event='+encodeURIComponent(event))
