import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FS from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/next';
import * as Network from 'expo-network';
import { Alert, Platform } from 'react-native';
import { useUserPreferences } from './UserPreferences';
import { createDownloadNotificationManager, type DownloadNotificationApi } from './downloadNotifications';
import {
  cancelForegroundDownload,
  getForegroundDownloadStates,
  mergeForegroundDownloadState,
  pauseForegroundDownload,
  startForegroundDownload,
  subscribeToForegroundDownloads,
  type NativeDownloadTransfer,
} from './downloadForeground';
import {
  checkByteRangeSupport,
  DOWNLOAD_STORAGE_CRITICAL_BYTES,
  DOWNLOAD_STORAGE_CRITICAL_MESSAGE,
  DOWNLOAD_STORAGE_WARNING_MESSAGE,
  getDownloadStorageGate,
  getDownloadStorageLevel,
  getDownloadNetworkCondition,
  getDownloadPauseMessage,
  restoreDownloadCheckpoint,
  shouldAutoResumeDownload,
} from './downloadRecovery';
import { findMatchingDownloadVariant } from './downloadVariants';
import { cleanupExpiredDownloadExports } from './downloadExport';
import { userSafeErrorMessage } from './userErrors';

export type DownloadMetadata = {
  seriesKey?: string;
  seriesTitle?: string;
  seriesDetailPath?: string;
  posterUrl?: string;
  season?: number;
  episode?: number;
  episodeTitle?: string;
  sourceSubjectId?: string;
  sourceDetailPath?: string;
  baseTitle?: string;
  audioVariantKey?: string;
  audioLabel?: string;
  resolution?: string;
  sourceKind?: 'moviebox' | 'fallback';
  sourceLabel?: string;
};
export type DownloadItem = DownloadMetadata & {
  id: string;
  title: string;
  uri: string;
  sourceUrl: string;
  requestHeaders?: Record<string, string>;
  localUri?: string;
  bytes: number;
  total: number;
  state: 'queued'|'downloading'|'paused'|'complete'|'error'|'cancelled';
  resumeData?: string;
  pauseReason?: 'user'|'network'|'policy'|'interrupted'|'storage';
  resumeUnsupported?: boolean;
  error?: string;
  watchedSeconds?: number;
  durationSeconds?: number;
  watchProgress?: number;
};
type Ctx = {
  items: DownloadItem[];
  canStart:()=>Promise<boolean>;
  start: (title:string,url:string,metadata?:DownloadMetadata,requestHeaders?:Record<string,string>) => Promise<boolean>;
  updatePlaybackProgress: (id:string, seconds:number, duration:number) => void;
  pause:(id:string)=>Promise<void>;
  resume:(id:string)=>Promise<void>;
  cancel:(id:string)=>Promise<void>;
  retry:(id:string)=>Promise<void>;
  remove:(id:string)=>Promise<void>;
  removeMany:(ids:readonly string[])=>Promise<void>;
  removeAll:()=>void;
};
const Context=createContext<Ctx|null>(null), KEY='moviehub-downloads-v1';
export function DownloadsProvider({children}:{children:React.ReactNode}) {
   const { preferences, isReady: preferencesReady } = useUserPreferences();
  const [items,setItems]=useState<DownloadItem[]>([]);
  const itemsRef=useRef<DownloadItem[]>([]);
  const persistQueue=useRef<Promise<void>>(Promise.resolve());
  const [networkState,setNetworkState]=useState<Network.NetworkState|null>(null);
  const tasks=useRef(new Map<string,FS.DownloadResumable>());
  const pausing=useRef(new Set<string>());
  const resuming=useRef(new Set<string>());
   const lowStorageConfirmedUntil=useRef(0);
   const storageCheckAt=useRef(0);
   const notificationEnabled = useRef(preferences.downloadCompleteNotifications);
   notificationEnabled.current = preferences.downloadCompleteNotifications;
   const notificationManager = useMemo(() => createDownloadNotificationManager({
     platform: Platform.OS,
     isEnabled: () => notificationEnabled.current,
     loadNotifications: async () => await import('expo-notifications') as unknown as DownloadNotificationApi,
   }), []);
    useEffect(() => {
      void cleanupExpiredDownloadExports();
    }, []);
  const loaded=useRef(false);
   const blockedAlertShown=useRef(false);
  const commitItems=useCallback((next:DownloadItem[])=>{
    itemsRef.current=next;
    setItems(next);
    if(!loaded.current)return Promise.resolve();
    const write=persistQueue.current.catch(()=>undefined).then(()=>AsyncStorage.setItem(KEY,JSON.stringify(next)));
    persistQueue.current=write.catch(()=>undefined);
    return write;
  },[]);
  const replace=useCallback((id:string,fn:(x:DownloadItem)=>DownloadItem)=>{
    const next=itemsRef.current.map(item=>item.id===id?fn(item):item);
    return commitItems(next);
  },[commitItems]);
   const checkDownloadStorage=useCallback(async()=>{
     let freeBytes:number;
     try{
       freeBytes=await FS.getFreeDiskStorageAsync();
     }catch{
       Alert.alert('Storage status unavailable','Moviehub could not check free space. Check your phone storage and try again.');
       return false;
     }
     const confirmed=Date.now()<lowStorageConfirmedUntil.current;
     const gate=getDownloadStorageGate(freeBytes,confirmed);
     if(gate==='allow'){
       if(getDownloadStorageLevel(freeBytes)==='ok')lowStorageConfirmedUntil.current=0;
       return true;
     }
     if(gate==='block'){
       Alert.alert(
         getDownloadStorageLevel(freeBytes)==='critical'?'Phone storage is critically low':'Storage status unavailable',
         getDownloadStorageLevel(freeBytes)==='critical'
           ?DOWNLOAD_STORAGE_CRITICAL_MESSAGE
           :'Moviehub could not confirm available storage. Check your phone storage and try again.',
       );
       return false;
     }
     return new Promise<boolean>(resolve=>{
       Alert.alert('Low phone storage',DOWNLOAD_STORAGE_WARNING_MESSAGE,[
         {text:'Cancel',style:'cancel',onPress:()=>resolve(false)},
         {text:'Download anyway',onPress:()=>{lowStorageConfirmedUntil.current=Date.now()+90_000;resolve(true);}},
       ],{cancelable:true,onDismiss:()=>resolve(false)});
     });
   },[]);
   const canDownloadNow=useCallback(async()=>{
     if(!preferencesReady){Alert.alert('Settings are still loading','Wait a moment, then try the download again.');return false;}
      if(!loaded.current){Alert.alert('Downloads are still loading','Wait a moment, then try again.');return false;}
     if(Platform.OS==='web'){
       if(!blockedAlertShown.current)Alert.alert('Network restriction unavailable','Choose “Any network” to download from the browser preview.');
       blockedAlertShown.current=true;
       return false;
     }
     try{
       const network=await Network.getNetworkStateAsync();
        const condition=getDownloadNetworkCondition(network,preferences.downloadNetwork);
         if(condition==='online'){blockedAlertShown.current=false;return checkDownloadStorage();}
       if(!blockedAlertShown.current)Alert.alert(
          condition==='offline'?'No internet connection'
            :condition==='unknown'?'Network status unavailable'
              :preferences.downloadNetwork==='wifi'?'Wi-Fi required':'Mobile data required',
          condition==='offline'?'Connect to the internet, then resume the download.'
            :condition==='unknown'?'Moviehub could not confirm your internet connection. Try again in a moment.'
              :preferences.downloadNetwork==='wifi'
                ?'This download is set to use Wi-Fi only. Connect to Wi-Fi or change the setting in Me.'
                :'This download is set to use mobile data only. Connect to mobile data or change the setting in Me.',
       );
       blockedAlertShown.current=true;
       return false;
     }catch{
       if(!blockedAlertShown.current)Alert.alert('Network status unavailable','Moviehub could not verify the current connection. Try again or allow downloads on any network.');
       blockedAlertShown.current=true;
       return false;
     }
     },[checkDownloadStorage,preferences.downloadNetwork,preferencesReady]);
    const clearProgressNotification=notificationManager.clear;
    const notifyProgress=notificationManager.progress;
    const notifyComplete=notificationManager.complete;
   useEffect(()=>{blockedAlertShown.current=false;},[preferences.downloadNetwork]);
   useEffect(()=>{
     let alive=true;
     void (async()=>{
       let rows:DownloadItem[]=[];
       try{
         const stored=await AsyncStorage.getItem(KEY);
         if(stored){
           const parsed=JSON.parse(stored);
           if(Array.isArray(parsed))rows=parsed.filter((row:any)=>row&&typeof row.id==='string'&&typeof row.uri==='string');
         }
       }catch{}
       if(!alive)return;
       const nativeStates=Platform.OS==='android'?await getForegroundDownloadStates().catch(()=>[]):[];
       const nativeById=new Map(nativeStates.map((transfer:NativeDownloadTransfer)=>[transfer.id,transfer]));
       const restored=await Promise.all(rows.map(async(row)=>{
         let fileBytes=0;
         if(Platform.OS==='android'&&(row.state==='downloading'||row.state==='paused')){
           try{
             const file=await FS.getInfoAsync(row.localUri||row.uri);
             if(file.exists&&typeof file.size==='number')fileBytes=file.size;
           }catch{}
         }
         let item=restoreDownloadCheckpoint(row,Platform.OS,fileBytes) as DownloadItem;
         const nativeState=nativeById.get(row.id);
         if(nativeState)item=mergeForegroundDownloadState(item,nativeState);
          item.error=nativeState
            ?nativeState.error?userSafeErrorMessage(nativeState.error,'Download stopped. Try again.'):undefined
            :row.error
              ?userSafeErrorMessage(row.error,'Download failed. Try again.')
              :item.error
                ?userSafeErrorMessage(item.error,'Download paused. Resume it to continue.')
                :item.resumeUnsupported
                  ?'This partial download cannot be safely resumed. Your saved bytes remain on this device; restarting begins at zero.'
                  :undefined;
         return item;
       }));
       if(!alive)return;
       loaded.current=true;
       await commitItems(restored);
     })().catch(()=>{loaded.current=true;});
     return()=>{alive=false;};
   },[commitItems]);
    const readPartialBytes=useCallback(async(uri:string,fallback=0)=>{
      try{
        const info=await FS.getInfoAsync(uri);
        return info.exists&&typeof info.size==='number'?info.size:fallback;
      }catch{return fallback;}
    },[]);
    const runTransfer=useCallback(async(item:DownloadItem,resumeData:string|undefined,mode:'start'|'resume')=>{
      if(Platform.OS==='android'){
        try{
          await startForegroundDownload({
            id:item.id,
            title:item.title,
            url:item.sourceUrl,
            uri:item.uri,
            headers:item.requestHeaders,
            networkConstraint:preferences.downloadNetwork,
          });
        }catch(error){
          await replace(item.id,current=>({
            ...current,
            state:'error',
            error:userSafeErrorMessage(error,'Could not start the Android background download.'),
          })).catch(()=>undefined);
        }
        return;
      }
      let task:FS.DownloadResumable;
      task=FS.createDownloadResumable(item.sourceUrl,item.uri,{headers:item.requestHeaders},progress=>{
        const current=itemsRef.current.find(candidate=>candidate.id===item.id);
        if(!current||current.state!=='downloading')return;
        const total=progress.totalBytesExpectedToWrite>0?progress.totalBytesExpectedToWrite:current.total;
        void replace(item.id,currentItem=>({
          ...currentItem,
          bytes:progress.totalBytesWritten,
          total,
          resumeData:task.savable().resumeData||currentItem.resumeData,
        })).catch(()=>undefined);
        void notifyProgress({id:item.id,title:item.title,bytes:progress.totalBytesWritten,total});
      },resumeData);
      tasks.current.set(item.id,task);
      try{
        const result=mode==='resume'?await task.resumeAsync():await task.downloadAsync();
        tasks.current.delete(item.id);
        if(result?.uri){
          await replace(item.id,current=>({
            ...current,
            state:'complete',
            localUri:result.uri,
            bytes:current.total||current.bytes,
            pauseReason:undefined,
            resumeUnsupported:false,
            error:undefined,
          })).catch(()=>undefined);
          void notifyComplete(item.title,item.id);
        }
      }catch(error){
        tasks.current.delete(item.id);
        const errorText=String((error as any)?.message||error).toLowerCase();
        if(pausing.current.has(item.id)||errorText.includes('cancel')){
          void clearProgressNotification(item.id);
          return;
        }
        const current=itemsRef.current.find(candidate=>candidate.id===item.id);
        if(current?.state==='downloading'){
          let savedResumeData=task.savable().resumeData||current.resumeData;
          try{
            if(!savedResumeData)savedResumeData=(await task.pauseAsync())?.resumeData;
          }catch{}
          const bytes=await readPartialBytes(item.uri,current.bytes);
          const network=await Network.getNetworkStateAsync().catch(()=>null);
          const networkDown=getDownloadNetworkCondition(network,preferences.downloadNetwork)==='offline'
            ||current.pauseReason==='network';
          const resumeUnsupported=bytes>0&&!savedResumeData;
          const message=resumeUnsupported
            ?'This partial download cannot be safely resumed. Your saved bytes remain on this device; restarting begins at zero.'
            :networkDown
              ?'No internet connection'
              :userSafeErrorMessage(error,'Download stopped. Your partial file is saved; try resuming it.');
          await replace(item.id,currentItem=>({
            ...currentItem,
            state:networkDown&&!resumeUnsupported?'paused':'error',
            bytes,
            resumeData:savedResumeData,
            pauseReason:networkDown?'network':undefined,
            resumeUnsupported,
            error:message,
          })).catch(()=>undefined);
        }
        void clearProgressNotification(item.id);
      }
    },[clearProgressNotification,notifyComplete,notifyProgress,preferences.downloadNetwork,readPartialBytes,replace]);
    useEffect(()=>{
      if(Platform.OS!=='android')return;
      const subscription=subscribeToForegroundDownloads(transfer=>{
        const current=itemsRef.current.find(candidate=>candidate.id===transfer.id);
        if(!current)return;
        const next=mergeForegroundDownloadState(current,transfer) as DownloadItem;
        next.error=transfer.error
          ?userSafeErrorMessage(transfer.error,'Download stopped. Try again.')
          :undefined;
        void replace(transfer.id,()=>next).catch(()=>undefined);
        if(transfer.state==='complete')void notifyComplete(current.title,current.id);
      });
      return()=>subscription.remove();
    },[notifyComplete,replace]);
    const start=useCallback(async(title:string,url:string,metadata?:DownloadMetadata,requestHeaders?:Record<string,string>)=>{
      if(Platform.OS==='web'){Alert.alert('Use an Android device','Downloads are available in the Android app.');return false;}
      if(!url){Alert.alert('No download link','This provider did not supply a downloadable video file.');return false;}
      if(/\.m3u8(?:$|\?)/i.test(url)){Alert.alert('Live streams cannot be saved as movie files','This provider supplies an HLS playlist, not a direct downloadable video file.');return false;}
      if(metadata?.sourceSubjectId&&metadata.baseTitle&&metadata.audioVariantKey&&metadata.resolution){
        const duplicate=findMatchingDownloadVariant(itemsRef.current,{
          kind:metadata.seriesKey&&typeof metadata.season==='number'&&typeof metadata.episode==='number'?'episode':'movie',
          sourceSubjectId:metadata.sourceSubjectId,
          sourceDetailPath:metadata.sourceDetailPath,
          seriesKey:metadata.seriesKey,
          seriesTitle:metadata.seriesTitle,
          season:metadata.season,
          episode:metadata.episode,
          baseTitle:metadata.baseTitle,
          audioVariantKey:metadata.audioVariantKey,
          audioLabel:metadata.audioLabel||'Auto',
          resolution:metadata.resolution,
        });
        if(duplicate){
          Alert.alert(
            duplicate.state==='complete'?'Already downloaded':'Already in Downloads',
            `This exact audio and resolution for ${metadata.baseTitle} is already saved or downloading.`,
          );
          return false;
        }
      }
      if(!(await canDownloadNow()))return false;
      const id=Date.now().toString()+Math.random().toString(36).slice(2,8);
      const file=(title.replace(/[^a-z0-9]+/gi,'-').slice(0,50)||'Movie')+'-'+id+'.mp4';
      const uri=(FS.documentDirectory||'')+file;
      const item:DownloadItem={id,title,uri,sourceUrl:url,requestHeaders,bytes:0,total:0,state:'downloading',...metadata};
      try{await commitItems([item,...itemsRef.current]);}
      catch{
        Alert.alert('Could not save download','Moviehub could not save this download. Check device storage and try again.');
        return false;
      }
      void runTransfer(item,undefined,'start');
      return true;
    },[canDownloadNow,commitItems,runTransfer]);
    const updatePlaybackProgress=useCallback((id:string,seconds:number,duration:number)=>{
      if(!id||!Number.isFinite(seconds)||!Number.isFinite(duration)||duration<=0)return;
      const watchedSeconds=Math.max(0,Math.min(seconds,duration));
      const watchProgress=watchedSeconds/duration;
      void replace(id,item=>({...item,watchedSeconds,durationSeconds:duration,watchProgress})).catch(()=>undefined);
    },[replace]);
     const pause=useCallback(async(id:string,reason:'user'|'network'|'policy'|'storage'='user')=>{
      if(pausing.current.has(id))return;
      const item=itemsRef.current.find(candidate=>candidate.id===id);
      if(!item||item.state!=='downloading')return;
      pausing.current.add(id);
      try{
        if(Platform.OS==='android'){
          await pauseForegroundDownload(id,reason);
          return;
        }
        const task=tasks.current.get(id);
        let resumeData=task?.savable().resumeData||item.resumeData;
        try{
          const saved=await task?.pauseAsync();
          resumeData=saved?.resumeData||resumeData;
        }catch{}
        tasks.current.delete(id);
        const bytes=await readPartialBytes(item.uri,item.bytes);
        const resumeUnsupported=bytes>0&&!resumeData;
         const error=resumeUnsupported
          ?'This partial download cannot be safely resumed. Your saved bytes remain on this device; restarting begins at zero.'
           :reason==='storage'?DOWNLOAD_STORAGE_CRITICAL_MESSAGE
             :reason==='user'?undefined
            :getDownloadPauseMessage(reason==='network'?'offline':'restricted',preferences.downloadNetwork);
        const checkpoint={
          ...item,
          state:resumeUnsupported?'error' as const:'paused' as const,
          bytes,
          resumeData,
          pauseReason:reason,
          resumeUnsupported,
          error,
        };
        try{
          await replace(id,()=>checkpoint);
        }catch{
          await replace(id,current=>({
            ...current,
            state:'error',
            error:reason==='network'
              ?'No internet connection. Resume information could not be saved; keep Moviehub open.'
              :'Could not save the resume point. Keep Moviehub open and try resuming.',
          })).catch(()=>undefined);
        }
        void clearProgressNotification(id,false);
      }finally{
        pausing.current.delete(id);
      }
     },[clearProgressNotification,preferences.downloadNetwork,readPartialBytes,replace]);
     useEffect(()=>{
       if(Platform.OS==='web'||Platform.OS==='android')return undefined;
       const interval=setInterval(()=>{
         if(Date.now()-storageCheckAt.current<5_000)return;
         const active=itemsRef.current.filter(item=>item.state==='downloading');
         if(!active.length)return;
         storageCheckAt.current=Date.now();
         void FS.getFreeDiskStorageAsync().then(freeBytes=>{
           if(freeBytes>DOWNLOAD_STORAGE_CRITICAL_BYTES)return;
           for(const item of itemsRef.current){
             if(item.state==='downloading')void pause(item.id,'storage');
           }
         }).catch(()=>{
           // The initial storage check fails closed; keep active transfers running on a transient probe failure.
         });
       },5_000);
       return()=>clearInterval(interval);
     },[pause]);
    const resume=useCallback(async(id:string)=>{
      if(Platform.OS==='web'||resuming.current.has(id)||tasks.current.has(id))return;
      const item=itemsRef.current.find(candidate=>candidate.id===id);
      if(!item||!(await canDownloadNow()))return;
      resuming.current.add(id);
      try{
        const file=await FS.getInfoAsync(item.localUri||item.uri).catch(()=>({exists:false} as FS.FileInfo));
        const fileBytes=file.exists&&typeof file.size==='number'?file.size:0;
        if(item.bytes>0&&!file.exists){
          await replace(id,current=>({...current,state:'error',resumeUnsupported:true,error:'The partial file is missing from this device. Restarting will begin at zero.'}));
          return;
        }
        let resumeData=item.resumeData;
        if(Platform.OS==='android'&&fileBytes>0)resumeData=String(fileBytes);
        if(fileBytes>0&&!resumeData){
          await replace(id,current=>({...current,state:'error',resumeUnsupported:true,error:'This partial download cannot be safely resumed. Your saved bytes remain on this device; restarting begins at zero.'}));
          return;
        }
        if(fileBytes>0){
          let supportsRange=false;
          try{
            supportsRange=await checkByteRangeSupport(item.sourceUrl,item.requestHeaders,fileBytes);
          }catch{
            const network=await Network.getNetworkStateAsync().catch(()=>null);
            if(getDownloadNetworkCondition(network,preferences.downloadNetwork)==='offline'){
              await replace(id,current=>({...current,state:'paused',pauseReason:'network',error:'No internet connection',bytes:fileBytes,resumeData}));
            }else{
              await replace(id,current=>({...current,state:'error',resumeUnsupported:false,error:'Could not confirm resume support. Your partial file is saved; try again shortly.',bytes:fileBytes,resumeData}));
            }
            return;
          }
          if(!supportsRange){
            await replace(id,current=>({...current,state:'error',resumeUnsupported:true,error:'This source does not support partial resume. Your partial file is saved; restarting will begin at zero.',bytes:fileBytes,resumeData}));
            void clearProgressNotification(id);
            return;
          }
        }
        const next={...item,state:'downloading' as const,bytes:fileBytes,resumeData,pauseReason:undefined,resumeUnsupported:false,error:undefined};
        await replace(id,()=>next);
        notificationManager.seedProgress(id,next.bytes,next.total);
        await runTransfer(next,resumeData,resumeData?'resume':'start');
      }catch(error){
        await replace(id,current=>({
          ...current,
          state:'error',
          error:userSafeErrorMessage(error,'Could not save download progress. Your partial file is still on this device.'),
        })).catch(()=>undefined);
      }finally{
        resuming.current.delete(id);
      }
    },[canDownloadNow,clearProgressNotification,notificationManager,preferences.downloadNetwork,replace,runTransfer]);
    useEffect(()=>{
      if(Platform.OS==='web')return undefined;
      let active=true;
      const subscription=Network.addNetworkStateListener(setNetworkState);
      void Network.getNetworkStateAsync().then(state=>{if(active)setNetworkState(state);}).catch(()=>undefined);
      return()=>{active=false;subscription.remove();};
    },[]);
    useEffect(()=>{
      if(Platform.OS==='web'||!preferencesReady||!loaded.current||!networkState)return;
      const condition=getDownloadNetworkCondition(networkState,preferences.downloadNetwork);
      if(condition==='offline'||condition==='restricted'){
        const reason=condition==='offline'?'network':'policy';
        const message=getDownloadPauseMessage(condition,preferences.downloadNetwork)||'Paused';
        for(const item of items){
          if(item.state==='downloading'){
            void pause(item.id,reason);
          }else if(item.state==='paused'&&['network','policy','interrupted'].includes(item.pauseReason||'')
            &&(item.pauseReason!==reason||item.error!==message)){
            void replace(item.id,current=>({...current,pauseReason:reason,error:message})).catch(()=>undefined);
          }
        }
        return;
      }
      if(condition==='online'){
        for(const item of items)if(shouldAutoResumeDownload(item))void resume(item.id);
      }
    },[items,networkState,pause,preferences.downloadNetwork,preferencesReady,replace,resume]);
    const remove=useCallback(async(id:string)=>{
     const item=itemsRef.current.find(candidate=>candidate.id===id);
     const nativeHandled=Platform.OS==='android'
       ?await cancelForegroundDownload(id,item?.localUri||item?.uri).catch(()=>false)
       :false;
     const task=tasks.current.get(id);
     if(task){try{await task.cancelAsync();}catch{}tasks.current.delete(id);}
     pausing.current.delete(id);
     resuming.current.delete(id);
     void clearProgressNotification(id);
     if(item&&(!nativeHandled||Platform.OS!=='android'))try{await FS.deleteAsync(item.localUri||item.uri,{idempotent:true});}catch{}
     await commitItems(itemsRef.current.filter(candidate=>candidate.id!==id));
   },[clearProgressNotification,commitItems]);
  const removeMany=useCallback(async(ids:readonly string[])=>{
    const failures:string[]=[];
    for(const id of [...new Set(ids)]){
      try{await remove(id);}catch{failures.push(id);}
    }
    if(failures.length)throw new Error(`Could not remove ${failures.length} selected downloads.`);
  },[remove]);
  const removeAll=useCallback(()=>Alert.alert('Delete all downloads?','This permanently removes every downloaded video from this app.',[{text:'Cancel',style:'cancel'},{text:'Delete all',style:'destructive',onPress:()=>{void Promise.all(items.map(i=>remove(i.id)));}}]),[items,remove]);
    const cancel=useCallback(async(id:string)=>{
      const item=itemsRef.current.find(candidate=>candidate.id===id);
      const nativeHandled=Platform.OS==='android'
        ?await cancelForegroundDownload(id,item?.localUri||item?.uri).catch(()=>false)
        :false;
      const task=tasks.current.get(id);
      if(task){
        try{await task.cancelAsync();}catch{}
        tasks.current.delete(id);
      }
      if(item&&(!nativeHandled||Platform.OS!=='android'))try{await FS.deleteAsync(item.localUri||item.uri,{idempotent:true});}catch{}
      pausing.current.delete(id);
      resuming.current.delete(id);
      void clearProgressNotification(id);
      await replace(id,x=>({...x,state:'cancelled',bytes:0,total:0,resumeData:undefined,localUri:undefined,pauseReason:undefined,resumeUnsupported:false,error:undefined}));
    },[clearProgressNotification,replace]);
    const retry=useCallback(async(id:string)=>{
      const item=itemsRef.current.find(candidate=>candidate.id===id);
      if(!item||Platform.OS==='web')return;
      if(!(await canDownloadNow()))return;
      await clearProgressNotification(id);
      try{await FS.deleteAsync(item.localUri||item.uri,{idempotent:true});}catch{}
      const restarted:DownloadItem={...item,state:'downloading',bytes:0,total:0,resumeData:undefined,localUri:undefined,pauseReason:undefined,resumeUnsupported:false,error:undefined};
      await replace(id,()=>restarted);
      void runTransfer(restarted,undefined,'start');
     },[canDownloadNow,clearProgressNotification,replace,runTransfer]);
    const value=useMemo(()=>({items,canStart:canDownloadNow,start,updatePlaybackProgress,pause,resume,cancel,retry,remove,removeMany,removeAll}),[items,canDownloadNow,start,updatePlaybackProgress,pause,resume,cancel,retry,remove,removeMany,removeAll]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export const useDownloads=()=>{const c=useContext(Context);if(!c)throw new Error('DownloadsProvider missing');return c;};

export class SaveToDevicePermissionError extends Error {
  constructor(public readonly canAskAgain:boolean){
    super('Moviehub needs permission to add this video to your device library.');
    this.name='SaveToDevicePermissionError';
  }
}

export async function saveToDevice(uri:string) {
  if(Platform.OS==='web')return false;
  const permission=await MediaLibrary.requestPermissionsAsync(true,['video']);
  if(!permission.granted)throw new SaveToDevicePermissionError(permission.canAskAgain);
  await MediaLibrary.Asset.create(uri);
  return true;
}
