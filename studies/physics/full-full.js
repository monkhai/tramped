// Full in, full out in puck. All values are available on the Free Play
// sliders. The first fourteen bounces build height at the selected jump power.
export const settings = Object.freeze({ speed: 1, jump: 1.40, flip: 1.48, twist: 1.60 })
export const jumpNumber = 15

// In ticks from takeoff at 120 Hz. The third tap lands during braking,
// so the first 360° finishes before the next pair accelerates.
const taps = [0, 19, 97, 113]

function hold(s, key, down) {
  if (down) s.press(key)
  else s.release(key)
}

export function fullFull(s) {
  if (s.phase === 'ready' && !s.count) s.press('Space')
  if (s.phase === 'bed' && s.count === jumpNumber - 1) {
    hold(s, 'ArrowLeft', s.t < .36)
    hold(s, 'KeyS', s.t > .40)
  }
  if (s.phase !== 'air' || s.count !== jumpNumber) return
  s.release('Space')
  const frame = Math.round(s.t * 120)
  hold(s, 'ArrowUp', taps.some(t => frame >= t && frame < t + 8))
  // Releasing during the second twist opens the athlete at the end
  // of the turn, without entering a tight tuck on the way down.
  hold(s, 'KeyS', s.twist < 1.65)
}
