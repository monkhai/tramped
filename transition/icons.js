import {icon as shared} from '../pose/icons.js'
const paths={
  curve:'M2 5h4c6 0 6 14 12 14h4M2 3v4M22 17v4',
  takeoff:'M7 2v8l5 2 5-2V2M12 12v5m-1 0-1 5m3-5 1 5M10 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
  keyboard:'M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1ZM6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15.5h8',
  swap:'M3 8h18l-4-4M21 16H3l4 4',arrow:'M3 12h18l-6-6m6 6-6 6',
  down:'m6 9 6 6 6-6',onion:'M16 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM12 5.7a7 7 0 1 1 0 12.6',
  prevKey:'M4 5v14M8 12l6-6 6 6-6 6z',nextKey:'M20 5v14M16 12l-6-6-6 6 6 6z',
  prev:'M6 5v14m12-13-8 6 8 6z',next:'M18 5v14M6 6l8 6-8 6z',
  play:'M7 4 20 12 7 20z',pause:'M6 5h3v14H6zM15 5h3v14h-3z',
  loop:'m14 3 4 4-4 4m4-4H7a5 5 0 0 0-5 5m8 9-4-4 4-4m-4 4h11a5 5 0 0 0 5-5',
  copy:'M8 8h12v13H8zM4 16V3h11',paste:'M9 5H5v16h14V5h-4M9 3h6v4H9ZM9 12h6m-6 4h4',
  bake:'M3 5v14M21 5v14M6 12l6-6 6 6-6 6z',
  add:'M2 12 12 2l10 10-10 10zM9 12h6m-3-3v6',remove:'M2 12 12 2l10 10-10 10zM9 12h6',diamond:'M2 12 12 2l10 10-10 10z'
}
export function icon(name,size=name==='down'?14:17){
  if(!Object.hasOwn(paths,name))return shared(name,size)
  const fill=['play','pause','diamond'].includes(name)?'currentColor':'none'
  return '<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" stroke="currentColor" fill="'+fill+'" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[name]+'"/></svg>'
}
