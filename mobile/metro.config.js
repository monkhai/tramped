const {getDefaultConfig}=require('expo/metro-config')
const config=getDefaultConfig(__dirname)
for(const type of ['bin','html'])if(!config.resolver.assetExts.includes(type))config.resolver.assetExts.push(type)
module.exports=config
