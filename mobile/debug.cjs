// Generated project hook for device builds. Keep offline play available without Metro.
const fs=require('node:fs')
const env='ios/.xcode.env.local'
if(!fs.readFileSync(env,'utf8').includes('unset SKIP_BUNDLING'))fs.appendFileSync(env,'\nunset SKIP_BUNDLING\n')
const path='ios/TrampedMetal/AppDelegate.swift'
const original=fs.readFileSync(path,'utf8')
const call='return RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: ".expo/.virtual-metro-entry")'
if(!original.includes('Metro URL:'))fs.writeFileSync(path, original.replace(call,`let selected=RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: ".expo/.virtual-metro-entry")
    if ProcessInfo.processInfo.arguments.contains("--verify-game") {
      print("Metro URL:",selected?.host ?? "offline")
      if let path=Bundle.main.url(forResource:"ip",withExtension:"txt"),
          let ip=try? String(contentsOf:path,encoding:.utf8).trimmingCharacters(in:.whitespacesAndNewlines),
          let url=URL(string:"http://"+ip+":8081/status") {
        URLSession.shared.dataTask(with:url){ data,_,err in
          print("Metro device probe:",err?.localizedDescription ?? String(data:data ?? Data(),encoding:.utf8) ?? "empty")
          fflush(stdout)
        }.resume()
      }
    }
    return selected`))
