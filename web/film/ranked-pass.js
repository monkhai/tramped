import {Pass} from '../dmt/pass.js'
import {liveSample} from './live-sample.js'
import {pictureProgress} from './ranked-picture.js'

// A ranked attempt calls step() directly, including for inputs, heartbeats
// and post-verdict recovery. Retain the same display snapshot as free play.
export class RankedPass extends Pass {
  #live=liveSample()
  #progress=pictureProgress(this)
  step(dt){
    this.#live.beforeStep(this)
    return super.step(dt)
  }
  picture(s,fraction,dirty){
    const u=this.#progress(fraction,dirty)
    return u===null?null:this.#live.sample(s,this,u*this.stepSize)
  }
}
