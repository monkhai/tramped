// The first two controls gate the animation. Only the last one changes
// the landing verdict. At 5 ms per tick, < 220 ms includes the old 215 ms.
export const entryControls = {
  time: {label: 'Time to contact', hint: 'Start below this time', min: 80, max: 400, step: 5, initial: 220},
  start: {label: 'Start angle', hint: 'From upright', min: 35, max: 100, step: 1, initial: 62},
  limit: {label: 'Landing limit', hint: 'At visible touchdown', min: 15, max: 35, step: 1, initial: 25}
}

// Three open backs on the first bounce and a double layout on the
// second. The layout stays held until the last part of the descent.
export const charges = {short: 77, center: 82, long: 88, layout: 57}
export const validEntrySetting = (key, value) => Object.hasOwn(entryControls, key) && Number.isInteger(value) &&
  value >= entryControls[key].min && value <= entryControls[key].max && value % entryControls[key].step === 0

export function entrySettings(params) {
  const sample = params.get('sample')
  const read = key => validEntrySetting(key, +params.get(key)) ? +params.get(key) : entryControls[key].initial
  return {sample: Object.hasOwn(charges, sample) ? sample : 'short', time: read('time'), start: read('start'), limit: read('limit')}
}

export function entryQuery({sample, time, start, limit}) {
  const settings = {time, start, limit}
  if (!Object.hasOwn(charges, sample) || Object.keys(settings).some(key => !validEntrySetting(key, settings[key])))
    throw RangeError('Invalid visible entry settings')
  return new URLSearchParams({sample, ...settings}).toString()
}

export function trialInput(game, sample) {
  const tick = Math.round(game.total / game.stepSize)
  if (!tick) game.press('Space')
  const layout = sample === 'layout'
  const begin = layout ? 403 : 31
  if (tick === begin) game.press('ArrowLeft')
  if (tick === begin + charges[sample]) {
    game.release('ArrowLeft')
    if (layout) game.press('KeyF')
  }
  if (layout && tick === 838) game.release('KeyF')
}
