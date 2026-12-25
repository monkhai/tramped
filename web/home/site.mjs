import {arenas} from '../arenas/catalog.js'

// The deployed site and local preview publish only these files.
export const homeFiles = [
  'home.css', 'return.css',
  ...['tramped.svg', 'mark.svg', 'favicon.svg', 'orbit.svg', 'track.svg',
    'tuck.webp', 'entry.webp', 'tuck-female.webp', 'entry-female.webp',
    'trampoline.svg', 'double-mini.svg', 'vault.svg', 'vault.webp', 'vault-female.webp', 'settings.svg'].map(name => 'assets/' + name)
]

// Vault shares Double Mini's airborne gymnast and has its own room views.
// All other stills come from the offline iOS arena browser.
export const previews = arenas.flatMap(({id}) => ['trampoline','dmt','vault'].flatMap(sport => {
  const views = sport === 'vault' ? ['portrait','landscape'] : ['portrait','landscape','athlete','female']
  return views.map(view => id + '-' + sport + '-' + view + '.webp')
}))
export const previewSource = name => new URL((name.includes('-vault-') ? 'arenas/' :
  '../../mobile/modules/arena/ios/ArenaPreviews/') + name, import.meta.url)

export const games = {
  'trampoline.html': '../index.html',
  'dmt/index.html': '../dmt/index.html',
  'dmt/touch.html': '../dmt/index.html',
  'vault/index.html': '../vault/index.html'
}

export const siteFiles = ['index.html', ...homeFiles, ...previews.map(name => 'arenas/' + name),
  ...Object.keys(games), 'turntable.html']

// Standalone games have no enclosing site. Replace only their header brand
// in the hosted copy, leaving controls, IDs and bundled game code untouched.
export function hostedGame(page, route) {
  const event = route === 'trampoline.html' ? 'trampoline'
    : route === 'vault/index.html' ? 'vault' : 'mini'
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
    ${event === 'trampoline' ? '' : event === 'vault' ? '<span>Vault</span>' : '<span>Double Mini</span>'}
  </a>`
  return page.replace(brand, home).replace('</style>', `</style>
<link rel="stylesheet" href="/return.css">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">`)
}
