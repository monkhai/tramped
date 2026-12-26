import {arenas} from '../arenas/catalog.js'

// The deployed site and local preview publish only these files.
export const homeFiles = [
  'home.css', 'return.css',
  ...['tramped.svg', 'mark.svg', 'favicon.svg', 'orbit.svg', 'track.svg',
    'tuck.webp', 'entry.webp', 'tuck-female.webp', 'entry-female.webp',
    'trampoline.svg', 'double-mini.svg', 'settings.svg'].map(name => 'assets/' + name)
]

// Share the offline iOS stills. Only the selected background and the
// independent athlete layer are needed when Settings opens.
export const previews = arenas.flatMap(({id}) => ['trampoline','dmt'].flatMap(sport =>
  ['portrait','landscape','athlete','female'].map(view => id + '-' + sport + '-' + view + '.webp')))

export const games = {
  'trampoline.html': 'trampoline',
  'dmt/index.html': 'dmt',
  'dmt/touch.html': 'dmt'
}

export const siteFiles = ['index.html', ...homeFiles, ...previews.map(name => 'arenas/' + name),
  ...Object.keys(games), 'turntable.html']

// Only esbuild's content-addressed files can be cached across releases.
export const gameAsset = /^[a-z-]+-[A-Z0-9]{8}\.(js|png|webp|bin)$/

// Standalone games have no enclosing site. Replace only their header brand
// in the hosted copy, leaving controls, IDs and bundled game code untouched.
export function hostedGame(page, route) {
  const event = route === 'trampoline.html' ? 'trampoline'
    : 'mini'
  const brand = /<div class="brand"[^>]*>[^\n]*?<\/div>/
  if (!brand.test(page) || !page.includes('</style>')) {
    throw Error('Missing game header in ' + route)
  }
  const home = `<a class="games-link ${event}" href="/" aria-label="Back to games" title="Back to games">
    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M15 5 8 12l7 7"/></svg>
    <picture>
      <source media="(max-width: 380px)" srcset="/assets/mark.svg">
      <img alt="Tramped" src="/assets/tramped.svg" draggable="false">
    </picture>
    ${event === 'trampoline' ? '' : '<span>Double Mini</span>'}
  </a>`
  return page.replace(brand, home).replace('</style>', `</style>
<link rel="stylesheet" href="/return.css">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">`)
}
