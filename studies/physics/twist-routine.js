// Replay through Flight.advance's fixed-step input hook. The times below are
// fractions of each flight, so short Up taps stay distinct at any display rate.
export const runSeconds = 18.8

const taps = {
  2: [.25],        // Half turn, then spot the opposite side of the gym.
  4: [.10, .29],   // Link the second half while the first is still turning.
  5: [.265],       // S brings the legs into puck before the first degree.
  6: [.42],        // From pike, open completely before the turn begins.
  8: [.02],        // Hold S through the twist, then finish the flip in tuck.
  9: [.04]
}
// Let the last two jumps reach the saved pose before pressing Up.
// These times in seconds follow the takeoff clips, independent of airtime.
const foldedTap = { 10: .50, 11: .64 }
const shapes = {
  3: ['KeyD', .61],
  5: ['KeyS', .66],
  6: ['KeyD', .62],
  7: ['KeyS', .41],
  8: ['KeyS', .73],
  9: ['KeyS', .71],
  10: ['KeyS', .68],
  11: ['KeyD', .72]
}
// Jump 7 is a front tuck while facing left. The two back somersaults
// use opposite arrows because the first half twist reverses the facing.
const arrows = { 7: 'ArrowLeft', 8: 'ArrowRight', 9: 'ArrowLeft' }

function hold(s, key, down) {
  if (s.keys.has(key) === down) return
  if (down) s.press(key)
  else s.release(key)
}

export function twistRun(s) {
  if (s.phase === 'ready' && !s.count) s.press('Space')
  const u = s.t / s.duration
  const jump = s.count + Number(s.phase === 'bed')
  const arrow = arrows[jump]
  const shape = shapes[jump]
  if (s.phase === 'bed') {
    // Use a little less than full charge on the two higher twisting flips.
    if (arrow) hold(s, arrow, jump === 7 ? u < .78 : s.t < .30)
    if (shape) hold(s, shape[0], u > .8)
    return
  }
  if (s.phase !== 'air') return
  if (taps[jump]) hold(s, 'ArrowUp', taps[jump].some(start => u >= start && u < start + .09))
  if (foldedTap[jump]) {
    const since = s.t - foldedTap[jump]
    hold(s, 'ArrowUp', since >= -1e-9 && since < .12)
  }
  if (shape) hold(s, shape[0], u < shape[1])
  if (jump === 11) hold(s, 'Space', false)
}
