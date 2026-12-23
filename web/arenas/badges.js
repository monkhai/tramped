import {championships} from './catalog.js'

// One key per event lets two open games add badges independently.
const key=entry=>'tramped.badges.v1.'+entry.id
export function badgeBook(storage){
  const earned=new Set()
  function sync(){
    try{
      storage??=globalThis.localStorage
      for(const entry of championships)if(storage?.getItem(key(entry))==='1')earned.add(entry)
    }catch{/* Local files and private browsing can block storage. */}
  }
  sync()
  return {
    sync,
    get count(){return earned.size},
    has:entry=>earned.has(entry),
    earn(entry){
      if(!championships.includes(entry)||earned.has(entry))return false
      earned.add(entry)
      try{storage?.setItem(key(entry),'1')}catch{/* Keep this page's badges in memory. */}
      return true
    }
  }
}
