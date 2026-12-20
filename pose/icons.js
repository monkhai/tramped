const paths={
  undo:'M8 4 3 9l5 5M3 9h10a7 7 0 0 1 7 7v3',
  redo:'M16 4l5 5-5 5m5-5H11a7 7 0 0 0-7 7v3',
  reset:'M3 4v6h6m-6 0a9 9 0 1 1 1 7',
  folder:'M3 19V5q0-1 1-1h5l2 3h8q1 0 1 1v3M3 19l3-8h16l-3 8H3z',
  out:'M12 3v12M7 10l5 5 5-5M4 15v4q0 1 1 1h14q1 0 1-1v-4',
  fit:'M8 4H4v4M16 4h4v4M20 16v4h-4M4 16v4h4',
  plus:'M5 12h14M12 5v14',minus:'M5 12h14',
  bones:'M9 6a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM21 11a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM11 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM8.8 7.2l6.4 2.6m.4 3-5.2 4.4',
  save:'M5 3h11l5 5v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a2 2 0 0 1 2-2zm2 0v6h9V3m0 18v-7H8v7',
  spine:'M15 2c-10 7 5 12-5 20M10 4l6 2m-7 3 6-1m-4 5 6-2m-5 6 5 1',
  leg:'M5 3 3 7l10 6-3 7h9l-4-3 4-7L9 2M13 13l2-2',
  arm:'M3 14 7 5l5-2 2 3-4 2-.5 5c6-5 12-1 11 5-4 4-13 4-18 0z',
  orbit:'M7 7C-1 9 0 16 11 16h5m-3-3 3 3-3 3M18 15c6-2 5-7-3-8M12 5v6',
  drag:'M12 2v20M2 12h20M8 6l4-4 4 4m0 12-4 4-4-4M6 8l-4 4 4 4m12 0 4-4-4-4',
  tuck:'M9 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM6 9q-1 6 4 9l6-9 2 10h3M7 9l4 4 6-1',
  pike:'M13 5a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm-4 4-6 8h18v-3M9 9l9 6',
  straight:'M14 4a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm-2 4v13h3M8 15l1-7h6l1 7'
}
export function icon(id,size=17){
  return '<svg width="'+size+'" height="'+size+'" fill="none" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="'+paths[id]+'"/></svg>'
}
