import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useColors } from '@/hooks/useColors';
import { getMatchStartDate, Match, resolveSportsStream, SportsStream } from '@/lib/sports';

type PlaybackState = 'idle' | 'resolving' | 'playing' | 'error';

function formatCountdown(totalSeconds: number) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  const clock = `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  return days ? `${days}d ${clock}` : clock;
}

export default function SportsMatchMiniPlayer({
  match,
  streams,
  live,
  upcoming,
  loading,
  onWatch,
}: {
  match: Match;
  streams: SportsStream[];
  live: boolean;
  upcoming: boolean;
  loading: boolean;
  onWatch: (stream: SportsStream) => void;
}) {
  const colors = useColors();
  const videoViewRef = useRef<VideoView>(null);
  const requestId = useRef(0);
  const [selectedId, setSelectedId] = useState('');
  const [resolvedUrl, setResolvedUrl] = useState('');
  const [playbackState, setPlaybackState] = useState<PlaybackState>('idle');
  const [retry, setRetry] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(Platform.OS === 'web');
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [remaining, setRemaining] = useState<number | null>(null);
  const startAt = getMatchStartDate(match)?.getTime() || 0;
  const currentStream = streams.find((stream) => stream.id === selectedId) || streams[0];
  const player = useVideoPlayer(null, (instance) => {
    instance.loop = false;
    instance.muted = false;
    instance.keepScreenOnWhilePlaying = true;
  });
  const resolverKey = [
    match.id,
    match.competitionId,
    match.matchTime,
    match.startTime,
    match.matchType,
    currentStream?.id || '',
    currentStream?.channelId || '',
  ].join('|');

  useEffect(() => {
    setSelectedId('');
    setResolvedUrl('');
    setPlaybackState('idle');
    setPlaying(false);
    setAutoplayBlocked(false);
    setMuted(Platform.OS === 'web');
  }, [match.id]);

  useEffect(() => {
    if (!live || !streams.length) return;
    if (!selectedId || !streams.some((stream) => stream.id === selectedId)) {
      setSelectedId(streams[0].id);
    }
  }, [live, match.id, selectedId, streams]);

  useEffect(() => {
    if (!upcoming || !startAt) {
      setRemaining(null);
      return undefined;
    }
    const update = () => setRemaining(Math.max(0, Math.floor((startAt - Date.now()) / 1000)));
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [match.id, startAt, upcoming]);

  useEffect(() => {
    if (!live || !currentStream || !match) {
      setResolvedUrl('');
      setPlaybackState('idle');
      return undefined;
    }
    const controller = new AbortController();
    const currentRequest = ++requestId.current;
    setResolvedUrl('');
    setPlaybackState('resolving');
    setPlaying(false);
    setAutoplayBlocked(false);
    setMuted(Platform.OS === 'web');
    void resolveSportsStream(match, currentStream, controller.signal)
      .then((url) => {
        if (controller.signal.aborted || requestId.current !== currentRequest) return;
        setResolvedUrl(url);
        setPlaybackState('resolving');
      })
      .catch(() => {
        if (controller.signal.aborted || requestId.current !== currentRequest) return;
        setResolvedUrl('');
        setPlaybackState('error');
      });
    return () => controller.abort();
  }, [live, resolverKey, retry]);

  useEffect(() => {
    if (Platform.OS === 'web' || !resolvedUrl) return;
    let active = true;
    setPlaybackState('resolving');
    const statusSubscription = player.addListener('statusChange', (event) => {
      if (!active) return;
      if (event.status === 'readyToPlay') {
        setPlaybackState('playing');
        player.play();
        setPlaying(true);
      } else if (event.status === 'error') {
        setPlaybackState('error');
        setPlaying(false);
      } else if (event.status === 'loading') {
        setPlaybackState('resolving');
      }
    });
    player.muted = false;
    player.replace({ uri: resolvedUrl, contentType: 'hls' });
    return () => {
      active = false;
      statusSubscription.remove();
      player.pause();
    };
  }, [player, resolvedUrl]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !resolvedUrl) return undefined;
    const video = (videoViewRef.current as any)?.nativeRef?.current as HTMLVideoElement | undefined;
    if (!video) return undefined;
    let cancelled = false;
    let destroyHls = () => {};
    video.crossOrigin = 'anonymous';
    video.playsInline = true;
    video.muted = true;
    setMuted(true);
    const onPlaying = () => {
      setPlaybackState('playing');
      setPlaying(true);
      setAutoplayBlocked(false);
    };
    const onWaiting = () => {
      setPlaying(false);
      setPlaybackState('resolving');
    };
    video.addEventListener('playing', onPlaying);
    video.addEventListener('waiting', onWaiting);
    const attemptPlay = () => {
      void video.play().then(() => {
        if (!cancelled) {
          setPlaying(true);
          setAutoplayBlocked(false);
        }
      }).catch(() => {
        if (!cancelled) {
          video.muted = true;
          setMuted(true);
          setPlaying(false);
          setAutoplayBlocked(true);
          setPlaybackState('playing');
        }
      });
    };
    void import('hls.js').then(({ default: Hls }) => {
      if (cancelled) return;
      if (Hls.isSupported()) {
        const hls = new Hls({ enableWorker: true, lowLatencyMode: true });
        hls.on(Hls.Events.MEDIA_ATTACHED, () => hls.loadSource(resolvedUrl));
        hls.on(Hls.Events.MANIFEST_PARSED, attemptPlay);
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal || cancelled) return;
          setPlaybackState('error');
          setPlaying(false);
          hls.destroy();
        });
        hls.attachMedia(video);
        destroyHls = () => hls.destroy();
        return;
      }
      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = resolvedUrl;
        video.addEventListener('loadedmetadata', () => {
          if (!cancelled) setPlaybackState('resolving');
          attemptPlay();
        }, { once: true });
      } else {
        setPlaybackState('error');
      }
    }).catch(() => {
      if (!cancelled) setPlaybackState('error');
    });
    return () => {
      cancelled = true;
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('waiting', onWaiting);
      destroyHls();
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [resolvedUrl]);

  const togglePlay = () => {
    if (!resolvedUrl) {
      setRetry((value) => value + 1);
      return;
    }
    if (Platform.OS === 'web') {
      const video = (videoViewRef.current as any)?.nativeRef?.current as HTMLVideoElement | undefined;
      if (!video) return;
      if (playing) {
        video.pause();
        setPlaying(false);
      } else {
        void video.play().then(() => {
          setPlaying(true);
          setAutoplayBlocked(false);
        }).catch(() => {
          setAutoplayBlocked(true);
        });
      }
    } else if (playing) {
      player.pause();
      setPlaying(false);
    } else {
      player.play();
      setPlaying(true);
    }
  };

  const toggleMute = () => {
    const nextMuted = !muted;
    setMuted(nextMuted);
    if (Platform.OS === 'web') {
      const video = (videoViewRef.current as any)?.nativeRef?.current as HTMLVideoElement | undefined;
      if (!video) return;
      video.muted = nextMuted;
      if (!nextMuted) {
        void video.play().then(() => {
          setPlaying(true);
          setAutoplayBlocked(false);
        }).catch(() => {
          video.muted = true;
          setMuted(true);
          setAutoplayBlocked(true);
        });
      }
    } else {
      player.muted = nextMuted;
    }
  };

  const chooseStream = (stream: SportsStream) => {
    if (stream.id === selectedId) return;
    setSelectedId(stream.id);
  };

  return (
    <View style={[styles.shell, { backgroundColor: colors.card, borderColor: colors.border }]} testID="sports-match-mini-player">
      <View style={[styles.videoFrame, { backgroundColor: colors.background }]}>
        {resolvedUrl ? Platform.OS === 'web'
          ? <VideoView ref={videoViewRef} player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />
          : <VideoView player={player} style={StyleSheet.absoluteFill} contentFit="contain" nativeControls={false} />
          : null}
        {!resolvedUrl || playbackState === 'error' ? <View style={styles.placeholder}>
          {upcoming ? <>
            <View style={[styles.lockIcon, { backgroundColor: colors.sportsAccent + '22' }]}><Ionicons name="lock-closed" size={19} color={colors.sportsAccent} /></View>
            <Text style={[styles.lockedCopy, { color: colors.foreground }]}>Streaming is not ready yet</Text>
            {remaining !== null ? <View style={styles.countdownRow}>
              <Text style={[styles.countdownLabel, { color: colors.mutedForeground }]}>KICKOFF IN</Text>
              <Text style={[styles.countdownValue, { color: colors.foreground }]}>{formatCountdown(remaining)}</Text>
            </View> : <Text style={[styles.placeholderCaption, { color: colors.mutedForeground }]}>Kickoff time unavailable</Text>}
          </> : playbackState === 'resolving' || (loading && live) ? <>
            <ActivityIndicator size="small" color={colors.sportsAccent} />
            <Text style={[styles.placeholderCaption, { color: colors.mutedForeground }]}>Connecting to live coverage</Text>
          </> : playbackState === 'error' ? <>
            <Ionicons name="cloud-offline-outline" size={22} color={colors.mutedForeground} />
            <Text style={[styles.placeholderCaption, { color: colors.mutedForeground }]}>This live feed could not be started</Text>
            <Pressable onPress={() => setRetry((value) => value + 1)} accessibilityRole="button" accessibilityLabel="Retry live stream" testID="sports-mini-player-retry" style={styles.retryAction}>
              <Ionicons name="refresh" size={14} color={colors.sportsAccent} /><Text style={[styles.actionText, { color: colors.sportsAccent }]}>Retry feed</Text>
            </Pressable>
          </> : <>
            <Ionicons name="radio-outline" size={22} color={colors.mutedForeground} />
            <Text style={[styles.placeholderCaption, { color: colors.mutedForeground }]}>{live ? 'No live feeds are listed for this match' : 'Live playback is unavailable for this match'}</Text>
          </>}
        </View> : null}
        {resolvedUrl && playbackState !== 'error' ? <View style={styles.playerControls}>
          {(!playing || autoplayBlocked) ? <Pressable onPress={togglePlay} accessibilityRole="button" accessibilityLabel="Play live stream" testID="sports-mini-player-play" style={[styles.playControl, { backgroundColor: colors.sportsAccent }]}>
            <Ionicons name="play" size={18} color={colors.sportsAccentForeground} />
          </Pressable> : null}
          {autoplayBlocked ? <Text style={[styles.unmuteHint, { color: colors.foreground, backgroundColor: `${colors.background}CC` }]}>Tap to play</Text> : null}
          <View style={{ flex: 1 }} />
          {Platform.OS === 'web' ? <Pressable onPress={toggleMute} accessibilityRole="button" accessibilityLabel={muted ? 'Unmute live stream' : 'Mute live stream'} testID="sports-mini-player-mute" style={[styles.controlButton, { backgroundColor: `${colors.background}B8` }]}>
            <Ionicons name={muted ? 'volume-mute' : 'volume-high'} size={16} color={colors.foreground} />
          </Pressable> : null}
        </View> : null}
        {live && currentStream ? <Pressable onPress={() => onWatch(currentStream)} accessibilityRole="button" accessibilityLabel="Open live stream fullscreen" testID="sports-mini-player-expand" style={[styles.expandControl, { backgroundColor: `${colors.background}B8` }]}>
          <Ionicons name="expand-outline" size={17} color={colors.foreground} />
        </Pressable> : null}
        {resolvedUrl && playbackState === 'resolving' ? <View style={[styles.bufferOverlay, { backgroundColor: `${colors.background}30` }]}><ActivityIndicator color={colors.sportsAccent} size="small" /></View> : null}
      </View>
      <View style={[styles.playerFooter, { borderTopColor: colors.border }]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[styles.playerTitle, { color: colors.foreground }]} numberOfLines={1}>{upcoming ? 'Match coverage' : currentStream?.title || 'Live match feed'}</Text>
          <Text style={[styles.playerSubtitle, { color: colors.mutedForeground }]} numberOfLines={1}>
            {upcoming ? 'Coverage opens when the match starts' : currentStream ? [currentStream.quality, currentStream.language].filter(Boolean).join(' · ') || 'Live broadcast' : 'Sport808 match coverage'}
          </Text>
          {live && streams.length > 1 ? <ScrollView horizontal showsHorizontalScrollIndicator={false} accessibilityLabel="Available live streams" style={styles.streamSelectorScroll} contentContainerStyle={styles.streamSelector}>
            {streams.map((stream, index) => {
              const selected = (currentStream?.id || '') === stream.id;
              const label = [stream.title !== 'Live feed' ? stream.title : '', stream.quality, stream.language].filter(Boolean).join(' · ') || `Feed ${index + 1}`;
              return <Pressable key={stream.id || `${stream.channelId}-${index}`} onPress={() => chooseStream(stream)} accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={`Switch to ${stream.title}${stream.quality ? `, ${stream.quality}` : ''}`} testID={`sports-mini-player-stream-${index}`} style={[styles.streamChoice, selected ? { backgroundColor: colors.sportsAccent } : { backgroundColor: colors.secondary }]}>
                <Text style={[styles.streamChoiceText, { color: selected ? colors.sportsAccentForeground : colors.foreground }]} numberOfLines={1}>{label}</Text>
              </Pressable>;
            })}
          </ScrollView> : null}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  shell: { borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  videoFrame: { width: '100%', aspectRatio: 16 / 9, position: 'relative', overflow: 'hidden' },
  placeholder: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20, gap: 8 },
  lockIcon: { width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', marginBottom: 1 },
  lockedCopy: { fontFamily: 'Outfit_700Bold', fontSize: 14, textAlign: 'center' },
  countdownRow: { alignItems: 'center', marginTop: 4 },
  countdownLabel: { fontFamily: 'Outfit_700Bold', fontSize: 8, letterSpacing: 1.4 },
  countdownValue: { marginTop: 3, fontFamily: 'Outfit_800ExtraBold', fontSize: 18, letterSpacing: 1.3, fontVariant: ['tabular-nums'] },
  placeholderCaption: { fontFamily: 'Outfit_500Medium', fontSize: 11, textAlign: 'center' },
  retryAction: { marginTop: 3, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 7 },
  actionText: { fontFamily: 'Outfit_700Bold', fontSize: 11 },
  playerControls: { position: 'absolute', left: 9, right: 9, bottom: 9, flexDirection: 'row', alignItems: 'center', gap: 7 },
  controlButton: { width: 35, height: 35, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  playControl: { width: 38, height: 38, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  expandControl: { position: 'absolute', top: 9, right: 9, width: 35, height: 35, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  unmuteHint: { paddingHorizontal: 9, paddingVertical: 6, borderRadius: 12, overflow: 'hidden', fontFamily: 'Outfit_600SemiBold', fontSize: 10 },
  bufferOverlay: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  playerFooter: { minHeight: 57, paddingHorizontal: 12, paddingVertical: 9, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', gap: 10 },
  playerTitle: { fontFamily: 'Outfit_700Bold', fontSize: 12 },
  playerSubtitle: { marginTop: 2, fontFamily: 'Outfit_400Regular', fontSize: 9 },
  streamSelectorScroll: { marginTop: 7, maxWidth: '100%' },
  streamSelector: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingRight: 2 },
  streamChoice: { minHeight: 29, maxWidth: 170, paddingHorizontal: 9, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  streamChoiceText: { fontFamily: 'Outfit_700Bold', fontSize: 9 },
});
