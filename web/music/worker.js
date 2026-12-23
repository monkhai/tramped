import {compose} from './score.js'

const score=compose(Math.floor(Math.random()*2**32))
postMessage(score,score.parts.map(part=>part.buffer))
