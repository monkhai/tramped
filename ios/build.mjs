import fs from 'node:fs'
process.chdir(new URL('.',import.meta.url).pathname)
const read=file=>fs.readFileSync(file,'utf8')
const page=read('../studies/physics/index.html')
const controls=read('controls.html')
const ui=`<style>
html,body,body>main,#stage,canvas{position:fixed!important;inset:0!important;width:100%!important;height:100%!important;max-width:none!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;touch-action:none}
body>main>:not(#stage),#stage>:not(canvas){display:none!important}
</style><div id="phone"></div><script>(() => {
const root=document.getElementById('phone').attachShadow({mode:'open'})
root.innerHTML=${JSON.stringify(controls)}
${read('controls.js')}
})()</script>`
fs.writeFileSync('phone.html',page.replace('new URLSearchParams(location.search)','new URLSearchParams("feel=spring&bed=return&stats=max")').replace('</body>',()=>ui+'</body>'))
