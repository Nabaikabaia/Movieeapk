import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FS from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library/next';
import * as Network from 'expo-network';
import { Alert, Platform } from 'react-native';
import { useUserPreferences } from './UserPreferences';

export type DownloadMetadata = {
  seriesKey?: string;
  seriesTitle?: string;
  posterUrl?: string;
  season?: number;
  episode?: number;
  episodeTitle?: string;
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
  removeAll:()=>void;
};
const Context=createContext<Ctx|null>(null), KEY='moviehub-downloads-v1';
export function DownloadsProvider({children}:{children:React.ReactNode}) {
   const { preferences, isReady: preferencesReady } = useUserPreferences();
  const [items,setItems]=useState<DownloadItem[]>([]);
  const tasks=useRef(new Map<string,FS.DownloadResumable>());
   const progressMilestones=useRef(new Map<string,number>());
   const progressNotificationIds=useRef(new Map<string,string>());
  const loaded=useRef(false);
   const blockedAlertShown=useRef(false);
  const replace=useCallback((id:string,fn:(x:DownloadItem)=>DownloadItem)=>setItems(v=>v.map(x=>x.id===id?fn(x):x)),[]);
   const canDownloadNow=useCallback(async()=>{
     if(!preferencesReady){Alert.alert('Settings are still loading','Wait a moment, then try the download again.');return false;}
     if(preferences.downloadNetwork==='any'){blockedAlertShown.current=false;return true;}
     if(Platform.OS==='web'){
       if(!blockedAlertShown.current)Alert.alert('Network restriction unavailable','Choose “Any network” to download from the browser preview.');
       blockedAlertShown.current=true;
       return false;
     }
     try{
       const network=await Network.getNetworkStateAsync();
       const allowed=preferences.downloadNetwork==='wifi'
         ?network.type===Network.NetworkStateType.WIFI
         :network.type===Network.NetworkStateType.CELLULAR;
       if(allowed){blockedAlertShown.current=false;return true;}
       if(!blockedAlertShown.current)Alert.alert(
         preferences.downloadNetwork==='wifi'?'Wi-Fi required':'Mobile data required',
         preferences.downloadNetwork==='wifi'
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
   },[preferences.downloadNetwork,preferencesReady]);
    const clearProgressNotification=useCallback(async(id:string,resetMilestone=true)=>{
      const notificationId=progressNotificationIds.current.get(id);
      progressNotificationIds.current.delete(id);
      if(resetMilestone)progressMilestones.current.delete(id);
      if(!notificationId||Platform.OS==='web')return;
      try{
        const Notifications=await import('expo-notifications');
        await Notifications.dismissNotificationAsync(notificationId);
      }catch{}
    },[]);
    const notifyProgress=useCallback(async(item:Pick<DownloadItem,'id'|'title'|'bytes'|'total'>)=>{
      if(!preferences.downloadCompleteNotifications||Platform.OS!=='android')return;
      const percent=item.total>0?Math.min(100,Math.floor(item.bytes/item.total*100)):undefined;
      const milestone=percent===undefined
        ?item.bytes<25*1024**2?0:item.bytes<100*1024**2?25:item.bytes<300*1024**2?50:75
        :Math.min(75,Math.floor(percent/25)*25);
      if(milestone<25||milestone<=(progressMilestones.current.get(item.id)||0))return;
      try{
        const Notifications=await import('expo-notifications');
        const permission=await Notifications.getPermissionsAsync();
        if(!permission.granted)return;
        await Notifications.setNotificationChannelAsync('download-progress',{
          name:'Download progress',
          description:'Quiet updates as your downloads progress.',
          importance:Notifications.AndroidImportance.LOW,
          vibrationPattern:[],
          enableVibrate:false,
          sound:null,
        });
        const identifier=`moviehub-download-progress-${item.id}`;
        await Notifications.scheduleNotificationAsync({
          identifier,
          content:{
            title:'Download in progress',
            body:percent===undefined
              ?`${item.title} · ${Math.round(item.bytes/1024**2)} MB downloaded`
              :`${item.title} · ${percent}% downloaded`,
            data:{screen:'downloads',tab:'downloading',downloadId:item.id},
            sound:false,
            sticky:true,
            autoDismiss:false,
            priority:Notifications.AndroidNotificationPriority.MIN,
          },
          trigger:null,
        });
        progressMilestones.current.set(item.id,milestone);
        progressNotificationIds.current.set(item.id,identifier);
      }catch{}
    },[preferences.downloadCompleteNotifications]);
    const notifyComplete=useCallback(async(title:string,id:string)=>{
     if(Platform.OS==='web')return;
     await clearProgressNotification(id);
     if(!preferences.downloadCompleteNotifications)return;
     try{
       const Notifications=await import('expo-notifications');
       const permission=await Notifications.getPermissionsAsync();
       if(!permission.granted)return;
        if(Platform.OS==='android'){
          await Notifications.setNotificationChannelAsync('downloads',{
            name:'Downloads',
            importance:Notifications.AndroidImportance.DEFAULT,
            vibrationPattern:[0,180,120,180],
          });
        }
       await Notifications.scheduleNotificationAsync({
          content:{title:'Download complete',body:`${title} is ready to watch.`,data:{screen:'downloads',tab:'downloaded',downloadId:id}},
         trigger:null,
       });
     }catch{}
    },[clearProgressNotification,preferences.downloadCompleteNotifications]);
   useEffect(()=>{blockedAlertShown.current=false;},[preferences.downloadNetwork]);
  useEffect(()=>{ (async()=>{try{const x=await AsyncStorage.getItem(KEY);if(x){const rows:DownloadItem[]=JSON.parse(x);setItems(rows.map(r=>r.state==='downloading'?{...r,state:'paused'}:r));}}catch{} loaded.current=true;})(); },[]);
  useEffect(()=>{if(loaded.current)void AsyncStorage.setItem(KEY,JSON.stringify(items));},[items]);
   const start=useCallback(async(title:string,url:string,metadata?:DownloadMetadata,requestHeaders?:Record<string,string>)=>{
     if(Platform.OS==='web'){Alert.alert('Use an Android device','Downloads are available in the Android app.');return false;}
     if(!url){Alert.alert('No download link','This provider did not supply a downloadable video file.');return false;}
     if(/\.m3u8(?:$|\?)/i.test(url)){Alert.alert('Live streams cannot be saved as movie files','This provider supplies an HLS playlist, not a direct downloadable video file.');return false;}
      if(!(await canDownloadNow()))return false;
    const id=Date.now().toString()+Math.random().toString(36).slice(2,8);
    const file=(title.replace(/[^a-z0-9]+/gi,'-').slice(0,50)||'Movie')+'-'+id+'.mp4';
    const uri=(FS.documentDirectory||'')+file;
    const item:DownloadItem={id,title,uri,sourceUrl:url,requestHeaders,bytes:0,total:0,state:'downloading',...metadata};
    setItems(v=>[item,...v]);
     const task=FS.createDownloadResumable(url,uri,{headers:requestHeaders},p=>{
       const bytes=p.totalBytesWritten;
       const total=p.totalBytesExpectedToWrite>0?p.totalBytesExpectedToWrite:0;
       replace(id,x=>({...x,state:'downloading',bytes,total:total||x.total,resumeData:task.savable().resumeData}));
       void notifyProgress({id,title,bytes,total:total||item.total});
     });
    tasks.current.set(id,task);
     void task.downloadAsync().then(r=>{
       tasks.current.delete(id);
       if(r?.uri){
         replace(id,x=>({...x,state:'complete',localUri:r.uri,bytes:x.total||x.bytes}));
         void notifyComplete(title,id);
       }
     }).catch(e=>{
       tasks.current.delete(id);
       if(!String(e?.message||e).toLowerCase().includes('cancel'))replace(id,x=>({...x,state:'error',error:e?.message||'Download failed'}));
       void clearProgressNotification(id);
     });
     return true;
    },[canDownloadNow,clearProgressNotification,notifyComplete,notifyProgress,replace]);
  const updatePlaybackProgress=useCallback((id:string,seconds:number,duration:number)=>{
    if(!id||!Number.isFinite(seconds)||!Number.isFinite(duration)||duration<=0)return;
    const watchedSeconds=Math.max(0,Math.min(seconds,duration));
    const watchProgress=watchedSeconds/duration;
    setItems(current=>current.map(item=>item.id===id
      ?{...item,watchedSeconds,durationSeconds:duration,watchProgress}
      :item));
  },[]);
   const pause=useCallback(async(id:string)=>{const t=tasks.current.get(id);if(!t)return;try{const saved=await t.pauseAsync();tasks.current.delete(id);replace(id,x=>({...x,state:'paused',resumeData:saved?.resumeData}));void clearProgressNotification(id,false);}catch(e:any){replace(id,x=>({...x,state:'error',error:e?.message||'Pause failed'}));}},[clearProgressNotification,replace]);
    const resume=useCallback(async(id:string)=>{
      const item=items.find(x=>x.id===id);
      if(!item||Platform.OS==='web')return;
      if(!(await canDownloadNow()))return;
      if(!progressMilestones.current.has(id)){
        const currentPercent=item.total>0?Math.floor(item.bytes/item.total*100):0;
        progressMilestones.current.set(id,Math.min(75,Math.floor(currentPercent/25)*25));
      }
      const t=FS.createDownloadResumable(item.sourceUrl,item.uri,{headers:item.requestHeaders},p=>{
        const total=p.totalBytesExpectedToWrite>0?p.totalBytesExpectedToWrite:item.total;
        replace(id,x=>({...x,state:'downloading',bytes:p.totalBytesWritten,total,resumeData:t.savable().resumeData}));
        void notifyProgress({id,title:item.title,bytes:p.totalBytesWritten,total});
      },item.resumeData);
      tasks.current.set(id,t);
      replace(id,x=>({...x,state:'downloading',error:undefined}));
      try{
        const r=await t.resumeAsync();
        tasks.current.delete(id);
        if(r?.uri){
          replace(id,x=>({...x,state:'complete',localUri:r.uri}));
          void notifyComplete(item.title,id);
        }
      }catch(e:any){
        tasks.current.delete(id);
        replace(id,x=>({...x,state:'error',error:e?.message||'Resume failed'}));
        void clearProgressNotification(id);
      }
    },[canDownloadNow,clearProgressNotification,items,notifyComplete,notifyProgress,replace]);
   useEffect(()=>{
     if(Platform.OS==='web'||!preferencesReady||preferences.downloadNetwork==='any')return undefined;
     const enforcePolicy=(network:{type?:Network.NetworkStateType})=>{
       const stillAllowed=preferences.downloadNetwork==='wifi'
         ?network.type===Network.NetworkStateType.WIFI
         :network.type===Network.NetworkStateType.CELLULAR;
       if(!stillAllowed)for(const id of [...tasks.current.keys()])void pause(id);
     };
     void Network.getNetworkStateAsync().then(enforcePolicy).catch(()=>undefined);
     const subscription=Network.addNetworkStateListener(enforcePolicy);
     return()=>subscription.remove();
   },[pause,preferences.downloadNetwork,preferencesReady]);
   const remove=useCallback(async(id:string)=>{const t=tasks.current.get(id);if(t){try{await t.cancelAsync();}catch{}tasks.current.delete(id);}void clearProgressNotification(id);const item=items.find(x=>x.id===id);if(item){try{await FS.deleteAsync(item.localUri||item.uri,{idempotent:true});}catch{}}setItems(v=>v.filter(x=>x.id!==id));},[clearProgressNotification,items]);
  const removeAll=useCallback(()=>Alert.alert('Delete all downloads?','This permanently removes every downloaded video from this app.',[{text:'Cancel',style:'cancel'},{text:'Delete all',style:'destructive',onPress:()=>{void Promise.all(items.map(i=>remove(i.id)));}}]),[items,remove]);
    const cancel=useCallback(async(id:string)=>{
      const task=tasks.current.get(id);
      if(task){
        try{await task.cancelAsync();}catch{}
        tasks.current.delete(id);
      }
      const item=items.find(x=>x.id===id);
      if(item)try{await FS.deleteAsync(item.localUri||item.uri,{idempotent:true});}catch{}
      void clearProgressNotification(id);
      replace(id,x=>({...x,state:'cancelled',bytes:0,total:0,resumeData:undefined,localUri:undefined,error:undefined}));
    },[clearProgressNotification,items,replace]);
    const retry=useCallback(async(id:string)=>{
      const item=items.find(x=>x.id===id);
      if(!item||Platform.OS==='web')return;
      if(!(await canDownloadNow()))return;
      progressMilestones.current.delete(id);
      try{await FS.deleteAsync(item.localUri||item.uri,{idempotent:true});}catch{}
      replace(id,x=>({...x,state:'downloading',bytes:0,total:0,resumeData:undefined,localUri:undefined,error:undefined}));
       const task=FS.createDownloadResumable(item.sourceUrl,item.uri,{headers:item.requestHeaders},p=>{
         const total=p.totalBytesExpectedToWrite>0?p.totalBytesExpectedToWrite:0;
         replace(id,x=>({...x,state:'downloading',bytes:p.totalBytesWritten,total:total||x.total,resumeData:task.savable().resumeData}));
         void notifyProgress({id,title:item.title,bytes:p.totalBytesWritten,total:total||item.total});
       });
      tasks.current.set(id,task);
      try{
        const result=await task.downloadAsync();
        tasks.current.delete(id);
         if(result?.uri){replace(id,x=>({...x,state:'complete',localUri:result.uri,bytes:x.total||x.bytes}));void notifyComplete(item.title,id);}
      }catch(error:any){
        tasks.current.delete(id);
        if(!String(error?.message||error).toLowerCase().includes('cancel'))replace(id,x=>({...x,state:'error',error:error?.message||'Download failed'}));
         void clearProgressNotification(id);
      }
     },[canDownloadNow,clearProgressNotification,items,notifyComplete,notifyProgress,replace]);
    const value=useMemo(()=>({items,canStart:canDownloadNow,start,updatePlaybackProgress,pause,resume,cancel,retry,remove,removeAll}),[items,canDownloadNow,start,updatePlaybackProgress,pause,resume,cancel,retry,remove,removeAll]);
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
