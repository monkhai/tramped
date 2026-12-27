const page=document.currentScript.dataset.page
if(page==='start'){
  import('./selection.js')
}else{
  // Keep the logo as a way back to this selection, even if the player
  // crosses between the two games without returning to Start first.
  const link=document.querySelector('.brand')
  const current=new URLSearchParams(location.search)
  const back=new URL(link.href)
  for(const field of ['athlete','leotard']){
    if(current.has(field))back.searchParams.set(field,current.get(field))
  }
  link.href=back.href
  if(page==='trampoline')import('../practice.js')
  else import('../dmt/game.js')
}
