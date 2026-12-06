import React,{useCallback,useEffect,useMemo,useRef,useState}from'react';
import{Alert,FlatList,Linking,Platform,Pressable,ScrollView,Text,TextInput,View}from'react-native';
import{useFocusEffect,useRouter}from'expo-router';
import AsyncStorage from'@react-native-async-storage/async-storage';
import*as DocumentPicker from'expo-document-picker';
import*as FS from'expo-file-system/legacy';
import*as MediaLibrary from'expo-media-library/next';
import{Image}from'expo-image';
import{createVideoPlayer,type VideoThumbnail}from'expo-video';
import{Ionicons}from'@expo/vector-icons';
import{useColors}from'@/hooks/useColors';
import{useFavorites}from'@/lib/Favorites';
import{createThumbnailExtractor}from'@/lib/localVideoPreview';
import{getEpisodeIdentity,groupLocalVideos,type LocalVideo}from'@/lib/localVideoLibrary';
import{Empty,Poster}from'@/lib/ui';

const KEY='moviehub-local-videos-v1';
const DEVICE_CACHE_KEY='moviehub-device-videos-v1';
const SCAN_PAGE_SIZE=100;
const RESOLVE_BATCH_SIZE=12;
type DeviceListRow=
 |{key:string;type:'folder';title:string;count:number}
 |{key:string;type:'series';title:string}
 |{key:string;type:'video';video:LocalVideo};

const extractThumbnail=createThumbnailExtractor(createVideoPlayer,Platform.OS);

function VideoPreview({uri,name,color,background,onPress}:{uri:string;name:string;color:string;background:string;onPress:()=>void}){
 const[thumbnail,setThumbnail]=useState<VideoThumbnail|null>(null);
 const[loading,setLoading]=useState(true);
  const[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  let active=true;
  setLoading(true);
   setThumbnail(null);
  void extractThumbnail(uri).then(result=>{
   if(active){setThumbnail(result);setLoading(false);}
  });
  return()=>{active=false;};
  },[uri,attempt]);
  return <View style={{width:76,height:68,position:'relative'}}>
   <Pressable onPress={onPress} accessibilityLabel={`Play ${name}`} style={{width:76,height:68,borderRadius:10,backgroundColor:background,alignItems:'center',justifyContent:'center',overflow:'hidden'}}>
    {thumbnail?<Image source={thumbnail} contentFit="cover" style={{width:76,height:68}} accessibilityLabel={`Preview of ${name}`}/>:<><Ionicons name="film-outline" size={22} color={color}/><Text style={{color,fontSize:9,marginTop:3}}>{loading?'Loading…':'No preview'}</Text></>}
    <View style={{position:'absolute',right:5,bottom:5,width:25,height:25,borderRadius:13,backgroundColor:'rgba(0,0,0,0.6)',alignItems:'center',justifyContent:'center'}}><Ionicons name="play" size={13} color="white"/></View>
   </Pressable>
   {!loading&&!thumbnail?<Pressable
    onPress={()=>setAttempt(value=>value+1)}
    accessibilityRole="button"
    accessibilityLabel={`Retry preview for ${name}`}
    testID="retry-video-preview"
    hitSlop={4}
    style={{position:'absolute',top:4,right:4,minWidth:48,height:23,paddingHorizontal:6,borderRadius:12,backgroundColor:'rgba(0,0,0,0.82)',flexDirection:'row',alignItems:'center',justifyContent:'center',gap:3}}
   ><Ionicons name="refresh" size={11} color="white"/><Text style={{color:'white',fontSize:9,fontFamily:'Inter_600SemiBold'}}>Retry</Text></Pressable>:null}
  </View>;
}

export default function Library(){
 const c=useColors(),r=useRouter();const fav=useFavorites();
 const[videos,setVideos]=useState<LocalVideo[]>([]),[deviceVideos,setDeviceVideos]=useState<LocalVideo[]>([]);
  const[tab,setTab]=useState<'saved'|'device'>('device'),[busy,setBusy]=useState(false),[scannedCount,setScannedCount]=useState(0);
 const[filter,setFilter]=useState(''),[category,setCategory]=useState<'all'|'series'|'movies'>('all');
 const[sort,setSort]=useState<'newest'|'oldest'|'name'>('newest');
 useEffect(()=>{void AsyncStorage.getItem(KEY).then(x=>{if(x)setVideos(JSON.parse(x));}).catch(()=>{});},[]);
  useEffect(()=>{
   let active=true;
   void AsyncStorage.getItem(DEVICE_CACHE_KEY).then(raw=>{
    if(!active||!raw)return;
    const parsed:unknown=JSON.parse(raw);
    if(Array.isArray(parsed))setDeviceVideos(parsed.filter((video):video is LocalVideo=>!!video&&typeof video.id==='string'&&typeof video.name==='string'&&typeof video.uri==='string'&&video.source==='device').map(video=>({
     ...video,
     modifiedAt:Number.isFinite(video.modifiedAt)?video.modifiedAt:0,
     folder:typeof video.folder==='string'&&video.folder.trim()?video.folder:'Other videos',
    })));
   }).catch(()=>{});
   return()=>{active=false;};
  },[]);
  const persist=useCallback((x:LocalVideo[])=>{setVideos(x);void AsyncStorage.setItem(KEY,JSON.stringify(x));},[]);
  const scanGeneration=useRef(0);
  const pick=useCallback(async()=>{
  if(Platform.OS==='web'){Alert.alert('Use an Android device','Local video files can be selected in the Android app.');return;}
  setBusy(true);
  try{
   const result=await DocumentPicker.getDocumentAsync({type:['video/*'],copyToCacheDirectory:true,multiple:true});
   if(result.canceled)return;
   const selected:LocalVideo[]=[];
   for(const asset of result.assets){
    const name=asset.name.replace(/[^a-z0-9._-]/gi,'-');
    const target=(FS.documentDirectory||'')+`local-${Date.now()}-${name}`;
    await FS.copyAsync({from:asset.uri,to:target});
    selected.push({id:`picked-${Date.now()}-${selected.length}`,name:asset.name,uri:target,modifiedAt:Date.now(),source:'picked',folder:'Picked files'});
   }
    setVideos(current=>{
     const next=[...selected,...current.filter(v=>!selected.some(item=>item.name.toLowerCase()===v.name.toLowerCase()))];
     void AsyncStorage.setItem(KEY,JSON.stringify(next)).catch(()=>{});
     return next;
    });
  }catch(e:any){Alert.alert('Could not add these videos',e.message||'Choose another video file.');}
  finally{setBusy(false);}
  },[]);
  const browseDevice=useCallback(async()=>{
  if(Platform.OS==='web'){Alert.alert('Use an Android device','Device video browsing is available in the Android app.');return;}
   const generation=++scanGeneration.current;
  setBusy(true);
   setScannedCount(0);
  try{
    const existingPermission=await MediaLibrary.getPermissionsAsync(false,['video']);
    const permission=existingPermission.granted?existingPermission:await MediaLibrary.requestPermissionsAsync(false,['video']);
    if(generation!==scanGeneration.current)return;
   if(!permission.granted){
    Alert.alert('Video access needed','Allow Moviehub to view videos on your device. You can also choose individual files instead.',[
     {text:'Not now',style:'cancel'},
     {text:'Choose files',onPress:()=>void pick()},
     {text:'Open Settings',onPress:()=>void Linking.openSettings()},
    ]);
    return;
   }
    const all:LocalVideo[]=[];
    for(let offset=0;;offset+=SCAN_PAGE_SIZE){
     const rows=await new MediaLibrary.Query()
      .eq(MediaLibrary.AssetField.MEDIA_TYPE,MediaLibrary.MediaType.VIDEO)
      .orderBy({key:MediaLibrary.AssetField.MODIFICATION_TIME,ascending:false})
      .limit(SCAN_PAGE_SIZE)
      .offset(offset)
      .exeForMetadata();
     if(generation!==scanGeneration.current)return;
     const resolved:(LocalVideo|null)[]=[];
     for(let batchOffset=0;batchOffset<rows.length;batchOffset+=RESOLVE_BATCH_SIZE){
      const batch=rows.slice(batchOffset,batchOffset+RESOLVE_BATCH_SIZE);
      resolved.push(...await Promise.all(batch.map(async(asset):Promise<LocalVideo|null>=>{
       if(!asset.filename)return null;
       try{
        const mediaAsset=new MediaLibrary.Asset(asset.id);
        const uri=await mediaAsset.getUri();
        let albumTitles:string[]=[];
        try{
         const albums=await mediaAsset.getAlbums();
         albumTitles=await Promise.all(albums.map(album=>album.getTitle().catch(()=>'')));
        }catch{}
        const folder=albumTitles.find(title=>title.trim())||'Other videos';
        return{id:asset.id,name:asset.filename,uri,modifiedAt:asset.modificationTime||asset.creationTime||0,source:'device',folder};
       }catch{return null;}
      })));
      if(generation!==scanGeneration.current)return;
     }
     if(generation!==scanGeneration.current)return;
     all.push(...resolved.filter((video):video is LocalVideo=>!!video));
     setScannedCount(all.length);
     setDeviceVideos([...all]);
     if(rows.length<SCAN_PAGE_SIZE)break;
    }
    if(generation!==scanGeneration.current)return;
    await AsyncStorage.setItem(DEVICE_CACHE_KEY,JSON.stringify(all));
  }catch(error){
    if(generation!==scanGeneration.current)return;
    Alert.alert('Could not refresh device videos','Your last loaded videos are still available. Check video access and try again.');
   }finally{if(generation===scanGeneration.current)setBusy(false);}
  },[pick]);
  useFocusEffect(useCallback(()=>{
   if(Platform.OS==='web')return undefined;
   void browseDevice();
   const subscription=MediaLibrary.addListener(()=>void browseDevice());
    return()=>{subscription.remove();scanGeneration.current++;};
  },[browseDevice]));
 const remove=async(v:LocalVideo)=>Alert.alert('Remove local video?',`${v.name} will be removed from your Moviehub library.`,[{text:'Cancel',style:'cancel'},{text:'Remove',style:'destructive',onPress:async()=>{try{await FS.deleteAsync(v.uri,{idempotent:true});}catch{}persist(videos.filter(x=>x.id!==v.id));}}]);
 const visibleVideos=useMemo(()=>{
   const merged=[...videos,...deviceVideos.filter(v=>!videos.some(saved=>saved.name.toLowerCase()===v.name.toLowerCase()))];
   return groupLocalVideos(merged,{search:filter,category,sort});
 },[videos,deviceVideos,filter,category,sort]);
  const deviceRows=useMemo<DeviceListRow[]>(()=>{
   const rows:DeviceListRow[]=[];
   for(const folder of visibleVideos){
    rows.push({key:`folder:${folder.folder}`,type:'folder',title:folder.folder,count:folder.count});
    for(const series of folder.series){
     rows.push({key:`series:${folder.folder}:${series.title}`,type:'series',title:series.title});
     for(const video of series.videos)rows.push({key:`video:${video.source}:${video.id}`,type:'video',video});
    }
    for(const video of folder.other)rows.push({key:`video:${video.source}:${video.id}`,type:'video',video});
   }
   return rows;
  },[visibleVideos]);
 const open=(video:LocalVideo)=>r.push({pathname:'/player',params:{title:video.name,url:video.uri,local:'1'}});
 const renderVideo=(video:LocalVideo)=>{
   const episode=getEpisodeIdentity(video.name);
   return <View key={`${video.source}-${video.id}`} style={{flexDirection:'row',alignItems:'center',padding:12,borderRadius:15,backgroundColor:c.card,gap:12}}>
    <VideoPreview uri={video.uri} name={video.name} color={c.mutedForeground} background={c.secondary} onPress={()=>open(video)}/>
   <Pressable onPress={()=>open(video)} style={{flex:1}}>
    <Text numberOfLines={2} style={{color:c.foreground,fontFamily:'Inter_600SemiBold'}}>{video.name}</Text>
      <Text style={{color:c.mutedForeground,marginTop:5,fontSize:12}}>{episode?`${episode.series} · S${String(episode.season).padStart(2,'0')} E${String(episode.episode).padStart(2,'0')}`:'Movie / video'} · {video.source==='picked'?'Saved in Moviehub':'On this device'}</Text>
   </Pressable>
   {video.source==='picked'?<Pressable onPress={()=>void remove(video)} accessibilityLabel="Remove local video" style={{padding:8}}><Ionicons name="trash-outline" size={18} color={c.mutedForeground}/></Pressable>:null}
  </View>;
   };
  const libraryHeader=<>
   <Pressable onPress={()=>r.back()} accessibilityLabel="Go back" style={{alignSelf:'flex-start',padding:8,marginBottom:12}}><Ionicons name="arrow-back" size={22} color={c.foreground}/></Pressable>
   <Text style={{fontFamily:'Outfit_800ExtraBold',fontSize:28,color:c.foreground}}>My library</Text><Text style={{color:c.mutedForeground,marginTop:4}}>Your saved films and videos on this device.</Text>
   <View style={{flexDirection:'row',backgroundColor:c.card,borderRadius:13,padding:4,marginTop:20}}>{(['saved','device'] as const).map(x=><Pressable key={x} onPress={()=>setTab(x)} style={{flex:1,alignItems:'center',padding:10,borderRadius:10,backgroundColor:tab===x?c.secondary:'transparent'}}><Text style={{color:tab===x?c.foreground:c.mutedForeground,fontFamily:'Inter_600SemiBold'}}>{x==='saved'?'Favourites':'On this device'}</Text></Pressable>)}</View>
  </>;
  if(tab==='saved')return <ScrollView style={{flex:1,backgroundColor:c.background}} contentContainerStyle={{padding:20,paddingTop:60,paddingBottom:110}}>{libraryHeader}{fav.items.length?<View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',marginTop:23}}>{fav.items.map(m=><Poster key={m.subjectId} movie={m} width={142} onPress={()=>r.push({pathname:'/movie',params:{id:String(m.subjectId),detailPath:String(m.detailPath||'')}})}/>)}</View>:<Empty icon="heart-outline" title="Keep your next watch close" subtitle="Save a film from its details page and it will appear here."/>}</ScrollView>;
  const renderListRow=({item}:{item:DeviceListRow})=>{
   if(item.type==='folder')return <View style={{flexDirection:'row',alignItems:'center',gap:8,paddingTop:15,paddingBottom:6}}><Ionicons name="folder-outline" size={17} color={c.primary}/><Text style={{color:c.foreground,fontFamily:'Inter_700Bold',fontSize:16,flex:1}}>{item.title}</Text><Text style={{color:c.mutedForeground,fontSize:11}}>{item.count}</Text></View>;
   if(item.type==='series')return <Text style={{color:c.mutedForeground,fontFamily:'Inter_600SemiBold',fontSize:13,marginTop:8,marginBottom:2}}>{item.title}</Text>;
   return renderVideo(item.video);
  };
  return <FlatList
   style={{flex:1,backgroundColor:c.background}}
   contentContainerStyle={{padding:20,paddingTop:60,paddingBottom:110}}
   data={deviceRows}
   keyExtractor={item=>item.key}
   renderItem={renderListRow}
   initialNumToRender={8}
   maxToRenderPerBatch={6}
   windowSize={5}
   removeClippedSubviews={Platform.OS==='android'}
   keyboardShouldPersistTaps="handled"
   ListHeaderComponent={<View>
    {libraryHeader}
    <View style={{flexDirection:'row',gap:9,marginTop:17}}>
     <Pressable onPress={()=>void browseDevice()} disabled={busy} testID="browse-device-videos" style={{flex:1,flexDirection:'row',justifyContent:'center',gap:7,alignItems:'center',padding:13,backgroundColor:c.primary,borderRadius:14,opacity:busy?.7:1}}><Ionicons name="refresh-outline" size={18} color="white"/><Text style={{color:'white',fontFamily:'Inter_700Bold'}}>{busy?`Scanning ${scannedCount||''}…`:'Refresh videos'}</Text></Pressable>
     <Pressable onPress={()=>void pick()} disabled={busy} testID="pick-local-video" style={{flex:1,flexDirection:'row',justifyContent:'center',gap:7,alignItems:'center',padding:13,backgroundColor:c.card,borderRadius:14,borderWidth:1,borderColor:c.border,opacity:busy?.7:1}}><Ionicons name="folder-open-outline" size={18} color={c.foreground}/><Text style={{color:c.foreground,fontFamily:'Inter_700Bold'}}>Choose files</Text></Pressable>
    </View>
    <Text style={{color:c.mutedForeground,fontSize:12,lineHeight:18,marginTop:9}}>Videos refresh automatically when this library opens and are grouped by device folder.</Text>
    <View style={{marginTop:17,borderRadius:14,backgroundColor:c.card,borderWidth:1,borderColor:c.border,paddingHorizontal:12,flexDirection:'row',alignItems:'center',gap:8}}>
     <Ionicons name="search-outline" size={18} color={c.mutedForeground}/><TextInput value={filter} onChangeText={setFilter} placeholder="Search video names or folders" placeholderTextColor={c.mutedForeground} returnKeyType="search" style={{flex:1,color:c.foreground,paddingVertical:12}}/>
    </View>
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:7,marginTop:13}}>
     {([['all','All videos'],['series','Series'],['movies','Movies & unclassified']] as const).map(([value,label])=><Pressable key={value} onPress={()=>setCategory(value)} accessibilityRole="button" accessibilityState={{selected:category===value}} style={{paddingHorizontal:12,paddingVertical:8,borderRadius:18,backgroundColor:category===value?c.primary:c.card,borderWidth:1,borderColor:category===value?c.primary:c.border}}><Text style={{color:c.foreground,fontFamily:'Inter_600SemiBold',fontSize:11}}>{label}</Text></Pressable>)}
    </ScrollView>
    <View style={{flexDirection:'row',gap:8,marginTop:10}}>
     {([['newest','Newest'],['oldest','Oldest'],['name','Name']] as const).map(([value,label])=><Pressable key={value} onPress={()=>setSort(value)} accessibilityRole="button" accessibilityState={{selected:sort===value}} style={{paddingHorizontal:10,paddingVertical:7,borderRadius:12,backgroundColor:sort===value?c.secondary:'transparent'}}><Text style={{color:sort===value?c.foreground:c.mutedForeground,fontSize:11}}>{label}</Text></Pressable>)}
    </View>
    <Text style={{color:c.mutedForeground,fontSize:11,marginTop:13}}>{deviceRows.filter(item=>item.type==='video').length} video{deviceRows.filter(item=>item.type==='video').length===1?'':'s'}</Text>
   </View>}
   ListEmptyComponent={busy?<Empty icon="videocam-outline" title="Scanning your videos" subtitle={`Loading device folders${scannedCount?` · ${scannedCount} found`:''}…`}/>:<Empty icon="folder-open-outline" title="No videos in this view" subtitle={deviceVideos.length||videos.length?'Try another search or filter.':'No videos were found. Choose files to add videos from another location.'}/>}
  />;
}
