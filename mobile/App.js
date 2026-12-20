import React,{useMemo,useState,useCallback} from 'react'
import {View,Text,StyleSheet,useWindowDimensions,StatusBar} from 'react-native'
import {requireNativeView} from 'expo'
import source from './game.generated'

const Arena=requireNativeView('Arena')
if(__DEV__)console.log('Tramped Metal • slide controls loaded')
const labels={ArrowLeft:'↶  Left',ArrowRight:'Right  ↷',ArrowUp:'↻   ½ Twist',KeyD:'Pike',KeyS:'Tuck',KeyF:'Straight',reset:'↺',auto:'Auto bounce'}
function layout(w,h){
  if(h>w){
    const side=12,gap=14,col=(w-2*side-gap)/4,right=w-side-col*2
    const row=Math.min(70,Math.round(h*.09)),bottom=h-42,top=bottom-2*row
    return {
      KeyD:[side,top,col,row],KeyS:[side+col,top,col,row],KeyF:[side,top+row,col*2,row],
      ArrowUp:[right,top,col*2,row],ArrowLeft:[right,top+row,col,row],ArrowRight:[right+col,top+row,col,row],
      auto:[side,54,151,54],reset:[w-side-56,54,56,54]
    }
  }
  const unit=Math.min(w/844,h/390),x=50*unit,y=h-105*unit,r=w-x-156*unit
  const zone=(x,y,w=78,h=64)=>[x,y,w*unit,h*unit]
  return {
    KeyD:zone(x,y-64*unit),KeyS:zone(x+78*unit,y-64*unit),KeyF:zone(x,y,156),
    ArrowLeft:zone(r,y),ArrowRight:zone(r+78*unit,y),ArrowUp:zone(r,y-64*unit,156),
    auto:zone(x,10,151,54),reset:zone(w-x-56*unit,10,56,54)
  }
}
export default function App(){
  const {width,height}=useWindowDimensions()
  const zones=useMemo(()=>layout(width,height),[width,height])

  const [ready,set]=useState(false)
  const [error,fail]=useState('')
  const onStatus=useCallback(({nativeEvent:e})=>{
    if(e.ready)set(true)
    if(e.error)fail(e.error)
  },[])
  return <View style={styles.root}>
    <StatusBar hidden />
    <Arena style={StyleSheet.absoluteFill} source={source} zones={zones} titles={labels} onStatus={onStatus}/>
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {(!ready||error!=='')&&<View style={styles.loading}><Text style={styles.text}>{error||'Loading gym…'}</Text></View>}
    </View>
  </View>
}
const styles=StyleSheet.create({
  root:{flex:1,backgroundColor:'#17283c'},
  text:{fontSize:16,fontWeight:'700',color:'white'},
  loading:{position:'absolute',alignSelf:'center',top:'35%',maxWidth:'75%',padding:18,borderRadius:14,backgroundColor:'#102038'}
})
