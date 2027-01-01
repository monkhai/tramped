const paths = {
  cube:'M12 2 3 7v10l9 5 9-5V7L12 2ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
  picture:'M5 3h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2V5q0-2 2-2ZM3 17l6-6 4 4 3-3 5 5M16 7a1 1 0 1 1-2 0 1 1 0 1 1 2 0Z',
  compare:'M4 3h6v8H3V4q0-1 1-1Zm-1 11h7v7H4q-1 0-1-1Zm11-11h6q1 0 1 1v16q0 1-1 1h-6Z',
  download:'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
  chevron:'m6 9 6 6 6-6',
  expand:'M6 18 18 6M7 6h11v11',
  layers:'M2 7l10-5 10 5-10 5Zm0 5 10 5 10-5M2 17l10 5 10-5',
  play:'m8 5 11 7-11 7Z',
  pause:'M7 5h3v14H7zM14 5h3v14h-3z',
  minus:'M5 12h14',
  plus:'M5 12h14M12 5v14',
  reset:'M3 4v6h6M3.3 10a9 9 0 1 1 .7 6',
}

export function drawIcons() {
  for (const icon of document.querySelectorAll('[data-icon]')) {
    const key = icon.dataset.icon
    const fill = key === 'play' || key === 'pause'
    icon.setAttribute('aria-hidden','true')
    icon.innerHTML = `<svg viewBox="0 0 24 24" fill="${fill?'currentColor':'none'}" stroke="currentColor"
      stroke-width="${fill?1:1.7}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`
  }
}
