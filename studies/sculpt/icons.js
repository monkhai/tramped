// A small set of common 24 px line icons. The button supplies the name.
const paths={
  cube:'M12 2 3 7v10l9 5 9-5V7z M3 7l9 5 9-5 M12 12v10',
  columns:'M4 4h16q1 0 1 1v14q0 1-1 1H4q-1 0-1-1V5q0-1 1-1 M12 4v16',
  layers:'M9 6H5q-2 0-2 2v11q0 2 2 2h11q2 0 2-2v-4 M9 3h10q2 0 2 2v10H9z',
  grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  help:'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0 M9 9a3 3 0 1 1 4 2.8Q12 12 12 14 M12 17h.01',
  expand:'M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6',
  shrink:'M9 3v6H3 M21 9h-6V3 M15 21v-6h6 M3 15h6v6',
  picture:'M4 4h16q1 0 1 1v14q0 1-1 1H4q-1 0-1-1V5q0-1 1-1 M3 17l6-6 4 4 3-3 5 5 M15 8h1',
  rotate:'M8 15h5l-3-3 M13 15l-3 3 M8 15C0 14-1 7 12 7c11 0 13 6 5 8',
  minus:'M5 12h14',plus:'M5 12h14 M12 5v14',chevron:'M6 9l6 6 6-6',
  back:'M5 5v14 M18 5 8 12l10 7z',next:'M19 5v14 M6 5l10 7-10 7z',
  play:'M7 4.3v15.4Q7 21 8.1 20.3L20 13q1.6-1 0-2L8.1 3.7Q7 3 7 4.3Z',
  pause:'M6 4h4v16H6z M14 4h4v16h-4z',
  loop:'M3 11V9a3 3 0 0 1 3-3h14 M17 3l3 3-3 3 M21 13v2a3 3 0 0 1-3 3H4 M7 21l-3-3 3-3',
  lock:'M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3',
  close:'M6 6l12 12 M18 6 6 18'
}
export function icon(el,name){
  el.dataset.icon=name
  const fill=name==='play'||name==='pause'?'currentColor':'none'
  el.querySelector('svg')?.remove()
  el.insertAdjacentHTML('afterbegin','<svg aria-hidden="true" viewBox="0 0 24 24" fill="'+fill+
    '" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="1.8"><path d="'+paths[name]+'"/></svg>')
}
