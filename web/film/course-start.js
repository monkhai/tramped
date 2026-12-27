import {stride} from '../dmt/stride.js'
import {entryAnchor} from '../dmt/entry-contact.js'
import {dismountContact} from './dismount-contact.js'

// Prime both webbing contacts and the landing cover with the real example.
// Use the rig already in the measuring frame. No pose changes, live ticks
// or draws here. The first real update rewrites the buffers before rendering.
export function prepareCourse(frames,rig,center,update){
  const first=frames.findIndex(g=>g.phase==='bed')
  if(first<0)return
  // The first positive clearance still has a partial patch for a single
  // tick in the example. Visit that case as well as full compression.
  const release=frames.findIndex(g=>g.phase==='bed'&&g.hullY>0)
  if(release>first){
    for(const i of [first,Math.floor((first+release)/2),release]){
      const g=frames[i],hip=stride(g)?.placement
      if(hip?.contact)update(g,entryAnchor(g,rig,center,hip).patch)
    }
  }
  const flat=frames.find(g=>g.phase==='bed'&&g.leg==='Dismount'&&g.depth>0)
  if(flat)update(flat,dismountContact(flat,rig,center))
  const landing=frames.find(g=>g.matDent>0)
  if(landing)update(landing)
}
