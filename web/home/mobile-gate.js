// Detect mobile browsers from device and pointer signals rather than viewport
// width, so narrow desktop windows stay playable while phones and tablets see
// the mobile screen.
export function detectMobileBrowser({
  userAgent = '',
  userAgentData = null,
  platform = '',
  maxTouchPoints = 0,
  coarsePointer = false,
  noHover = false
} = {}) {
  if (/iPhone|iPod|iPad/i.test(userAgent)) {
    return {mobile: true, platform: 'ios'}
  }
  if ((platform === 'MacIntel' || /Macintosh/i.test(userAgent)) && maxTouchPoints > 1) {
    return {mobile: true, platform: 'ios'}
  }
  if (/Android/i.test(userAgent)) {
    return {mobile: true, platform: 'android'}
  }
  if (userAgentData?.mobile === true || /Mobile|IEMobile|Opera Mini|BlackBerry|webOS/i.test(userAgent)) {
    return {mobile: true, platform: 'other'}
  }
  if (coarsePointer && noHover) {
    return {mobile: true, platform: 'other'}
  }
  return {mobile: false, platform: 'desktop'}
}

export function detectCurrentMobileBrowser(win = globalThis) {
  const nav = win?.navigator ?? {}
  const match = typeof win?.matchMedia === 'function'
    ? query => win.matchMedia(query).matches
    : () => false
  return detectMobileBrowser({
    userAgent: nav.userAgent ?? '',
    userAgentData: nav.userAgentData ?? null,
    platform: nav.platform ?? '',
    maxTouchPoints: nav.maxTouchPoints ?? 0,
    coarsePointer: match('(pointer: coarse)'),
    noHover: match('(hover: none)')
  })
}

export function isMobileBrowser(win = globalThis) {
  return detectCurrentMobileBrowser(win).mobile
}

export function safeDownloadUrl(raw) {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' ? parsed.href : null
  } catch {
    return null
  }
}

function downloadLabel(platform, href) {
  let host = ''
  try { host = new URL(href).hostname.toLowerCase() } catch { /* ignore */ }
  if (platform === 'ios') {
    if (host === 'apps.apple.com' || host === 'itunes.apple.com') return 'Download on the App Store'
    if (host === 'testflight.apple.com') return 'Download on TestFlight'
    return 'Download for iPhone'
  }
  if (platform === 'android') {
    if (host === 'play.google.com') return 'Get it on Google Play'
    return 'Download for Android'
  }
  return 'Download the app'
}

export function mobileGateContent(platform, {iosUrl = '', androidUrl = ''} = {}) {
  const iosHref = safeDownloadUrl(iosUrl)
  const androidHref = safeDownloadUrl(androidUrl)
  const href = platform === 'ios' ? iosHref : platform === 'android' ? androidHref : null

  if (href) {
    return {
      comingSoon: false,
      eyebrow: 'Mobile browser',
      heading: 'Get the app',
      body: 'Tramped isn’t playable in a mobile browser. Download the app to play on your phone.',
      ctaLabel: downloadLabel(platform, href),
      ctaHref: href,
      desktopTitle: null,
      desktopNote: 'Also playable on desktop browsers'
    }
  }

  return {
    comingSoon: true,
    eyebrow: 'Mobile browser',
    heading: 'Coming soon',
    body: 'Tramped isn’t playable in a mobile browser yet. The mobile app is on the way.',
    ctaLabel: null,
    ctaHref: null,
    desktopTitle: 'Play now on desktop',
    desktopNote: 'Open this page on a computer for Trampoline and Double Mini.'
  }
}
