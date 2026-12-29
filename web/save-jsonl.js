export async function saveJSONL(text,name,touch){
  const date=new Date().toISOString().slice(0,19).replaceAll(':','-')
  const file=new File([text],name+'-'+date+'.jsonl',{type:'application/x-ndjson'})
  // A phone can offer Save to Files directly. Browsers differ on whether
  // .jsonl is shareable, so keep the normal download path available.
  const data={files:[file]}
  if(touch&&navigator.share&&navigator.canShare?.(data)){
    try{
      await navigator.share(data)
      return
    }catch(error){
      if(error.name==='AbortError')return
    }
  }
  const link=document.createElement('a')
  link.href=URL.createObjectURL(file)
  link.download=file.name
  document.body.append(link)
  link.click()
  link.remove()
  // WebKit can start reading the file after the click handler returns.
  setTimeout(()=>URL.revokeObjectURL(link.href),30000)
}
