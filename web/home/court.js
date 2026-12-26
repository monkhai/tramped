import {paintGym} from '../gym.js'

self.onmessage = ({data:lane}) => {
  const finishes = paintGym(lane)
  self.postMessage(finishes, Object.values(finishes).filter(Boolean).map(map => map.data.buffer))
}
