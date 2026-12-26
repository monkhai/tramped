import React,{useState,useCallback} from 'react'
import {View,Text,StyleSheet,StatusBar,Image} from 'react-native'
import {requireNativeView} from 'expo'
import index from './game.generated.json'

const Arena=requireNativeView('Arena')
const game={index:JSON.stringify(index),asset:Image.resolveAssetSource(require('./game.generated.bin')).uri}
if(__DEV__)console.log('Tramped Metal • slide controls loaded')
export default function App(){
  const [error,fail]=useState('')
  const onStatus=useCallback(({nativeEvent:e})=>{
    if(e.home||e.ready)fail('')
    if(e.error)fail(e.error)
  },[])
  return <View style={styles.root}>
    <StatusBar hidden />
    <Arena style={StyleSheet.absoluteFill} game={game} onStatus={onStatus}/>
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {error!==''&&<View style={styles.error}><Text style={styles.text}>{error}</Text></View>}
    </View>
  </View>
}
const styles=StyleSheet.create({
  root:{flex:1,backgroundColor:'#17283c'},
  text:{fontSize:16,fontWeight:'700',color:'white'},
  error:{position:'absolute',alignSelf:'center',top:'35%',maxWidth:'75%',padding:18,borderRadius:14,backgroundColor:'#102038'}
})
