const page=document.currentScript.dataset.page
if(page==='start')import('./selection.js')
else if(page==='trampoline')import('../practice.js')
else import('../dmt/game.js')
