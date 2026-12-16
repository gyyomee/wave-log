import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { getPreferences, saveWindPreference } from '../services/userPreferences.js'
import { createPreferenceStore } from './preferenceStore.js'
import {cacheContext,readContext} from '../offline/store'

export const PreferencesContext=createContext({unit:'kts',ready:false,loading:false,saving:false,error:'',message:'',change:()=>{},retry:()=>{}})
export const usePreferences=()=>useContext(PreferencesContext)
export function PreferencesProvider({userId,children}) {
  const [store]=useState(()=>createPreferenceStore({load:async()=>{
    const data=await getPreferences(userId)
    void cacheContext(userId,'preferences',data).catch(()=>{})
    return data
  },save:async unit=>{
    const data=await saveWindPreference(userId,unit)
    void cacheContext(userId,'preferences',data).catch(()=>{})
    return data
  }}))
  const state=useSyncExternalStore(store.subscribe,store.getSnapshot,store.getSnapshot)
  useEffect(()=>{
    let current=true
    readContext(userId,'preferences').then(row=>{if(current && row)store.seed(row.value)}).catch(()=>{})
    if(navigator.onLine!==false)store.load()
    window.addEventListener('online',store.load)
    return()=>{current=false;window.removeEventListener('online',store.load);store.cancel()}
  },[store,userId])
  return <PreferencesContext.Provider value={{...state,change:store.change,retry:store.load}}>{children}</PreferencesContext.Provider>
}
