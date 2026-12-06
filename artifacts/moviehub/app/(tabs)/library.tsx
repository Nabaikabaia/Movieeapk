import React,{useCallback,useEffect,useMemo,useState}from'react';
import{Alert,Linking,Platform,Pressable,ScrollView,Text,TextInput,View}from'react-native';
import{useRouter}from'expo-router';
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
import{Empty,Poster}from'@/lib/ui';

type LocalVideo={id:string;name:string;uri:string;modifiedAt:number;source:'picked'|'device'};
type EpisodeMatch={series:string;season:number;episode:number};
const KEY='moviehub-local-videos-v1';
const episodeIdentity=(name:string):EpisodeMatch|null=>{
 const clean=name.replace(/\.[^.]+$/,'');
 const match=clean.match(/^(.*?)\s*[\[({._ -]*S(\d{1,2})[._ -]*E(\d{1,3})\b/i)
  ||clean.match(/^(.*?)\s*[\[({._ -]*(\d{1,2})x(\d{1,3})\b/i);
 if(!match||!match[1].trim())return null;
 const season=Number(match[2]),episode=Number(match[3]);
 return season>0&&episode>0?{series:match[1].replace(/[._-]+/g,' ').trim(),season,episode}:null;
};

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
 const[tab,setTab]=useState<'saved'|'device'>('saved'),[busy,setBusy]=useState(false);
 const[filter,setFilter]=useState(''),[category,setCategory]=useState<'all'|'series'|'movies'>('all');
 const[sort,setSort]=useState<'newest'|'oldest'|'name'>('newest');
 useEffect(()=>{void AsyncStorage.getItem(KEY).then(x=>{if(x)setVideos(JSON.parse(x));}).catch(()=>{});},[]);
 const persist=useCallback((x:LocalVideo[])=>{setVideos(x);void AsyncStorage.setItem(KEY,JSON.stringify(x));},[]);
 const pick=async()=>{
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
    selected.push({id:`picked-${Date.now()}-${selected.length}`,name:asset.name,uri:target,modifiedAt:Date.now(),source:'picked'});
   }
   persist([...selected,...videos.filter(v=>!selected.some(item=>item.name.toLowerCase()===v.name.toLowerCase()))]);
  }catch(e:any){Alert.alert('Could not add these videos',e.message||'Choose another video file.');}
  finally{setBusy(false);}
 };
 const browseDevice=async()=>{
  if(Platform.OS==='web'){Alert.alert('Use an Android device','Device video browsing is available in the Android app.');return;}
  setBusy(true);
  try{
   const permission=await MediaLibrary.requestPermissionsAsync(false,['video']);
   if(!permission.granted){
    Alert.alert('Video access needed','Allow Moviehub to view videos on your device. You can also choose individual files instead.',[
     {text:'Not now',style:'cancel'},
     {text:'Choose files',onPress:()=>void pick()},
     {text:'Open Settings',onPress:()=>void Linking.openSettings()},
    ]);
    return;
   }
   const rows=await new MediaLibrary.Query()
    .eq(MediaLibrary.AssetField.MEDIA_TYPE,MediaLibrary.MediaType.VIDEO)
    .orderBy({key:MediaLibrary.AssetField.MODIFICATION_TIME,ascending:false})
    .limit(500)
    .exeForMetadata();
   const resolved=await Promise.all(rows.map(async(asset):Promise<LocalVideo|null>=>{
    if(!asset.filename)return null;
    try{return{id:asset.id,name:asset.filename,uri:await new MediaLibrary.Asset(asset.id).getUri(),modifiedAt:asset.modificationTime||asset.creationTime||0,source:'device'};}
    catch{return null;}
   }));
   setDeviceVideos(resolved.filter((video):video is LocalVideo=>!!video));
  }catch(error){
   Alert.alert('Could not browse device videos',error instanceof Error?error.message:'Check video access and try again.');
  }finally{setBusy(false);}
 };
 const remove=async(v:LocalVideo)=>Alert.alert('Remove local video?',`${v.name} will be removed from your Moviehub library.`,[{text:'Cancel',style:'cancel'},{text:'Remove',style:'destructive',onPress:async()=>{try{await FS.deleteAsync(v.uri,{idempotent:true});}catch{}persist(videos.filter(x=>x.id!==v.id));}}]);
 const visibleVideos=useMemo(()=>{
  const term=filter.trim().toLowerCase();
   const merged=[...videos,...deviceVideos.filter(v=>!videos.some(saved=>saved.name.toLowerCase()===v.name.toLowerCase()))]
    .filter(video=>{
     const episode=episodeIdentity(video.name);
     return !term||video.name.toLowerCase().includes(term)||!!episode?.series.toLowerCase().includes(term);
    });
   const compareVideos=(a:LocalVideo,b:LocalVideo)=>sort==='name'?a.name.localeCompare(b.name):sort==='newest'?b.modifiedAt-a.modifiedAt:a.modifiedAt-b.modifiedAt;
   const grouped=new Map<string,{title:string;videos:LocalVideo[];recent:number}>();
   const other:LocalVideo[]=[];
   for(const video of merged){
    const episode=episodeIdentity(video.name);
    if(!episode){if(category!=='series')other.push(video);continue;}
    if(category==='movies')continue;
    const key=episode.series.toLowerCase();
    const group=grouped.get(key)||{title:episode.series,videos:[],recent:0};
    group.videos.push(video);
    group.recent=Math.max(group.recent,video.modifiedAt);
    grouped.set(key,group);
   }
   const series=Array.from(grouped.values()).map(group=>({
    ...group,
    videos:group.videos.sort((a,b)=>{
     const left=episodeIdentity(a.name)!,right=episodeIdentity(b.name)!;
     return left.season-right.season||left.episode-right.episode||a.name.localeCompare(b.name);
    }),
   })).sort((a,b)=>sort==='name'?a.title.localeCompare(b.title):sort==='newest'?b.recent-a.recent:a.recent-b.recent);
   return{series,other:other.sort(compareVideos)};
 },[videos,deviceVideos,filter,category,sort]);
 const open=(video:LocalVideo)=>r.push({pathname:'/player',params:{title:video.name,url:video.uri,local:'1'}});
 const renderVideo=(video:LocalVideo)=>{
  const episode=episodeIdentity(video.name);
   return <View key={`${video.source}-${video.id}`} style={{flexDirection:'row',alignItems:'center',padding:12,borderRadius:15,backgroundColor:c.card,gap:12}}>
    <VideoPreview uri={video.uri} name={video.name} color={c.mutedForeground} background={c.secondary} onPress={()=>open(video)}/>
   <Pressable onPress={()=>open(video)} style={{flex:1}}>
    <Text numberOfLines={2} style={{color:c.foreground,fontFamily:'Inter_600SemiBold'}}>{video.name}</Text>
     <Text style={{color:c.mutedForeground,marginTop:5,fontSize:12}}>{episode?`${episode.series} · S${String(episode.season).padStart(2,'0')} E${String(episode.episode).padStart(2,'0')}`:'Unclassified video'} · {video.source==='picked'?'Saved in Moviehub':'On this device'}</Text>
   </Pressable>
   {video.source==='picked'?<Pressable onPress={()=>void remove(video)} accessibilityLabel="Remove local video" style={{padding:8}}><Ionicons name="trash-outline" size={18} color={c.mutedForeground}/></Pressable>:null}
  </View>;
  };
 const videoCount=visibleVideos.series.reduce((count,group)=>count+group.videos.length,0)+visibleVideos.other.length;
 const videoRows=videoCount?<View style={{marginTop:17,gap:17}}>
  {visibleVideos.series.length?<View style={{gap:9}}>
   <Text style={{color:c.foreground,fontFamily:'Inter_700Bold',fontSize:17}}>Series</Text>
   {visibleVideos.series.map(group=><View key={group.title} style={{gap:8}}>
    <Text style={{color:c.mutedForeground,fontFamily:'Inter_600SemiBold',fontSize:13,marginTop:5}}>{group.title}</Text>
    {group.videos.map(renderVideo)}
   </View>)}
  </View>:null}
  {visibleVideos.other.length?<View style={{gap:9}}>
   <Text style={{color:c.foreground,fontFamily:'Inter_700Bold',fontSize:17}}>Movies &amp; unclassified</Text>
   {visibleVideos.other.map(renderVideo)}
  </View>:null}
 </View>:<Empty icon="folder-open-outline" title="No videos in this view" subtitle={deviceVideos.length||videos.length?'Try another search or filter.':'Browse your device videos or choose individual files.'}/>;
 return <ScrollView style={{flex:1,backgroundColor:c.background}} contentContainerStyle={{padding:20,paddingTop:60,paddingBottom:110}} keyboardShouldPersistTaps="handled">
  <Pressable onPress={()=>r.back()} accessibilityLabel="Go back" style={{alignSelf:'flex-start',padding:8,marginBottom:12}}><Ionicons name="arrow-back" size={22} color={c.foreground}/></Pressable>
  <Text style={{fontFamily:'Outfit_800ExtraBold',fontSize:28,color:c.foreground}}>My library</Text><Text style={{color:c.mutedForeground,marginTop:4}}>Your saved films and videos on this device.</Text>
  <View style={{flexDirection:'row',backgroundColor:c.card,borderRadius:13,padding:4,marginTop:20}}>{(['saved','device'] as const).map(x=><Pressable key={x} onPress={()=>setTab(x)} style={{flex:1,alignItems:'center',padding:10,borderRadius:10,backgroundColor:tab===x?c.secondary:'transparent'}}><Text style={{color:tab===x?c.foreground:c.mutedForeground,fontFamily:'Inter_600SemiBold'}}>{x==='saved'?'Favourites':'On this device'}</Text></Pressable>)}</View>
  {tab==='saved'?fav.items.length?<View style={{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-between',marginTop:23}}>{fav.items.map(m=><Poster key={m.subjectId} movie={m} width={142} onPress={()=>r.push({pathname:'/movie',params:{id:String(m.subjectId),detailPath:String(m.detailPath||'')}})}/>)}</View>:<Empty icon="heart-outline" title="Keep your next watch close" subtitle="Save a film from its details page and it will appear here."/>:
  <>
   <View style={{flexDirection:'row',gap:9,marginTop:17}}>
    <Pressable onPress={()=>void browseDevice()} disabled={busy} testID="browse-device-videos" style={{flex:1,flexDirection:'row',justifyContent:'center',gap:7,alignItems:'center',padding:13,backgroundColor:c.primary,borderRadius:14,opacity:busy?.7:1}}><Ionicons name="videocam-outline" size={18} color="white"/><Text style={{color:'white',fontFamily:'Inter_700Bold'}}>{busy?'Scanning…':'Browse device'}</Text></Pressable>
    <Pressable onPress={()=>void pick()} disabled={busy} testID="pick-local-video" style={{flex:1,flexDirection:'row',justifyContent:'center',gap:7,alignItems:'center',padding:13,backgroundColor:c.card,borderRadius:14,borderWidth:1,borderColor:c.border,opacity:busy?.7:1}}><Ionicons name="folder-open-outline" size={18} color={c.foreground}/><Text style={{color:c.foreground,fontFamily:'Inter_700Bold'}}>Choose files</Text></Pressable>
   </View>
   <Text style={{color:c.mutedForeground,fontSize:12,lineHeight:18,marginTop:9}}>Video-only access is requested. Or choose individual files without granting library access.</Text>
   <View style={{marginTop:17,borderRadius:14,backgroundColor:c.card,borderWidth:1,borderColor:c.border,paddingHorizontal:12,flexDirection:'row',alignItems:'center',gap:8}}>
    <Ionicons name="search-outline" size={18} color={c.mutedForeground}/><TextInput value={filter} onChangeText={setFilter} placeholder="Search video names" placeholderTextColor={c.mutedForeground} returnKeyType="search" style={{flex:1,color:c.foreground,paddingVertical:12}}/>
   </View>
   <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{gap:7,marginTop:13}}>
     {([['all','All videos'],['series','Series'],['movies','Movies & unclassified']] as const).map(([value,label])=><Pressable key={value} onPress={()=>setCategory(value)} accessibilityRole="button" accessibilityState={{selected:category===value}} style={{paddingHorizontal:12,paddingVertical:8,borderRadius:18,backgroundColor:category===value?c.primary:c.card,borderWidth:1,borderColor:category===value?c.primary:c.border}}><Text style={{color:c.foreground,fontFamily:'Inter_600SemiBold',fontSize:11}}>{label}</Text></Pressable>)}
   </ScrollView>
   <View style={{flexDirection:'row',gap:8,marginTop:10}}>
    {([['newest','Newest'],['oldest','Oldest'],['name','Name']] as const).map(([value,label])=><Pressable key={value} onPress={()=>setSort(value)} accessibilityRole="button" accessibilityState={{selected:sort===value}} style={{paddingHorizontal:10,paddingVertical:7,borderRadius:12,backgroundColor:sort===value?c.secondary:'transparent'}}><Text style={{color:sort===value?c.foreground:c.mutedForeground,fontSize:11}}>{label}</Text></Pressable>)}
   </View>
    <Text style={{color:c.mutedForeground,fontSize:11,marginTop:13}}>{videoCount} video{videoCount===1?'':'s'}</Text>
   {videoRows}
  </>}
 </ScrollView>;
}
