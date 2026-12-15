import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  PanResponder,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { VideoView, isPictureInPictureSupported, useVideoPlayer } from 'expo-video';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useKeepAwake } from 'expo-keep-awake';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import * as Brightness from 'expo-brightness';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as Network from 'expo-network';
import { File } from 'expo-file-system';
import * as DocumentPicker from 'expo-document-picker';
import { useColors } from '@/hooks/useColors';
import { getPluto, getStreams, getSubtitles, Movie, verifyPluto, type Stream } from '@/lib/providers';
import { getPlutoChannelKey, getPlutoPlaybackTarget } from '@/lib/plutoChannelFavorites';
import { userSafeErrorMessage } from '@/lib/userErrors';
import { shouldShowBufferingIndicator } from '@/lib/playerBuffering';
import {
  getFreshPlutoPlaybackUrl,
  getPlutoRetryDelay,
  PLUTO_LINK_REFRESH_INTERVAL_MS,
  PLUTO_MAX_RECOVERY_ATTEMPTS,
  shouldRetryPlutoPlayback,
} from '@/lib/plutoPlaybackRecovery';
import { useDownloads } from '@/lib/Downloads';
import { useQuery } from '@tanstack/react-query';
import {
  adjustSubtitleOffset,
  adjustSubtitleFontSize,
  getSubtitleTimingTrackKey,
  findPreferredSubtitle,
  getSubtitleMediaKey,
  getActiveCaption,
  isSubtitleSeekTimeUpdateCurrent,
  parseCaptions,
  CaptionCue,
  selectLocalSubtitles,
  selectNativeSubtitles,
  selectSubtitlesOff,
  selectUrlSubtitles,
  SubtitlePosition,
  SubtitleSelection,
  SUBTITLE_COLORS,
  SUBTITLE_POSITIONS,
} from '@/lib/subtitles';
import {
  getSavedSubtitleFiles,
  getSubtitleTimingOffset,
  readSavedSubtitleText,
  removeSubtitleTimingOffset,
  removeSavedSubtitleFile,
  saveSubtitleTimingOffset,
  saveProviderSubtitle,
  type SavedSubtitleFile,
} from '@/lib/savedSubtitles';
import { NabeesOrbitMark } from '@/lib/ui';
import { MOVIEBOX_STREAM_HEADERS } from '@/lib/config';
import { attachPlutoWebPlayback } from '@/lib/plutoWebPlayback';
import { SwipeFeedbackOverlay } from '@/components/PlayerEnhancementOverlays';
import DownloadStartedSheet, { type DownloadStartedSummary } from '@/components/DownloadStartedSheet';
import { DOWNLOADING_TAB_ROUTE } from '@/lib/downloadNavigation';
import { getDownloadAudioLabel, getDownloadAudioVariantKey, normalizeDownloadResolution } from '@/lib/downloadVariants';
import { getEpisodeIdentity } from '@/lib/downloadEpisodes';
import { findNextDownloadedEpisode, isAutoplayEpisodeLoadFailure } from '@/lib/nextDownloadedEpisode';
import { useUserPreferences } from '@/lib/UserPreferences';
import { resolveSportsChannel } from '@/lib/sports';

const speedSteps = [1, 1.25, 1.5, 1.75, 2];

type PlayerRouteSource = { id: string; title: string; url: string; playback?: 'hls' | 'embed' };
type PlayerSettingsCategory = 'main' | 'quality' | 'language' | 'speed' | 'display' | 'info';

function parsePlayerSources(input?: string | string[]): PlayerRouteSource[] {
  const value = Array.isArray(input) ? input[0] : input;
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((source): source is PlayerRouteSource =>
        !!source
        && typeof source.url === 'string'
        && /^https?:\/\//i.test(source.url)
        && (source.playback === undefined || source.playback === 'hls' || source.playback === 'embed'),
      )
      .slice(0, 6);
  } catch {
    return [];
  }
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const value = Math.floor(seconds);
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor((value % 3600) / 60);
  const remainder = value % 60;
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(remainder).padStart(2, '0')}`
    : `${minutes}:${String(remainder).padStart(2, '0')}`;
}

function formatBytes(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

function BufferMark() {
  return <NabeesOrbitMark size={70} />;
}

export default function Player() {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: viewportWidth, height: viewportHeight } = useWindowDimensions();
  const isLandscape = viewportWidth > viewportHeight;
  const portraitStageHeight = Math.round(Math.min(viewportWidth * 9 / 16, viewportHeight * 0.46));
  const viewportWidthRef = useRef(viewportWidth);
  const viewportHeightRef = useRef(viewportHeight);
  viewportWidthRef.current = viewportWidth;
  viewportHeightRef.current = viewportHeight;
  const params = useLocalSearchParams<{
    title?: string;
    episodeTitle?: string;
    episodeNumbers?: string;
    posterUrl?: string;
    url?: string;
    id?: string;
    detailPath?: string;
    seriesKey?: string;
    season?: string;
    episode?: string;
    subjectType?: string;
    quality?: string;
    audio?: string;
    subtitleUrl?: string;
    subtitleLanguage?: string;
    local?: string;
    partial?: string;
    downloadId?: string;
    channelId?: string;
    channelKey?: string;
    channelName?: string;
    sportMatchId?: string;
    sportChannelId?: string;
    sportLeagueId?: string;
    sportMatchTime?: string;
    sportMatchType?: string;
    sportStreamLabel?: string;
    sportStreamQuality?: string;
    kind?: string;
    live?: string;
    sources?: string | string[];
  }>();
  const initialUrl = String(params.url || '');
  const mediaKind = String(params.kind || '').toLowerCase();
  const isPluto = mediaKind === 'pluto';
  const isPlutoHlsWeb = isPluto && Platform.OS === 'web';
  const isSportsLive = mediaKind === 'sports';
  const isSportsHlsWeb = isSportsLive && Platform.OS === 'web';
  const isLive = params.live === '1' || !!params.channelId || isSportsLive || mediaKind === 'pluto';
  const isSportsContent = mediaKind === 'sports' || mediaKind.startsWith('sports-');
  const routeSources = parsePlayerSources(params.sources);
  const title = String(params.title || 'Now playing');
  const { items: downloadItems, start, updatePlaybackProgress } = useDownloads();
  const { preferences, setPreferredSubtitleLanguage, setAutoplayNextDownloadedEpisode } = useUserPreferences();
  const isLocal = params.local === '1';
  const isPartialDownload = params.partial === '1';
  const activeDownload = downloadItems.find((item) => item.id === String(params.downloadId || ''));
  const subtitleMediaKey = getSubtitleMediaKey(
    String(params.id || activeDownload?.sourceSubjectId || activeDownload?.seriesKey || activeDownload?.baseTitle || title),
    mediaKind,
    Number(params.season || activeDownload?.season || 1),
    Number(params.episode || activeDownload?.episode || 1),
    String(params.downloadId || ''),
  );
  const episodeNumbers = String(params.episodeNumbers || '')
    .split(',')
    .map((value) => Number(value))
    .filter((value) => Number.isFinite(value) && value > 0);
  const activeEpisodeIndex = episodeNumbers.indexOf(Number(params.episode || 0));
  const previousEpisode = activeEpisodeIndex > 0 ? episodeNumbers[activeEpisodeIndex - 1] : undefined;
  const nextEpisode = activeEpisodeIndex >= 0 && activeEpisodeIndex < episodeNumbers.length - 1
    ? episodeNumbers[activeEpisodeIndex + 1]
    : undefined;
  const [url, setUrl] = useState(initialUrl);
  const [failure, setFailure] = useState('');
  const [autoplayRecoveryState, setAutoplayRecoveryState] = useState<'none' | 'available' | 'stopped'>('none');
  const [sportsStreamResolving, setSportsStreamResolving] = useState(false);
  const [plutoRetry, setPlutoRetry] = useState(0);
  const [plutoReconnecting, setPlutoReconnecting] = useState(isPluto && !initialUrl);
  const [playing, setPlaying] = useState(false);
  const [playerStatus, setPlayerStatus] = useState<'idle' | 'loading' | 'readyToPlay' | 'error'>('idle');
  const [sportsStreamRetry, setSportsStreamRetry] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [bufferedTime, setBufferedTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [videoFit, setVideoFit] = useState<'contain' | 'cover'>('contain');
  const [volume, setVolume] = useState(1);
  const [brightness, setBrightness] = useState(0.5);
  const [brightnessAvailable, setBrightnessAvailable] = useState(false);
  const [swipeFeedback, setSwipeFeedback] = useState<'brightness' | 'volume' | null>(null);
  const [playerNotice, setPlayerNotice] = useState('');
  const [downloadStarted, setDownloadStarted] = useState<DownloadStartedSummary | null>(null);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsCategory, setSettingsCategory] = useState<PlayerSettingsCategory>('main');
  const [controlsLocked, setControlsLocked] = useState(false);
  const [selectedQuality, setSelectedQuality] = useState(String(params.quality || ''));
  const [subtitleSelection, setSubtitleSelection] = useState<SubtitleSelection>(() => {
    const initialSubtitleUrl = String(params.subtitleUrl || '');
    return initialSubtitleUrl
      ? selectUrlSubtitles(initialSubtitleUrl, String(params.subtitleLanguage || ''))
      : selectSubtitlesOff();
  });
  const [fetchedSubtitleTracks, setFetchedSubtitleTracks] = useState<Stream['subtitles']>([]);
  const [subtitleTracksLoading, setSubtitleTracksLoading] = useState(false);
  const [subtitleTracksError, setSubtitleTracksError] = useState('');
  const [nativeSubtitleTracks, setNativeSubtitleTracks] = useState<any[]>([]);
  const [subtitleLoadError, setSubtitleLoadError] = useState('');
  const [subtitleTimingError, setSubtitleTimingError] = useState('');
  const [savedSubtitleFiles, setSavedSubtitleFiles] = useState<SavedSubtitleFile[]>([]);
  const autoSubtitleAppliedKeyRef = useRef('');
  const [savingSubtitleUrl, setSavingSubtitleUrl] = useState('');
  const [subtitleUrlModalOpen, setSubtitleUrlModalOpen] = useState(false);
  const [subtitleUrlInput, setSubtitleUrlInput] = useState('');
  const [subtitleUrlError, setSubtitleUrlError] = useState('');
  const [subtitleFontSize, setSubtitleFontSize] = useState(17);
  const [subtitleOffsetSeconds, setSubtitleOffsetSeconds] = useState(0);
  const [loadedSubtitleTimingKey, setLoadedSubtitleTimingKey] = useState('');
  const [subtitleColor, setSubtitleColor] = useState('#ffffff');
  const [subtitlePosition, setSubtitlePosition] = useState<SubtitlePosition>('bottom');
  const [orientationSupported, setOrientationSupported] = useState(false);
  const [landscapeLocked, setLandscapeLocked] = useState(false);
  const pipSupported = Platform.OS !== 'web' && isPictureInPictureSupported();
  const [trackWidth, setTrackWidth] = useState(1);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubTime, setScrubTime] = useState(0);
  const [seekFeedback, setSeekFeedback] = useState<'back' | 'forward' | null>(null);
  const [captions, setCaptions] = useState<CaptionCue[]>([]);
  const [captionSelection, setCaptionSelection] = useState<SubtitleSelection | null>(null);
  const [subtitleLoading, setSubtitleLoading] = useState(false);
  const [audioTracks, setAudioTracks] = useState<any[]>([]);
  const [activeAudioId, setActiveAudioId] = useState(String(params.audio || 'auto'));
  const subtitleUrl = subtitleSelection.source === 'provider' || subtitleSelection.source === 'url'
    ? subtitleSelection.url
    : '';
  const subtitleLanguage = subtitleSelection.source === 'native'
    ? subtitleSelection.language
    : subtitleSelection.source === 'off' ? '' : subtitleSelection.language;
  const activeNativeSubtitleId = subtitleSelection.source === 'native' ? subtitleSelection.trackId : 'off';
  const subtitleTimingTrackKey = getSubtitleTimingTrackKey(subtitleSelection);
  const subtitleTimingStorageKey = subtitleMediaKey && subtitleTimingTrackKey
    ? `${subtitleMediaKey}\u0000${subtitleTimingTrackKey}`
    : '';
  const effectiveSubtitleOffsetSeconds = loadedSubtitleTimingKey === subtitleTimingStorageKey
    ? subtitleOffsetSeconds
    : 0;
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const surfaceTapTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const seekFeedbackTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingSeekTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const swipeFeedbackTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastSurfaceTap = useRef<{ at: number; zone: 'left' | 'center' | 'right' } | null>(null);
  const lastSurfaceGestureEnd = useRef(0);
  const videoViewRef = useRef<VideoView>(null);
  const subtitleFetchRequestIdRef = useRef(0);
  const activeUrlRef = useRef(url);
  const routeSourcesRef = useRef(routeSources);
  const triedSourcesRef = useRef(new Set<string>());
  const lastProgressSavedRef = useRef(0);
  const resumedDownloadRef = useRef('');
  const autoplayContextRef = useRef<any>(null);
  const autoplayCompletionRef = useRef('');
  const failedAutoplayUrlRef = useRef('');
  const autoplayStoppedRef = useRef(false);
  const currentTimeRef = useRef(currentTime);
  const pendingSeekTimeRef = useRef<number | null>(null);
  const durationRef = useRef(duration);
  const trackWidthRef = useRef(trackWidth);
  const isLiveRef = useRef(isLive);
  const isSportsLiveRef = useRef(isSportsLive);
  const scrubTimeRef = useRef(scrubTime);
  const playerRef = useRef<any>(null);
  const plutoRetryAttemptsRef = useRef(0);
  const plutoRetryTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const plutoVerifyInFlightRef = useRef(false);
  const plutoBackgroundRefreshInFlightRef = useRef(false);
  const plutoLatestPlaybackRef = useRef<{ url: string; refreshedAt: number } | null>(null);
  const plutoFailedUrlRef = useRef('');
  const plutoLastProgressAtRef = useRef(Date.now());
  const plutoLastPositionRef = useRef(0);
  const plutoHealthySinceRef = useRef(0);
  const plutoManuallyPausedRef = useRef(false);
  const queuePlutoReconnectRef = useRef<() => void>(() => undefined);
  const autoplayAfterLoadRef = useRef('');
  const seekStartRef = useRef(0);
  const surfaceGestureStart = useRef<{ x: number; brightness: number; volume: number; type: 'brightness' | 'volume' } | null>(null);
  const brightnessRef = useRef(brightness);
  const volumeRef = useRef(volume);
  const brightnessOriginalRef = useRef<number | null>(null);
  const brightnessChangeQueueRef = useRef<Promise<void>>(Promise.resolve());
  const originalOrientationLockRef = useRef<ScreenOrientation.OrientationLock | null>(null);
  const orientationChangedRef = useRef(false);
  const brightnessAvailableRef = useRef(brightnessAvailable);
  const controlsLockedRef = useRef(controlsLocked);
  const settingsOpenRef = useRef(settingsOpen);
  activeUrlRef.current = url;
  routeSourcesRef.current = routeSources;
  currentTimeRef.current = currentTime;
  durationRef.current = duration;
  trackWidthRef.current = trackWidth;
  isLiveRef.current = isLive;
  isSportsLiveRef.current = isSportsLive;
  scrubTimeRef.current = scrubTime;
  brightnessRef.current = brightness;
  volumeRef.current = volume;
  brightnessAvailableRef.current = brightnessAvailable;
  controlsLockedRef.current = controlsLocked;
  settingsOpenRef.current = settingsOpen;
  autoplayContextRef.current = {
    enabled: preferences.autoplayNextDownloadedEpisode
      && mediaKind === 'series'
      && (!isPartialDownload || activeDownload?.state === 'complete'),
    completionKey: `${String(params.downloadId || params.id || title)}|${Number(params.season || activeDownload?.season || 0)}|${Number(params.episode || activeDownload?.episode || 0)}|${url}`,
    items: downloadItems,
    current: {
      seriesKey: activeDownload?.seriesKey || (params.seriesKey ? String(params.seriesKey) : undefined) || (params.id ? String(params.id) : undefined),
      seriesTitle: activeDownload?.seriesTitle || title,
      season: Number(params.season || activeDownload?.season || 0),
      episode: Number(params.episode || activeDownload?.episode || 0),
      audioVariantKey: activeDownload?.audioVariantKey,
      resolution: activeDownload?.resolution || selectedQuality,
    },
  };

  const applyBrightness = (nextValue: number) => {
    if (!brightnessAvailableRef.current) return;
    const next = Math.max(0, Math.min(1, nextValue));
    brightnessRef.current = next;
    setBrightness(next);
    brightnessChangeQueueRef.current = brightnessChangeQueueRef.current
      .catch(() => undefined)
      .then(() => Brightness.setBrightnessAsync(next))
      .catch(() => {
        brightnessAvailableRef.current = false;
        setBrightnessAvailable(false);
        setPlayerNotice('Brightness control is unavailable on this device.');
      });
  };

  const playerSource = (sourceUrl: string) => isLive
    ? { uri: sourceUrl, contentType: 'hls' as const }
    : /^https?:\/\//i.test(sourceUrl)
      ? Platform.OS === 'web'
        ? sourceUrl
        : { uri: sourceUrl, headers: MOVIEBOX_STREAM_HEADERS }
      : sourceUrl;

  const queuePlutoReconnect = (immediate = false, resetAttempts = false) => {
    if (!isPluto) return;
    if (resetAttempts) {
      plutoRetryAttemptsRef.current = 0;
      if (plutoRetryTimerRef.current) clearTimeout(plutoRetryTimerRef.current);
      plutoRetryTimerRef.current = undefined;
    }
    if (plutoRetryTimerRef.current || plutoVerifyInFlightRef.current) return;
    if (plutoRetryAttemptsRef.current >= PLUTO_MAX_RECOVERY_ATTEMPTS) {
      setPlutoReconnecting(false);
      setFailure('This live channel stopped responding. Try again or choose another channel.');
      return;
    }
    const attempt = ++plutoRetryAttemptsRef.current;
    setFailure('');
    setPlutoReconnecting(true);
    plutoFailedUrlRef.current = activeUrlRef.current;
    setUrl('');
    plutoLastProgressAtRef.current = Date.now();
    plutoLastPositionRef.current = 0;
    plutoHealthySinceRef.current = 0;
    plutoRetryTimerRef.current = setTimeout(() => {
      plutoRetryTimerRef.current = undefined;
      setPlutoRetry((current) => current + 1);
    }, immediate ? 0 : getPlutoRetryDelay(attempt));
  };
  queuePlutoReconnectRef.current = () => queuePlutoReconnect();

  const resolveLatestPlutoPlayback = async () => {
    const channelId = String(params.channelId || '').trim();
    if (channelId) return verifyPluto(channelId);

    const stableKey = String(params.channelKey || '').trim();
    const channelName = String(params.channelName || title).trim().toLocaleLowerCase();
    const currentUrl = String(params.url || initialUrl).trim();
    if (!stableKey && !channelName) {
      if (currentUrl) return currentUrl;
      throw new Error('Pluto channel details are unavailable.');
    }

    try {
      const channels = await getPluto();
      const channel = channels.find((item: any) => stableKey && getPlutoChannelKey(item) === stableKey)
        || channels.find((item: any) => String(item.name || item.title || '').trim().toLocaleLowerCase() === channelName);
      const playback = channel ? getPlutoPlaybackTarget(channel) : undefined;
      if (playback?.channelId) return await verifyPluto(playback.channelId);
      if (playback?.url) return playback.url;
    } catch {
      // A still-valid direct URL is a useful recovery path while the feed is unavailable.
    }
    if (currentUrl) return currentUrl;
    throw new Error('Pluto channel details are unavailable.');
  };

  useKeepAwake();

  useEffect(() => {
    const channelId = String(params.sportChannelId || '');
    if (!isSportsLive || initialUrl || !channelId) return undefined;
    let active = true;
    setSportsStreamResolving(true);
    setFailure('');
    setPlayerStatus('loading');
    void resolveSportsChannel({
      channelId,
      leagueId: String(params.sportLeagueId || ''),
      matchTime: Number(params.sportMatchTime || 0),
      matchType: Number(params.sportMatchType || 0),
    }).then((resolvedUrl) => {
      if (!active) return;
      activeUrlRef.current = resolvedUrl;
      setUrl(resolvedUrl);
    }).catch(() => {
      if (!active) return;
      setFailure('This live match stream could not be started. Return to Match Center and try another feed.');
      setPlayerStatus('error');
    }).finally(() => {
      if (active) setSportsStreamResolving(false);
    });
    return () => {
      active = false;
    };
  }, [
    initialUrl,
    isSportsLive,
    params.sportChannelId,
    params.sportLeagueId,
    params.sportMatchTime,
    params.sportMatchType,
    sportsStreamRetry,
  ]);

  const sourceQuery = useQuery({
    queryKey: ['player-sources', params.id, params.season, params.episode],
    queryFn: async () => {
      const sources = await getStreams({
        subjectId: String(params.id),
        title,
        subjectType: Number(params.subjectType || 0),
        detailPath: String(params.detailPath || ''),
      } as Movie, Number(params.season || 0), Number(params.episode || 0));
      if (!sources.length) throw new Error('This title currently has no available playback sources.');
      return sources;
    },
    enabled: !!params.id,
    retry: false,
  });

  useEffect(() => {
    if (!sourceQuery.data?.length) return;
    if (url) {
      const current = sourceQuery.data.find((stream) => stream.url === url);
      if (current && !selectedQuality) setSelectedQuality(current.quality);
      return;
    }
    const requestedQuality = Number(String(params.quality || '').replace(/[^\d]/g, ''));
    const preferred = sourceQuery.data.find((stream) => Number(stream.quality) === requestedQuality) || sourceQuery.data[0];
    setUrl(preferred.url);
    setSelectedQuality(preferred.quality);
  }, [url, sourceQuery.data, params.quality, selectedQuality]);

  useEffect(() => {
    if (!isPluto || (!params.channelId && plutoRetry === 0)) {
      if (isPluto) setPlutoReconnecting(false);
      return undefined;
    }
    let cancelled = false;
    plutoVerifyInFlightRef.current = true;
    setPlutoReconnecting(true);
    const cachedUrl = getFreshPlutoPlaybackUrl(plutoLatestPlaybackRef.current);
    const prefetchedUrl = cachedUrl && cachedUrl !== plutoFailedUrlRef.current ? cachedUrl : undefined;
    void (prefetchedUrl ? Promise.resolve(prefetchedUrl) : resolveLatestPlutoPlayback())
      .then((streamUrl) => {
        if (cancelled) return;
        plutoLatestPlaybackRef.current = { url: streamUrl, refreshedAt: Date.now() };
        setUrl(streamUrl);
        setFailure('');
        setPlutoReconnecting(false);
        plutoLastProgressAtRef.current = Date.now();
        plutoLastPositionRef.current = 0;
        plutoHealthySinceRef.current = 0;
      })
      .catch(() => {
        if (cancelled) return;
        plutoVerifyInFlightRef.current = false;
        queuePlutoReconnectRef.current();
      })
      .finally(() => {
        if (!cancelled) plutoVerifyInFlightRef.current = false;
      });
    return () => {
      cancelled = true;
      plutoVerifyInFlightRef.current = false;
    };
  }, [isPluto, params.channelId, params.channelKey, params.channelName, params.url, initialUrl, title, plutoRetry]);

  useEffect(() => {
    if (!isPluto || !url || !playing || plutoManuallyPausedRef.current) return undefined;
    let cancelled = false;
    const refreshPlaybackLink = async () => {
      if (plutoBackgroundRefreshInFlightRef.current || plutoVerifyInFlightRef.current) return;
      plutoBackgroundRefreshInFlightRef.current = true;
      try {
        const freshUrl = await resolveLatestPlutoPlayback();
        if (!cancelled && freshUrl) {
          plutoLatestPlaybackRef.current = { url: freshUrl, refreshedAt: Date.now() };
        }
      } catch {
        // Keep the current stream playing; a background refresh failure is not a playback failure.
      } finally {
        plutoBackgroundRefreshInFlightRef.current = false;
      }
    };
    const timer = setInterval(() => { void refreshPlaybackLink(); }, PLUTO_LINK_REFRESH_INTERVAL_MS);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [isPluto, url, playing, params.channelId, params.channelKey, params.channelName, params.url, initialUrl, title]);

  const player = useVideoPlayer(url && !isPlutoHlsWeb && !isSportsHlsWeb ? playerSource(url) : null, (instance) => {
    instance.loop = false;
    instance.keepScreenOnWhilePlaying = true;
    instance.staysActiveInBackground = pipSupported;
  });
  playerRef.current = player;
  useEffect(() => {
    if (!isPlutoHlsWeb || !url) return undefined;
    const video = (videoViewRef.current as any)?.nativeRef?.current as HTMLVideoElement | undefined;
    if (!video) return undefined;

    setPlayerStatus('loading');
    const onPlaying = () => {
      setPlayerStatus('readyToPlay');
      setPlutoReconnecting(false);
      setFailure('');
    };
    const onWaiting = () => setPlayerStatus('loading');
    video.addEventListener('playing', onPlaying);
    video.addEventListener('waiting', onWaiting);
    const detach = attachPlutoWebPlayback(video, url, () => queuePlutoReconnectRef.current());

    return () => {
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('waiting', onWaiting);
      detach();
    };
  }, [isPlutoHlsWeb, url]);
  useEffect(() => {
    if (!isSportsHlsWeb || !url) return undefined;
    const video = (videoViewRef.current as any)?.nativeRef?.current as HTMLVideoElement | undefined;
    if (!video) return undefined;

    let cancelled = false;
    let detach: () => void = () => {};
    setFailure('');
    setPlayerStatus('loading');
    video.crossOrigin = 'anonymous';
    video.playsInline = true;
    const onPlaying = () => {
      setPlayerStatus('readyToPlay');
      setPlaying(true);
      setFailure('');
    };
    const onWaiting = () => setPlayerStatus('loading');
    video.addEventListener('playing', onPlaying);
    video.addEventListener('waiting', onWaiting);

    void import('hls.js').then(({ default: Hls }) => {
      if (cancelled) return;
      if (Hls.isSupported()) {
        const hls = new Hls({ enableWorker: true, lowLatencyMode: true });
        hls.on(Hls.Events.MEDIA_ATTACHED, () => hls.loadSource(url));
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (cancelled) return;
          setPlayerStatus('readyToPlay');
          void video.play().catch(() => setPlaying(false));
        });
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (!data.fatal || cancelled) return;
          setFailure('This live match stream could not be loaded. Return to Match Center and try another feed.');
          setPlayerStatus('error');
          setPlaying(false);
        });
        hls.attachMedia(video);
        detach = () => hls.destroy();
        return;
      }

      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = url;
        video.addEventListener('loadedmetadata', () => {
          if (cancelled) return;
          setPlayerStatus('readyToPlay');
          void video.play().catch(() => setPlaying(false));
        }, { once: true });
        return;
      }

      setFailure('This browser cannot play the live match stream.');
      setPlayerStatus('error');
    }).catch(() => {
      if (cancelled) return;
      setFailure('This live match stream could not be loaded. Return to Match Center and try another feed.');
      setPlayerStatus('error');
    });

    return () => {
      cancelled = true;
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('waiting', onWaiting);
      detach();
      video.pause();
      video.removeAttribute('src');
      video.load();
    };
  }, [isSportsHlsWeb, url]);
  const seekToTime = (targetTime: number) => {
    const activePlayer = playerRef.current;
    if (!activePlayer || !Number.isFinite(targetTime)) return;

    const maxTime = Number.isFinite(durationRef.current) && durationRef.current > 0
      ? durationRef.current
      : targetTime;
    const boundedTime = Math.max(0, Math.min(maxTime, targetTime));
    pendingSeekTimeRef.current = boundedTime;
    currentTimeRef.current = boundedTime;
    setCurrentTime(boundedTime);
    activePlayer.currentTime = boundedTime;

    if (pendingSeekTimer.current) clearTimeout(pendingSeekTimer.current);
    pendingSeekTimer.current = setTimeout(() => {
      pendingSeekTimeRef.current = null;
      pendingSeekTimer.current = undefined;
      const actualTime = Number(activePlayer.currentTime);
      if (!Number.isFinite(actualTime)) return;
      currentTimeRef.current = actualTime;
      setCurrentTime(actualTime);
    }, 1800);
  };
  const seekPanResponder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_event, gesture) =>
      !isLiveRef.current &&
      durationRef.current > 0 &&
      Math.abs(gesture.dx) > 5 &&
      Math.abs(gesture.dx) > Math.abs(gesture.dy),
    onPanResponderGrant: () => {
      seekStartRef.current = currentTimeRef.current;
      scrubTimeRef.current = currentTimeRef.current;
      setScrubTime(currentTimeRef.current);
      setIsScrubbing(true);
      setControlsVisible(true);
    },
    onPanResponderMove: (_event, gesture) => {
      const nextTime = Math.max(0, Math.min(
        durationRef.current,
        seekStartRef.current + (gesture.dx / Math.max(1, trackWidthRef.current)) * durationRef.current,
      ));
      scrubTimeRef.current = nextTime;
      setScrubTime(nextTime);
    },
    onPanResponderRelease: () => {
      if (durationRef.current > 0 && Number.isFinite(scrubTimeRef.current)) {
        seekToTime(scrubTimeRef.current);
      }
      setIsScrubbing(false);
    },
    onPanResponderTerminate: () => setIsScrubbing(false),
  })).current;
  const surfaceGestureResponder = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponderCapture: (_event, gesture) =>
      !controlsLockedRef.current &&
      !settingsOpenRef.current &&
      Math.abs(gesture.dy) > 14 &&
      Math.abs(gesture.dy) > Math.abs(gesture.dx) * 1.25,
    onPanResponderGrant: (event, gesture) => {
      const x = Number.isFinite(event.nativeEvent.locationX) ? event.nativeEvent.locationX : gesture.x0;
      const type = x < viewportWidthRef.current / 2 ? 'brightness' : 'volume';
      surfaceGestureStart.current = {
        x,
        brightness: brightnessRef.current,
        volume: volumeRef.current,
        type,
      };
      setControlsVisible(true);
      setSwipeFeedback(type);
      setPlayerNotice('');
    },
    onPanResponderMove: (_event, gesture) => {
      const start = surfaceGestureStart.current;
      if (!start) return;
      const amount = -gesture.dy / Math.max(1, viewportHeightRef.current) * 0.85;
      if (start.type === 'volume') {
        const next = Math.max(0, Math.min(1, start.volume + amount));
        volumeRef.current = next;
        setVolume(next);
      } else if (brightnessAvailableRef.current) {
        applyBrightness(start.brightness + amount);
      }
      if (swipeFeedbackTimer.current) clearTimeout(swipeFeedbackTimer.current);
    },
    onPanResponderRelease: () => {
      if (!surfaceGestureStart.current) return;
      lastSurfaceGestureEnd.current = Date.now();
      surfaceGestureStart.current = null;
      if (swipeFeedbackTimer.current) clearTimeout(swipeFeedbackTimer.current);
      swipeFeedbackTimer.current = setTimeout(() => setSwipeFeedback(null), 900);
    },
    onPanResponderTerminate: () => {
      surfaceGestureStart.current = null;
      lastSurfaceGestureEnd.current = Date.now();
      if (swipeFeedbackTimer.current) clearTimeout(swipeFeedbackTimer.current);
      swipeFeedbackTimer.current = setTimeout(() => setSwipeFeedback(null), 900);
    },
  })).current;

  useEffect(() => {
    let active = true;
    void Brightness.isAvailableAsync()
      .then(async (available) => {
        if (!active) return;
        if (!available) {
          setBrightnessAvailable(false);
          return;
        }
        const initial = await Brightness.getBrightnessAsync();
        brightnessOriginalRef.current = initial;
        if (active) {
          brightnessRef.current = initial;
          brightnessAvailableRef.current = true;
          setBrightness(initial);
          setBrightnessAvailable(true);
        }
      })
      .catch(() => {
        if (active) setBrightnessAvailable(false);
      });
    return () => {
      active = false;
      const original = brightnessOriginalRef.current;
      if (original !== null) {
        void brightnessChangeQueueRef.current
          .catch(() => undefined)
          .then(() => Brightness.setBrightnessAsync(original))
          .catch(() => undefined);
      }
    };
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.all([
      ScreenOrientation.supportsOrientationLockAsync(ScreenOrientation.OrientationLock.LANDSCAPE),
      ScreenOrientation.getOrientationLockAsync(),
    ]).then(([supported, originalLock]) => {
      if (!active) return;
      setOrientationSupported(Platform.OS !== 'web' && supported);
      originalOrientationLockRef.current = originalLock;
    }).catch(() => {
      if (active) setOrientationSupported(false);
    });
    return () => {
      active = false;
      if (!orientationChangedRef.current) return;
      const originalLock = originalOrientationLockRef.current;
      if (originalLock === null || originalLock === ScreenOrientation.OrientationLock.OTHER || originalLock === ScreenOrientation.OrientationLock.UNKNOWN) {
        void ScreenOrientation.unlockAsync().catch(() => undefined);
      } else {
        void ScreenOrientation.lockAsync(originalLock).catch(() => ScreenOrientation.unlockAsync().catch(() => undefined));
      }
    };
  }, []);

  useEffect(() => {
    const downloadId = String(params.downloadId || '');
    const timeSub = player.addListener('timeUpdate', (event) => {
      const pendingSeekTime = pendingSeekTimeRef.current;
      const isCurrentSeekUpdate = isSubtitleSeekTimeUpdateCurrent(pendingSeekTime, event.currentTime);
      if (isCurrentSeekUpdate) {
        if (pendingSeekTime !== null) {
          pendingSeekTimeRef.current = event.currentTime;
        }
        currentTimeRef.current = event.currentTime;
        setCurrentTime(event.currentTime);
      }
      setBufferedTime(event.bufferedPosition);
      setDuration(player.duration);
      if (isPluto && event.currentTime > plutoLastPositionRef.current + 0.1) {
        plutoLastPositionRef.current = event.currentTime;
        plutoLastProgressAtRef.current = Date.now();
        if (!plutoHealthySinceRef.current) plutoHealthySinceRef.current = Date.now();
        if (Date.now() - plutoHealthySinceRef.current >= 30_000) {
          plutoRetryAttemptsRef.current = 0;
          plutoHealthySinceRef.current = Date.now();
        }
      }
      if (downloadId && event.currentTime - lastProgressSavedRef.current >= 5) {
        lastProgressSavedRef.current = event.currentTime;
        updatePlaybackProgress(downloadId, event.currentTime, player.duration);
      }
    });
    const statusSub = player.addListener('statusChange', (event) => {
      setPlayerStatus(event.status);
      if (event.status === 'readyToPlay' && failedAutoplayUrlRef.current === activeUrlRef.current) {
        failedAutoplayUrlRef.current = '';
        autoplayStoppedRef.current = false;
        setAutoplayRecoveryState('none');
      }
      if (event.status === 'readyToPlay' && activeUrlRef.current === autoplayAfterLoadRef.current) {
        autoplayAfterLoadRef.current = '';
        player.play();
      }
      if (event.status === 'error') {
        if (isPluto) {
          queuePlutoReconnectRef.current();
          return;
        }
        const failedUrl = activeUrlRef.current;
        if (isAutoplayEpisodeLoadFailure(
          failedUrl,
          autoplayAfterLoadRef.current,
          failedAutoplayUrlRef.current,
        )) {
          autoplayAfterLoadRef.current = '';
          failedAutoplayUrlRef.current = failedUrl;
          setAutoplayRecoveryState(autoplayStoppedRef.current ? 'stopped' : 'available');
          setFailure(autoplayStoppedRef.current
            ? 'This downloaded episode could not be opened. Autoplay is off; retry this file or choose another download.'
            : 'The next downloaded episode could not be opened. Its saved file may be missing or damaged.');
          return;
        }
        const fallback = routeSourcesRef.current.find(
          (source) => source.url !== failedUrl && !triedSourcesRef.current.has(source.url),
        );
        if (fallback) {
          triedSourcesRef.current.add(failedUrl);
          setFailure('');
          setUrl(fallback.url);
          player.replace(playerSource(fallback.url));
          player.play();
          return;
        }
        setFailure(isLiveRef.current
          ? isSportsLiveRef.current
            ? 'This live match stream is unavailable right now. Return to Match Center to try another match.'
            : 'This live channel could not be played. It may be offline; try again or choose another channel.'
          : userSafeErrorMessage(
            event.error?.message,
            'This video could not be played. Try another source or check your connection.',
          ));
      }
    });
    const playSub = player.addListener('playingChange', (event) => {
      setPlaying(event.isPlaying);
      if (isPluto && event.isPlaying) {
        plutoLastProgressAtRef.current = Date.now();
        plutoLastPositionRef.current = Number(player.currentTime) || 0;
        if (!plutoHealthySinceRef.current) plutoHealthySinceRef.current = Date.now();
      }
    });
    const audioSub = player.addListener('availableAudioTracksChange', (event) => {
      setAudioTracks(event.availableAudioTracks || []);
    });
    const subtitlesSub = player.addListener('availableSubtitleTracksChange', (event) => {
      setNativeSubtitleTracks(event.availableSubtitleTracks || []);
    });
    const selectedSubtitleSub = player.addListener('subtitleTrackChange', (event) => {
      const track = event.subtitleTrack;
      setSubtitleSelection((current) => {
        if (track) {
          return selectNativeSubtitles(
            String(track.id || track.label || track.language || 'native'),
            String(track.label || track.language || 'Embedded subtitles'),
          );
        }
        return current.source === 'native' ? selectSubtitlesOff() : current;
      });
    });
    player.timeUpdateEventInterval = 0.5;
    setAudioTracks(player.availableAudioTracks || []);
    setNativeSubtitleTracks(player.availableSubtitleTracks || []);
    if (player.subtitleTrack) {
      const track = player.subtitleTrack;
      setSubtitleSelection((current) => current.source === 'off'
        ? selectNativeSubtitles(
            String(track.id || track.label || track.language || 'native'),
            String(track.label || track.language || 'Embedded subtitles'),
          )
        : current);
    }
    setPlayerStatus(player.status);
    setPlaying(player.playing);
    setDuration(player.duration);
    return () => {
      timeSub.remove();
      if (pendingSeekTimer.current) clearTimeout(pendingSeekTimer.current);
      pendingSeekTimer.current = undefined;
      pendingSeekTimeRef.current = null;
      statusSub.remove();
      playSub.remove();
      audioSub.remove();
      subtitlesSub.remove();
      selectedSubtitleSub.remove();
    };
  }, [isPluto, player, params.downloadId, updatePlaybackProgress]);

  useEffect(() => {
    if (!isPluto || !url || plutoReconnecting || failure) return undefined;
    const monitor = setInterval(() => {
      if (plutoRetryTimerRef.current || plutoVerifyInFlightRef.current) return;
      const now = Date.now();
      if (!shouldRetryPlutoPlayback({
        status: playerStatus,
        isPlaying: player.playing,
        userPaused: plutoManuallyPausedRef.current,
        elapsedSinceProgressMs: now - plutoLastProgressAtRef.current,
      })) return;
      queuePlutoReconnectRef.current();
    }, 3_000);
    return () => clearInterval(monitor);
  }, [failure, isPluto, player, playerStatus, plutoReconnecting, url]);

  useEffect(() => {
    const playToEndSub = player.addListener('playToEnd', () => {
      const context = autoplayContextRef.current;
      if (!context?.enabled || autoplayCompletionRef.current === context.completionKey) return;
      autoplayCompletionRef.current = context.completionKey;

      const nextEpisode = findNextDownloadedEpisode(context.items, context.current);
      const identity = nextEpisode ? getEpisodeIdentity(nextEpisode) : null;
      const nextUrl = nextEpisode?.localUri || nextEpisode?.uri;
      if (!nextEpisode || !identity || !nextUrl) return;

      const season = identity.season || 1;
      const episode = identity.episode || 1;
      triedSourcesRef.current.clear();
      activeUrlRef.current = nextUrl;
      autoplayAfterLoadRef.current = nextUrl;
      failedAutoplayUrlRef.current = nextUrl;
      autoplayStoppedRef.current = false;
      setAutoplayRecoveryState('none');
      setUrl(nextUrl);
      setSelectedQuality(nextEpisode.resolution || '');
      setActiveAudioId('auto');
      setCurrentTime(0);
      setBufferedTime(0);
      setFailure('');
      setSubtitleSelection(selectSubtitlesOff());
      setSubtitleOffsetSeconds(0);
      setControlsVisible(true);
      setPlayerNotice(`Up next · S${String(season).padStart(2, '0')} E${String(episode).padStart(2, '0')}`);
      setTimeout(() => setPlayerNotice(''), 2600);
      router.setParams({
        title: identity.seriesTitle,
        episodeTitle: identity.episodeTitle || `Episode ${String(episode).padStart(2, '0')}`,
        season: String(season),
        episode: String(episode),
        kind: 'series',
        seriesKey: nextEpisode.seriesKey || identity.seriesKey,
        id: String(nextEpisode.sourceSubjectId || nextEpisode.seriesKey || params.id || ''),
        detailPath: String(nextEpisode.sourceDetailPath || nextEpisode.seriesDetailPath || params.detailPath || ''),
        subjectType: '2',
        quality: nextEpisode.resolution || '',
        audio: 'auto',
        subtitleUrl: '',
        subtitleLanguage: '',
        sources: '',
        url: nextUrl,
        local: '1',
        partial: '0',
        downloadId: nextEpisode.id,
      });
    });
    return () => playToEndSub.remove();
  }, [player, router, params.id, params.detailPath]);

  useEffect(() => {
    player.volume = volume;
  }, [player, volume]);

  const requestedAudio = String(params.audio || '');
  useEffect(() => {
    if (subtitleSelection.source === 'local') {
      const parsed = parseCaptions(subtitleSelection.text);
      setCaptions(parsed);
      setCaptionSelection(subtitleSelection);
      setSubtitleLoading(false);
      setSubtitleLoadError(parsed.length ? '' : 'No supported SRT or WebVTT captions were found in that file.');
      return undefined;
    }
    if (subtitleSelection.source !== 'provider' && subtitleSelection.source !== 'url') {
      setCaptions([]);
      setCaptionSelection(null);
      setSubtitleLoading(false);
      setSubtitleLoadError('');
      return undefined;
    }
    const selectedUrl = subtitleSelection.url;
    let cancelled = false;
    setSubtitleLoading(true);
    setSubtitleLoadError('');
    void fetch(selectedUrl)
      .then((response) => {
        if (!response.ok) throw new Error('Subtitle download failed');
        return response.text();
      })
      .then((text) => {
        if (!cancelled) {
          const parsed = parseCaptions(text);
          setCaptions(parsed);
          setCaptionSelection(subtitleSelection);
          setSubtitleLoadError(parsed.length ? '' : 'No supported SRT or WebVTT captions were found at that address.');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCaptions([]);
          setCaptionSelection(null);
          setSubtitleLoadError('Could not load those subtitles. Check the address and try again.');
        }
      })
      .finally(() => { if (!cancelled) setSubtitleLoading(false); });
    return () => { cancelled = true; };
  }, [subtitleSelection]);

  useEffect(() => {
    let active = true;
    setSubtitleOffsetSeconds(0);
    setLoadedSubtitleTimingKey('');
    setSubtitleTimingError('');
    if (!subtitleMediaKey || !subtitleTimingTrackKey || !subtitleTimingStorageKey) {
      return () => { active = false; };
    }
    void getSubtitleTimingOffset(subtitleMediaKey, subtitleTimingTrackKey)
      .then((offset) => {
        if (!active) return;
        setSubtitleOffsetSeconds(offset);
        setLoadedSubtitleTimingKey(subtitleTimingStorageKey);
      })
      .catch(() => {
        if (!active) return;
        setLoadedSubtitleTimingKey(subtitleTimingStorageKey);
        setSubtitleTimingError('Saved caption timing could not be loaded from this device.');
      });
    return () => { active = false; };
  }, [subtitleMediaKey, subtitleTimingTrackKey, subtitleTimingStorageKey]);

  useEffect(() => {
    if (!requestedAudio || requestedAudio === 'auto' || !audioTracks.length) return;
    const selected = audioTracks.find((track) =>
      [track.id, track.code, track.language, track.label, track.name].some((value) => String(value || '') === requestedAudio),
    );
    if (!selected) return;
    if (player.audioTrack?.id !== selected.id) player.audioTrack = selected;
    setActiveAudioId(String(selected.id || selected.label || selected.language || 'auto'));
  }, [audioTracks, player, requestedAudio]);

  useEffect(() => {
    if (!url || isSportsHlsWeb) return;
    setFailure('');
    setControlsVisible(true);
    if (isPluto) {
      plutoLastProgressAtRef.current = Date.now();
      plutoLastPositionRef.current = Number(player.currentTime) || 0;
      plutoHealthySinceRef.current = 0;
      plutoManuallyPausedRef.current = false;
    }
    player.play();
  }, [isPluto, isSportsHlsWeb, player, url]);

  useEffect(() => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    if (!controlsVisible || !playing || settingsOpen || isScrubbing) return undefined;
    hideTimer.current = setTimeout(() => setControlsVisible(false), 3500);
    return () => { if (hideTimer.current) clearTimeout(hideTimer.current); };
  }, [controlsVisible, playing, settingsOpen, isScrubbing]);

  useEffect(() => () => {
    if (hideTimer.current) clearTimeout(hideTimer.current);
    if (surfaceTapTimer.current) clearTimeout(surfaceTapTimer.current);
    if (seekFeedbackTimer.current) clearTimeout(seekFeedbackTimer.current);
    if (swipeFeedbackTimer.current) clearTimeout(swipeFeedbackTimer.current);
    if (plutoRetryTimerRef.current) clearTimeout(plutoRetryTimerRef.current);
  }, []);

  const subtitleOptions = [...new Map(
    [
      ...(sourceQuery.data || []).flatMap((stream) => stream.subtitles || []),
      ...(fetchedSubtitleTracks || []),
    ]
      .filter((subtitle) => !!subtitle.url)
      .map((subtitle) => [subtitle.url, subtitle]),
  ).values()];
  useEffect(() => {
    subtitleFetchRequestIdRef.current += 1;
    setFetchedSubtitleTracks([]);
    setSubtitleTracksError('');
    setSubtitleTracksLoading(false);
  }, [subtitleMediaKey]);
  useEffect(() => {
    let active = true;
    setSavedSubtitleFiles([]);
    setSubtitleLoadError('');
    if (autoSubtitleAppliedKeyRef.current !== subtitleMediaKey) {
      autoSubtitleAppliedKeyRef.current = '';
    }
    if (!subtitleMediaKey) return undefined;
    void (async () => {
      try {
        const files = await getSavedSubtitleFiles(subtitleMediaKey);
        if (!active) return;
        setSavedSubtitleFiles(files);
        const preferred = findPreferredSubtitle(files, preferences.preferredSubtitleLanguage);
        if (!preferred || autoSubtitleAppliedKeyRef.current === subtitleMediaKey) return;
        const content = await readSavedSubtitleText(preferred);
        if (!parseCaptions(content).length || !active) return;
        autoSubtitleAppliedKeyRef.current = subtitleMediaKey;
        setSubtitleSelection((current) => (
          current.source === 'off' ? selectLocalSubtitles(content, preferred.language) : current
        ));
      } catch {
        if (active) setSubtitleLoadError('Saved subtitles could not be listed on this device.');
      }
    })();
    return () => { active = false; };
  }, [subtitleMediaKey, preferences.preferredSubtitleLanguage]);
  const progress = duration > 0 && Number.isFinite(duration) ? Math.min(1, currentTime / duration) : 0;
  const bufferedProgress = duration > 0 && Number.isFinite(duration) ? Math.min(1, bufferedTime / duration) : 0;
  const subtitleTimingDescription = effectiveSubtitleOffsetSeconds === 0
    ? 'captions are in sync'
    : `captions appear ${Math.abs(effectiveSubtitleOffsetSeconds)} seconds ${effectiveSubtitleOffsetSeconds > 0 ? 'later' : 'earlier'}`;
  const isBuffering = shouldShowBufferingIndicator({
    url,
    status: playerStatus,
    failure,
    playing,
    currentTime,
    duration,
  });
  const activeCaption = getActiveCaption(
    subtitleSelection,
    captions,
    currentTime,
    captionSelection,
    effectiveSubtitleOffsetSeconds,
  );
  const subtitleTimingLoaded = !!subtitleTimingStorageKey && loadedSubtitleTimingKey === subtitleTimingStorageKey;
  const canAdjustSubtitleOffset = subtitleTimingLoaded && (subtitleSelection.source === 'local'
    || subtitleSelection.source === 'provider'
    || subtitleSelection.source === 'url');
  const showSubtitleLoading = subtitleSelection.source === 'local' || subtitleSelection.source === 'url' || subtitleSelection.source === 'provider'
    ? subtitleLoading
    : false;
  const activeVideoTrack = player.videoTrack;
  const videoDimensions = activeVideoTrack?.size
    ? `${activeVideoTrack.size.width} × ${activeVideoTrack.size.height}`
    : 'Not reported by this stream';
  const videoFormat = activeVideoTrack?.mimeType || 'Not reported by this stream';
  const partialStatus = isPartialDownload
    ? activeDownload?.state === 'complete'
      ? `OFFLINE COPY READY · ${formatBytes(activeDownload.bytes || activeDownload.total)}`
      : `${formatBytes(activeDownload?.bytes || 0)} DOWNLOADED · ${activeDownload?.state === 'paused' ? 'DOWNLOAD PAUSED' : 'MORE ARRIVING'}`
    : params.kind === 'series'
      ? `S${String(params.season || 1).padStart(2, '0')} · E${String(params.episode || 1).padStart(2, '0')}${params.episodeTitle ? ` · ${String(params.episodeTitle)}` : ''}`
      : isLocal ? 'PLAYING FROM THIS DEVICE' : params.kind ? `${String(params.kind).toUpperCase()} · NABEES MOVIEHUB` : 'NABEES MOVIEHUB';
  const displayedFailure = failure && isPartialDownload && activeDownload?.state !== 'complete'
    ? activeDownload?.state === 'downloading'
      ? 'This video needs a little more of the file before it can play. The download is still running.'
      : 'This downloaded portion may need more data to start. Continue the download, then retry from here.'
    : failure;

  const stopDownloadedEpisodeAutoplay = () => {
    autoplayStoppedRef.current = true;
    autoplayAfterLoadRef.current = '';
    autoplayContextRef.current = { ...autoplayContextRef.current, enabled: false };
    setAutoplayNextDownloadedEpisode(false);
    setAutoplayRecoveryState('stopped');
    setFailure('This downloaded episode could not be opened. Autoplay is now off; retry this file or choose another episode from Downloads.');
  };

  useEffect(() => {
    lastProgressSavedRef.current = 0;
    resumedDownloadRef.current = '';
  }, [params.downloadId]);

  useEffect(() => {
    const downloadId = String(params.downloadId || '');
    const savedSeconds = activeDownload?.watchedSeconds || 0;
    if (!downloadId || !savedSeconds || resumedDownloadRef.current === downloadId) return;
    if (playerStatus !== 'readyToPlay' || !Number.isFinite(duration) || duration <= 0) return;
    resumedDownloadRef.current = downloadId;
    if (savedSeconds < duration - 8) {
      player.currentTime = savedSeconds;
      setCurrentTime(savedSeconds);
    }
  }, [activeDownload?.watchedSeconds, duration, params.downloadId, player, playerStatus]);

  const chooseAudio = (track?: any) => {
    if (!track) {
      player.audioTrack = null;
      setActiveAudioId('auto');
    } else {
      player.audioTrack = track;
      setActiveAudioId(String(track.id || track.label || track.language || 'auto'));
    }
    setSettingsOpen(false);
    revealControls();
  };

  const chooseQuality = (stream: NonNullable<typeof sourceQuery.data>[number]) => {
    setSelectedQuality(stream.quality);
    setUrl(stream.url);
    player.replace(playerSource(stream.url));
    player.play();
    setFailure('');
    setSettingsOpen(false);
    revealControls();
  };

  const chooseLiveSource = (source: PlayerRouteSource) => {
    triedSourcesRef.current.clear();
    setUrl(source.url);
    player.replace(playerSource(source.url));
    player.play();
    setSelectedQuality('');
    setFailure('');
    setSettingsOpen(false);
    revealControls();
  };

  const changeSubtitleOffset = (change: number) => {
    if (!canAdjustSubtitleOffset) return;
    const next = adjustSubtitleOffset(effectiveSubtitleOffsetSeconds, change);
    setSubtitleOffsetSeconds(next);
    setSubtitleTimingError('');
    void saveSubtitleTimingOffset(subtitleMediaKey, subtitleTimingTrackKey, next)
      .catch(() => setSubtitleTimingError('Caption timing could not be saved on this device.'));
  };

  const resetSubtitleOffset = () => {
    if (!canAdjustSubtitleOffset) return;
    setSubtitleOffsetSeconds(0);
    setSubtitleTimingError('');
    void removeSubtitleTimingOffset(subtitleMediaKey, subtitleTimingTrackKey)
      .catch(() => setSubtitleTimingError('Caption timing could not be reset on this device.'));
  };

  const downloadSubtitleTrack = async (subtitle: { language: string; code: string; url: string }) => {
    if (!subtitleMediaKey || savingSubtitleUrl) {
      if (!subtitleMediaKey) setSubtitleLoadError('This video could not be linked to a saved subtitle file.');
      return;
    }
    setSavingSubtitleUrl(subtitle.url);
    setSubtitleLoading(true);
    setSubtitleLoadError('');
    try {
      const network = await Network.getNetworkStateAsync().catch(() => null);
      if (network?.isConnected === false || network?.isInternetReachable === false) {
        const offlineMessage = 'You’re offline. Connect to the internet and try again to download subtitles.';
        setSubtitleLoadError(offlineMessage);
        setSubtitleTracksError(offlineMessage);
        return;
      }
      const result = await saveProviderSubtitle({
        mediaKey: subtitleMediaKey,
        mediaTitle: title,
        language: subtitle.language,
        code: subtitle.code,
        sourceUrl: subtitle.url,
      });
      setSavedSubtitleFiles((current) => [
        result.file,
        ...current.filter((file) => !(
          file.language.toLocaleLowerCase() === result.file.language.toLocaleLowerCase()
          && file.code.toLocaleLowerCase() === result.file.code.toLocaleLowerCase()
        )),
      ]);
      player.subtitleTrack = null;
      setSubtitleSelection(selectLocalSubtitles(result.content, result.file.language));
      setSubtitleLoadError('');
      setSubtitleTracksError('');
      setSettingsOpen(false);
      revealControls();
    } catch {
      const message = 'The subtitle could not be downloaded. Check your connection and try again.';
      setSubtitleLoadError(message);
      setSubtitleTracksError(message);
    } finally {
      setSubtitleLoading(false);
      setSavingSubtitleUrl('');
    }
  };

  const fetchSubtitleTracks = async () => {
    const requestId = ++subtitleFetchRequestIdRef.current;
    setFetchedSubtitleTracks([]);
    setSubtitleTracksLoading(true);
    setSubtitleTracksError('');

    try {
      const network = await Network.getNetworkStateAsync().catch(() => null);
      if (requestId !== subtitleFetchRequestIdRef.current) return;
      if (network?.isConnected === false || network?.isInternetReachable === false) {
        setSubtitleTracksError('You’re offline. Connect to the internet and try again to load subtitles.');
        return;
      }

      const subjectId = String(params.id || activeDownload?.sourceSubjectId || activeDownload?.seriesKey || '');
      if (!subjectId) {
        setSubtitleTracksError('Subtitle details are unavailable for this video. Reopen it from its title page and try again.');
        return;
      }

      let streams = sourceQuery.data || [];
      if (!streams.length) {
        const refreshed = await sourceQuery.refetch();
        streams = refreshed.data || [];
      }
      if (requestId !== subtitleFetchRequestIdRef.current) return;

      const stream = streams.find((item) => item.url === url)
        || streams.find((item) => String(item.quality) === selectedQuality)
        || streams[0];
      if (!stream) {
        setSubtitleTracksError('Could not find a playback source to check for subtitles. Try again in a moment.');
        return;
      }

      const media: Movie = {
        subjectId,
        subjectType: Number(params.subjectType || (mediaKind === 'series' ? 2 : 1)),
        title,
        detailPath: String(params.detailPath || activeDownload?.sourceDetailPath || ''),
      };
      const tracks = await getSubtitles(
        media,
        stream,
        Number(params.season || activeDownload?.season || 0),
        Number(params.episode || activeDownload?.episode || 0),
      );
      if (requestId !== subtitleFetchRequestIdRef.current) return;
      setFetchedSubtitleTracks(tracks || []);
      if (!tracks?.length) setSubtitleTracksError('No subtitles were found for this movie or episode.');
    } catch {
      if (requestId === subtitleFetchRequestIdRef.current) {
        setSubtitleTracksError('Subtitles could not be loaded. Check your connection and try again.');
      }
    } finally {
      if (requestId === subtitleFetchRequestIdRef.current) setSubtitleTracksLoading(false);
    }
  };

  const chooseSavedSubtitle = async (file: SavedSubtitleFile) => {
    setSubtitleLoading(true);
    setSubtitleLoadError('');
    try {
      const content = await readSavedSubtitleText(file);
      if (!parseCaptions(content).length) {
        setSubtitleLoadError('No supported SRT or WebVTT captions were found in that saved file.');
        return;
      }
      player.subtitleTrack = null;
      setSubtitleSelection(selectLocalSubtitles(content, file.language));
      setSubtitleLoadError('');
      setSettingsOpen(false);
      revealControls();
    } catch (error) {
      setSubtitleLoadError(userSafeErrorMessage(error, 'That saved subtitle could not be opened.'));
    } finally {
      setSubtitleLoading(false);
    }
  };

  const deleteSavedSubtitle = async (file: SavedSubtitleFile) => {
    try {
      await removeSavedSubtitleFile(file.id);
      setSavedSubtitleFiles((current) => current.filter((item) => item.id !== file.id));
      if (subtitleSelection.source === 'local' && subtitleSelection.language === file.language) {
        setSubtitleSelection(selectSubtitlesOff());
      }
    } catch {
      setSubtitleLoadError('The saved subtitle could not be removed from this device.');
    }
  };

  const setPreferredLanguage = (language: string) => {
    setPreferredSubtitleLanguage(language);
    setPlayerNotice(language
      ? `${language} will be saved with future video downloads when the provider supplies it.`
      : 'Automatic subtitle downloads are off.');
    setTimeout(() => setPlayerNotice(''), 2600);
  };

  const chooseNativeSubtitle = (track?: any) => {
    const trackId = track ? String(track.id || track.label || track.language || 'native') : 'off';
    player.subtitleTrack = track || null;
    setSubtitleSelection(track
      ? selectNativeSubtitles(trackId, String(track.label || track.language || 'Embedded subtitles'))
      : selectSubtitlesOff());
    setSubtitleLoadError('');
    setSettingsOpen(false);
    revealControls();
  };

  const importSubtitleFile = async () => {
    setSubtitleLoadError('');
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['application/x-subrip', 'text/vtt', 'text/plain'],
        copyToCacheDirectory: true,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      if (!/\.(srt|vtt)$/i.test(asset.name)) {
        setSubtitleLoadError('Choose an SRT or WebVTT subtitle file.');
        return;
      }
      if (asset.size && asset.size > 5 * 1024 * 1024) {
        setSubtitleLoadError('Subtitle files must be smaller than 5 MB.');
        return;
      }
      setSubtitleLoading(true);
      const content = await new File(asset.uri).text();
      const parsed = parseCaptions(content);
      if (!parsed.length) {
        setSubtitleLoadError('No supported SRT or WebVTT captions were found in that file.');
        return;
      }
      player.subtitleTrack = null;
      setSubtitleSelection(selectLocalSubtitles(content, asset.name.replace(/\.(srt|vtt)$/i, '')));
      setSubtitleLoadError('');
      setSettingsOpen(false);
      revealControls();
    } catch {
      setSubtitleLoadError('Could not read that subtitle file. Choose it again and retry.');
    } finally {
      setSubtitleLoading(false);
    }
  };

  const applySubtitleUrl = () => {
    const value = subtitleUrlInput.trim();
    try {
      const parsed = new URL(value);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('Unsupported protocol');
      setSubtitleUrlError('');
      player.subtitleTrack = null;
      setSubtitleSelection(selectUrlSubtitles(value, 'Online subtitles'));
      setSubtitleUrlModalOpen(false);
      setSettingsOpen(false);
      revealControls();
    } catch {
      setSubtitleUrlError('Enter a valid http or https subtitle address.');
    }
  };

  const rotateToLandscape = async () => {
    try {
      if (!orientationSupported) throw new Error('Landscape rotation is not available on this device.');
      if (originalOrientationLockRef.current === null) {
        originalOrientationLockRef.current = await ScreenOrientation.getOrientationLockAsync();
      }
      await ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.LANDSCAPE);
      orientationChangedRef.current = true;
      setLandscapeLocked(true);
    } catch {
      setPlayerNotice('Landscape rotation is not available on this device.');
      setTimeout(() => setPlayerNotice(''), 2600);
    }
  };
  const restorePlayerOrientation = async () => {
    try {
      const originalLock = originalOrientationLockRef.current;
      if (originalLock === null || originalLock === ScreenOrientation.OrientationLock.OTHER || originalLock === ScreenOrientation.OrientationLock.UNKNOWN) {
        await ScreenOrientation.unlockAsync();
      } else {
        await ScreenOrientation.lockAsync(originalLock);
      }
      orientationChangedRef.current = false;
      setLandscapeLocked(false);
    } catch {
      setPlayerNotice('Could not restore the previous screen orientation.');
      setTimeout(() => setPlayerNotice(''), 2600);
    }
  };
  const enterPictureInPicture = async () => {
    try {
      await videoViewRef.current?.startPictureInPicture();
    } catch {
      setPlayerNotice('Picture-in-picture is not available right now.');
      setTimeout(() => setPlayerNotice(''), 2600);
    }
  };

  const chooseSpeed = (nextSpeed: number) => {
    setSpeed(nextSpeed);
    player.playbackRate = nextSpeed;
    setSettingsOpen(false);
    revealControls();
  };

  const revealControls = () => {
    setControlsVisible(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    if (playing) hideTimer.current = setTimeout(() => setControlsVisible(false), 3500);
  };
  const openSettings = (category: PlayerSettingsCategory = 'main') => {
    setSettingsCategory(category);
    setSettingsOpen(true);
    revealControls();
    if (category === 'language') void fetchSubtitleTracks();
  };
  const showPlayerHelp = () => {
    setPlayerNotice('Tap once to show controls. Double-tap either side to skip 10 seconds.');
    revealControls();
    setTimeout(() => setPlayerNotice(''), 2800);
  };
  const togglePlayback = () => {
    revealControls();
    if (isPluto) {
      plutoManuallyPausedRef.current = playing;
      if (!playing) plutoLastProgressAtRef.current = Date.now();
    }
    if (playing) player.pause();
    else player.play();
  };
  const handleVideoSurfaceTap = (event: GestureResponderEvent) => {
    if (controlsLocked) return;
    if (Date.now() - lastSurfaceGestureEnd.current < 360) return;
    if (settingsOpen) {
      setSettingsOpen(false);
      return;
    }

    const tapX = Number.isFinite(event.nativeEvent.locationX)
      ? event.nativeEvent.locationX
      : viewportWidth / 2;
    const zone = tapX < viewportWidth * 0.34
      ? 'left'
      : tapX > viewportWidth * 0.66
        ? 'right'
        : 'center';
    const now = Date.now();
    const previousTap = lastSurfaceTap.current;

    if (previousTap && now - previousTap.at <= 280 && previousTap.zone === zone) {
      if (surfaceTapTimer.current) clearTimeout(surfaceTapTimer.current);
      surfaceTapTimer.current = undefined;
      lastSurfaceTap.current = null;

      if (zone === 'center') {
        togglePlayback();
      } else if (!isLive) {
        const direction = zone === 'left' ? -1 : 1;
        seekToTime(currentTimeRef.current + direction * 10);
        setSeekFeedback(direction < 0 ? 'back' : 'forward');
        if (seekFeedbackTimer.current) clearTimeout(seekFeedbackTimer.current);
        seekFeedbackTimer.current = setTimeout(() => setSeekFeedback(null), 700);
        revealControls();
      } else {
        revealControls();
      }
      return;
    }

    lastSurfaceTap.current = { at: now, zone };
    if (surfaceTapTimer.current) clearTimeout(surfaceTapTimer.current);
    surfaceTapTimer.current = setTimeout(() => {
      lastSurfaceTap.current = null;
      surfaceTapTimer.current = undefined;
      controlsVisible ? setControlsVisible(false) : revealControls();
    }, 280);
  };
  const seekTo = (x: number) => {
    if (duration > 0 && Number.isFinite(duration) && !isLive) {
      seekToTime(Math.max(0, Math.min(duration, (x / trackWidth) * duration)));
      revealControls();
    }
  };
  const statusText = displayedFailure || sourceQuery.error?.message || (sourceQuery.isFetching ? 'Finding the best stream…' : 'This video is unavailable.');
  const retryPlayback = () => {
    setFailure('');
    if (isPluto) {
      queuePlutoReconnect(true, true);
    } else if (isSportsLive && params.sportChannelId) {
      setUrl('');
      setSportsStreamRetry((attempt) => attempt + 1);
    } else if (params.channelId) {
      setUrl('');
      setPlutoRetry((attempt) => attempt + 1);
    } else {
      void sourceQuery.refetch();
    }
  };
  const downloadCurrentVideo = async () => {
    if (!url || isLocal || isPartialDownload || isSportsContent) return;
    const sourceStream = sourceQuery.data?.find((stream) => stream.url === url)
      || sourceQuery.data?.find((stream) => String(stream.quality) === selectedQuality)
      || sourceQuery.data?.[0];
    const isSeriesDownload = mediaKind === 'series';
    const season = Number(params.season || 1);
    const episode = Number(params.episode || 1);
    const episodeTitle = String(params.episodeTitle || `Episode ${String(episode).padStart(2, '0')}`);
    const baseTitle = isSeriesDownload ? `${title} S${season} E${episode} · ${episodeTitle}` : title;
    const audioVariantKey = getDownloadAudioVariantKey(activeAudioId, audioTracks);
    const audioLabel = getDownloadAudioLabel(activeAudioId, audioTracks);
    const resolution = normalizeDownloadResolution(selectedQuality || sourceStream?.quality || params.quality || '');
    const sourceSubjectId = String(params.id || '');
    const sourceDetailPath = String(params.detailPath || '');
    const metadata = {
      ...(isSeriesDownload ? {
        seriesKey: sourceSubjectId || sourceDetailPath || title,
        seriesTitle: title,
        seriesDetailPath: sourceDetailPath,
        season,
        episode,
        episodeTitle,
      } : {}),
      posterUrl: String(params.posterUrl || ''),
      sourceSubjectId,
      sourceDetailPath,
      baseTitle,
      audioVariantKey,
      audioLabel,
      resolution,
      sourceKind: sourceStream?.sourceKind,
      sourceLabel: sourceStream?.sourceKind === 'fallback' ? 'Backup' : 'MovieBox',
    };
    const audioSuffix = audioVariantKey === 'auto' ? '' : ` · ${audioLabel}`;
    try {
      const started = await start(`${baseTitle}${audioSuffix} · ${selectedQuality || sourceStream?.quality || 'Auto'}`, url, metadata, sourceStream?.headers);
      if (!started) return;
      let subtitleDetails = '';
      if (preferences.preferredSubtitleLanguage && sourceStream) {
        try {
          let subtitleTracks = sourceStream.subtitles || [];
          if (!subtitleTracks.length && sourceSubjectId) {
            subtitleTracks = await getSubtitles({
              subjectId: sourceSubjectId,
              title,
              subjectType: Number(params.subjectType || (isSeriesDownload ? 2 : 1)),
              detailPath: sourceDetailPath,
            } as Movie, sourceStream, isSeriesDownload ? season : 0, isSeriesDownload ? episode : 0);
          }
          const preferred = findPreferredSubtitle(subtitleTracks, preferences.preferredSubtitleLanguage);
          if (preferred) {
            const mediaKey = getSubtitleMediaKey(
              sourceSubjectId || title,
              isSeriesDownload ? 'series' : 'movie',
              season,
              episode,
            );
            const savedSubtitle = await saveProviderSubtitle({
              mediaKey,
              mediaTitle: baseTitle,
              language: preferred.language,
              code: preferred.code,
              sourceUrl: preferred.url,
            });
            setSavedSubtitleFiles((current) => [
              savedSubtitle.file,
              ...current.filter((file) => !(
                file.language.toLocaleLowerCase() === savedSubtitle.file.language.toLocaleLowerCase()
                && file.code.toLocaleLowerCase() === savedSubtitle.file.code.toLocaleLowerCase()
              )),
            ]);
            setSubtitleSelection(selectLocalSubtitles(savedSubtitle.content, savedSubtitle.file.language));
            subtitleDetails = `${preferred.language} subtitles were saved for offline playback.`;
          } else {
            subtitleDetails = `No ${preferences.preferredSubtitleLanguage} subtitle track was provided.`;
          }
        } catch {
          subtitleDetails = 'The preferred subtitle could not be saved.';
        }
      }
      setDownloadStarted({
        itemCount: 1,
        itemKind: isSeriesDownload ? 'episode' : 'movie',
        details: subtitleDetails || undefined,
      });
    } catch (error) {
      setPlayerNotice(userSafeErrorMessage(error, 'The video download could not be started.'));
    }
  };
  const navigateEpisode = (target?: number) => {
    if (!target) return;
    triedSourcesRef.current.clear();
    setUrl('');
    setSelectedQuality('');
    setCurrentTime(0);
    setFailure('');
    router.setParams({
      episode: String(target),
      episodeTitle: `Episode ${String(target).padStart(2, '0')}`,
    });
  };

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      {!isLandscape ? (
        <ScrollView
          style={styles.portraitInfoScroll}
          contentContainerStyle={[styles.portraitInfoContent, { paddingTop: portraitStageHeight + 18, paddingBottom: Math.max(insets.bottom, 18) + 24 }]}
          showsVerticalScrollIndicator={false}
          testID="player-watch-page"
        >
          <View style={styles.watchEyebrow}>
            <View style={[styles.watchLiveDot, { backgroundColor: colors.primary }]} />
            <Text style={styles.watchEyebrowText}>{isLive ? 'WATCHING LIVE' : 'NOW PLAYING'}</Text>
          </View>
          <Text style={styles.watchTitle}>{title}</Text>
          <Text style={styles.watchMeta} numberOfLines={2}>{partialStatus}</Text>
          {mediaKind === 'series' ? (
            <View style={styles.episodeCard}>
              <View style={styles.episodeCardCopy}>
                <Text style={styles.episodeCardLabel}>CURRENT EPISODE</Text>
                <Text style={styles.episodeCardTitle} numberOfLines={2}>
                  {params.episodeTitle || `Season ${params.season || 1} · Episode ${params.episode || 1}`}
                </Text>
              </View>
              <View style={styles.episodeCardActions}>
                {previousEpisode ? (
                  <Pressable onPress={() => navigateEpisode(previousEpisode)} accessibilityRole="button" accessibilityLabel="Previous episode" testID="player-previous-episode-info" style={styles.episodeInfoButton}>
                    <Ionicons name="play-skip-back" size={18} color="#f4f1ed" />
                  </Pressable>
                ) : null}
                {nextEpisode ? (
                  <Pressable onPress={() => navigateEpisode(nextEpisode)} accessibilityRole="button" accessibilityLabel="Next episode" testID="player-next-episode-info" style={styles.episodeInfoButton}>
                    <Ionicons name="play-skip-forward" size={18} color="#f4f1ed" />
                  </Pressable>
                ) : null}
              </View>
            </View>
          ) : null}
          <View style={styles.watchActionRow}>
            {!isLocal && !isPartialDownload && !isSportsContent && !isLive ? (
              <Pressable onPress={() => void downloadCurrentVideo()} accessibilityRole="button" accessibilityLabel="Download this video" style={({ pressed }) => [styles.watchDownloadButton, pressed && styles.pressed]}>
                <Ionicons name="download-outline" size={18} color="#f4f1ed" />
                <Text style={styles.watchDownloadLabel}>Download</Text>
              </Pressable>
            ) : null}
            <Text style={styles.watchActionHint}>Playback options and subtitles are in the player controls.</Text>
          </View>
        </ScrollView>
      ) : null}
      {!!url ? (
        <VideoView
          ref={videoViewRef}
          player={player}
          style={!isLandscape ? [styles.portraitVideo, { height: portraitStageHeight }] : StyleSheet.absoluteFill}
          contentFit={videoFit}
          surfaceType={Platform.OS === 'android' ? 'textureView' : undefined}
          nativeControls={false}
          allowsPictureInPicture={pipSupported}
          startsPictureInPictureAutomatically={pipSupported}
          onPictureInPictureStart={() => {
            setControlsVisible(false);
            setSettingsOpen(false);
          }}
          onPictureInPictureStop={revealControls}
        />
      ) : null}

      {!!url ? (
        <View
          {...surfaceGestureResponder.panHandlers}
          pointerEvents="box-none"
          style={!isLandscape ? [styles.portraitSurface, { height: portraitStageHeight }] : StyleSheet.absoluteFill}
        >
          <Pressable
            accessibilityLabel={controlsVisible ? 'Hide player controls' : 'Show player controls'}
            onPress={handleVideoSurfaceTap}
            style={StyleSheet.absoluteFill}
          />
        </View>
      ) : null}
      {!!url ? (
        <Pressable
          onPress={() => router.back()}
          accessibilityLabel="Close player"
          testID="player-close"
          style={[styles.closeButton, !isLandscape && styles.closeButtonPortrait, { top: insets.top + 8 }]}
        >
          <Ionicons name="chevron-back" size={23} color={colors.foreground} />
        </Pressable>
      ) : null}

      {isBuffering && (
      <View pointerEvents="none" style={styles.centerMessage}>
          <BufferMark />
          <Text style={styles.bufferText}>Loading your stream</Text>
        </View>
      )}

      {!!url && controlsLocked ? (
        <Pressable
          onPress={() => { setControlsLocked(false); revealControls(); }}
          accessibilityRole="button"
          accessibilityLabel="Unlock player controls"
          testID="player-unlock"
          style={styles.lockOverlay}
        >
          <View style={styles.lockBadge}>
            <Ionicons name="lock-closed" size={22} color="#fff" />
          </View>
          <Text style={styles.lockHint}>Tap to unlock</Text>
        </Pressable>
      ) : null}

      {!url && (
        <View style={styles.centerMessage}>
          {isPluto && plutoReconnecting ? (
            <>
              <BufferMark />
              <Text testID="pluto-reconnecting" style={styles.bufferText}>Reconnecting to Pluto TV…</Text>
            </>
          ) : sportsStreamResolving ? (
            <>
              <BufferMark />
              <Text style={styles.bufferText}>Starting live match coverage…</Text>
            </>
          ) : sourceQuery.isFetching ? (
            <>
              <BufferMark />
              <Text style={styles.bufferText}>Finding a stream for you</Text>
            </>
          ) : (
            <>
              <Ionicons name="cloud-offline-outline" color={colors.primary} size={34} />
              <Text style={styles.errorTitle}>
                {isSportsLive
                  ? failure || 'No live feed was selected. Return to Match Center and choose an available channel.'
                  : statusText}
              </Text>
              <Pressable onPress={retryPlayback} accessibilityRole="button" testID="player-retry" style={[styles.retryButton, { backgroundColor: colors.primary }]}>
                <Text style={styles.retryLabel}>Try again</Text>
              </Pressable>
            </>
          )}
        </View>
      )}

      {!!url && controlsVisible && !controlsLocked && (
        <Animated.View entering={FadeIn.duration(180)} exiting={FadeOut.duration(140)} pointerEvents="box-none" style={!isLandscape ? [styles.chromePortrait, { height: portraitStageHeight }] : styles.chrome}>
          <LinearGradient colors={['rgba(4,5,7,.84)', 'rgba(4,5,7,.24)', 'transparent']} locations={[0, 0.72, 1]} style={!isLandscape ? [styles.topFade, { height: portraitStageHeight * 0.62 }] : styles.topFade} pointerEvents="none" />
          <LinearGradient colors={['transparent', 'rgba(4,5,7,.34)', 'rgba(4,5,7,.92)']} locations={[0, 0.2, 1]} style={!isLandscape ? [styles.bottomFade, { height: portraitStageHeight * 0.72 }] : styles.bottomFade} pointerEvents="none" />
          <View style={[styles.topBar, !isLandscape && styles.topBarPortrait, { paddingTop: Math.max(insets.top + 7, 9) }]}>
            <View style={styles.titleWrap}>
              <Text numberOfLines={1} style={styles.title}>{title}</Text>
              <Text numberOfLines={1} style={styles.subtitle}>{partialStatus}</Text>
            </View>
            <View style={styles.headerActions}>
              <Pressable
                onPress={showPlayerHelp}
                accessibilityRole="button"
                accessibilityLabel="Player help"
                testID="player-help"
                style={({ pressed }) => [styles.headerAction, pressed && styles.pressed]}
              >
                <Ionicons name="help-circle-outline" size={21} color="#fff" />
                <Text style={styles.headerActionLabel}>Help</Text>
              </Pressable>
              <Pressable
                onPress={() => openSettings()}
                accessibilityRole="button"
                accessibilityLabel="Open playback settings"
                testID="player-settings"
                style={({ pressed }) => [styles.headerAction, pressed && styles.pressed]}
              >
                <Ionicons name="settings-outline" size={20} color="#fff" />
                <Text style={styles.headerActionLabel}>Settings</Text>
              </Pressable>
            </View>
          </View>

            {settingsOpen ? (
            <Animated.View entering={FadeIn.duration(220)} exiting={FadeOut.duration(150)} style={[
              styles.settingsPanel,
              isLandscape && styles.settingsPanelLandscape,
              settingsCategory === 'main' && styles.settingsPanelMenu,
              isLandscape && settingsCategory === 'main' && styles.settingsPanelLandscapeMenu,
              !isLandscape && {
                maxHeight: Math.min(viewportHeight * 0.78, 650),
                bottom: -Math.max(0, (viewportHeight - portraitStageHeight) * 0.42),
              },
            ]}>
              <BlurView intensity={48} tint="dark" style={StyleSheet.absoluteFill} pointerEvents="none" />
              <View style={styles.settingsHeader}>
                <View>
                  <Text style={styles.settingsTitle}>
                    {settingsCategory === 'main' ? 'Settings' : settingsCategory === 'quality' ? 'Quality' : settingsCategory === 'language' ? 'Language' : settingsCategory === 'speed' ? 'Playback speed' : settingsCategory === 'display' ? 'Display' : 'More'}
                  </Text>
                  <Text style={styles.settingsSubtitle}>
                    {settingsCategory === 'main' ? 'Choose what to adjust' : 'Changes apply to this playback'}
                  </Text>
                </View>
                <Pressable
                  onPress={() => settingsCategory === 'main' ? setSettingsOpen(false) : setSettingsCategory('main')}
                  accessibilityRole="button"
                  accessibilityLabel={settingsCategory === 'main' ? 'Close playback settings' : 'Back to playback settings'}
                  style={styles.settingsClose}
                >
                  <Ionicons name={settingsCategory === 'main' ? 'close' : 'chevron-back'} size={17} color="#fff" />
                </Pressable>
              </View>
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.settingsContent}>
                {settingsCategory === 'main' ? (
                  <View style={styles.settingsMenuList}>
                    <Pressable onPress={() => setSettingsCategory('quality')} accessibilityRole="button" accessibilityLabel="Quality settings" testID="player-settings-quality" style={styles.settingsMenuRow}>
                      <View style={styles.settingsMenuCopy}>
                        <Text style={styles.settingOptionLabel}>Quality</Text>
                        <Text style={styles.settingsHint}>{selectedQuality ? `${selectedQuality.replace(/p$/i, '')}p` : isLive ? 'Live stream' : 'Automatic'}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={17} color="rgba(255,255,255,.58)" />
                    </Pressable>
                    <Pressable onPress={() => openSettings('language')} accessibilityRole="button" accessibilityLabel="Audio and subtitle settings" testID="player-settings-language" style={styles.settingsMenuRow}>
                      <View style={styles.settingsMenuCopy}>
                        <Text style={styles.settingOptionLabel}>Language</Text>
                        <Text numberOfLines={1} style={styles.settingsHint}>{subtitleLanguage || 'Audio and subtitles'}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={17} color="rgba(255,255,255,.58)" />
                    </Pressable>
                    <Pressable onPress={() => setSettingsCategory('speed')} accessibilityRole="button" accessibilityLabel="Playback speed settings" testID="player-settings-speed" style={styles.settingsMenuRow}>
                      <View style={styles.settingsMenuCopy}>
                        <Text style={styles.settingOptionLabel}>Speed</Text>
                        <Text style={styles.settingsHint}>{speed === 1 ? 'Normal' : `${speed}×`}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={17} color="rgba(255,255,255,.58)" />
                    </Pressable>
                    <Pressable onPress={() => setSettingsCategory('display')} accessibilityRole="button" accessibilityLabel="Display settings" testID="player-settings-display" style={styles.settingsMenuRow}>
                      <View style={styles.settingsMenuCopy}>
                        <Text style={styles.settingOptionLabel}>Display</Text>
                        <Text style={styles.settingsHint}>{videoFit === 'contain' ? 'Fit to frame' : 'Fill screen'} · captions</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={17} color="rgba(255,255,255,.58)" />
                    </Pressable>
                    <Pressable onPress={() => setSettingsCategory('info')} accessibilityRole="button" accessibilityLabel="More playback settings" testID="player-settings-info" style={styles.settingsMenuRow}>
                      <View style={styles.settingsMenuCopy}>
                        <Text style={styles.settingOptionLabel}>More</Text>
                        <Text style={styles.settingsHint}>Video details and floating player</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={17} color="rgba(255,255,255,.58)" />
                    </Pressable>
                  </View>
                ) : (
                  <>
                {settingsCategory === 'quality' ? (
                  <>
                {routeSources.length > 1 ? (
                  <>
                    <Text style={styles.settingSection}>STREAM SOURCE</Text>
                    <View style={styles.choiceWrap}>
                      {routeSources.map((source, index) => {
                        const selected = url === source.url;
                        return (
                          <Pressable
                            key={`${source.id}-${source.url}`}
                            onPress={() => chooseLiveSource(source)}
                            accessibilityLabel={`Select ${source.title}`}
                            style={[styles.choicePill, selected && styles.choicePillActive]}
                          >
                            <Text style={[styles.choiceLabel, selected && styles.choiceLabelActive]}>
                              {source.title || `Feed ${index + 1}`}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>
                  </>
                ) : null}
                <Text style={styles.settingSection}>VIDEO QUALITY</Text>
                {sourceQuery.data?.length ? (
                  <View style={styles.choiceWrap}>
                    {sourceQuery.data.map((stream, index) => {
                      const selected = url === stream.url || String(stream.quality) === selectedQuality;
                      const label = stream.quality ? `${String(stream.quality).replace(/p$/i, '')}p` : `Source ${index + 1}`;
                      return (
                        <Pressable key={`${stream.id}-${index}`} onPress={() => chooseQuality(stream)} style={[styles.choicePill, selected && styles.choicePillActive]}>
                          <Text style={[styles.choiceLabel, selected && styles.choiceLabelActive]}>{label}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : (
                  <Text style={styles.settingsHint}>{sourceQuery.isFetching ? 'Checking available streams…' : 'No alternate quality options for this source.'}</Text>
                )}
                  </>
                ) : null}

                {settingsCategory === 'speed' ? (
                  <>
                <Text style={styles.settingSection}>PLAYBACK SPEED</Text>
                <View style={styles.choiceWrap}>
                  {speedSteps.map((step) => (
                    <Pressable key={step} onPress={() => chooseSpeed(step)} style={[styles.choicePill, speed === step && styles.choicePillActive]}>
                      <Text style={[styles.choiceLabel, speed === step && styles.choiceLabelActive]}>{step}×</Text>
                    </Pressable>
                  ))}
                </View>
                  </>
                ) : null}

                {settingsCategory === 'language' ? (
                  <>
                <Text style={styles.settingSection}>AUDIO</Text>
                <Pressable onPress={() => chooseAudio()} style={styles.settingOption}>
                  <Text style={styles.settingOptionLabel}>Auto / source default</Text>
                  {activeAudioId === 'auto' ? <Ionicons name="checkmark" size={16} color={colors.primary} /> : null}
                </Pressable>
                {audioTracks.map((track, index) => {
                  const id = String(track.id || track.label || track.language || index);
                  const label = String(track.label || track.name || track.language || `Audio ${index + 1}`);
                  const selected = activeAudioId === id;
                  return (
                    <Pressable key={id} onPress={() => chooseAudio(track)} style={styles.settingOption}>
                      <View style={{ flex: 1 }}>
                        <Text numberOfLines={1} style={styles.settingOptionLabel}>{label}</Text>
                        {track.language && track.language !== label ? <Text style={styles.settingsHint}>{track.language}</Text> : null}
                      </View>
                      {selected ? <Ionicons name="checkmark" size={16} color={colors.primary} /> : null}
                    </Pressable>
                  );
                })}
                {!audioTracks.length ? <Text style={styles.settingsHint}>Using the audio included with this stream.</Text> : null}

                <Text style={styles.settingSection}>SUBTITLES</Text>
                {subtitleTracksLoading ? (
                  <View style={[styles.settingOption, { justifyContent: 'flex-start', gap: 8 }]}>
                    <Ionicons name="reload" size={14} color={colors.primary} />
                    <Text style={styles.settingsHint}>Searching for subtitles for this title…</Text>
                  </View>
                ) : null}
                {!!subtitleTracksError ? (
                  <Text style={styles.subtitleError} accessibilityLiveRegion="polite">{subtitleTracksError}</Text>
                ) : null}
                <Pressable
                  onPress={() => void fetchSubtitleTracks()}
                  disabled={subtitleTracksLoading}
                  accessibilityRole="button"
                  accessibilityLabel="Refresh available subtitles"
                  testID="subtitle-retry"
                  style={[styles.subtitleImportButton, subtitleTracksLoading && styles.disabledControl]}
                >
                  <Ionicons name="refresh-outline" size={14} color="#fff" />
                  <Text style={styles.subtitleImportLabel}>{subtitleTracksError ? 'Try again' : 'Refresh subtitles'}</Text>
                </Pressable>
                {preferences.preferredSubtitleLanguage ? (
                  <View style={[styles.settingOption, { minHeight: 38 }]}>
                    <Text style={[styles.settingOptionLabel, { flex: 1 }]}>Future downloads: {preferences.preferredSubtitleLanguage}</Text>
                    <Pressable
                      onPress={() => setPreferredLanguage('')}
                      accessibilityRole="button"
                      accessibilityLabel="Clear preferred subtitle language"
                      testID="clear-preferred-subtitle"
                      style={styles.subtitleStyleButton}
                    >
                      <Ionicons name="close" size={15} color="#fff" />
                    </Pressable>
                  </View>
                ) : (
                  <Text style={styles.settingsHint}>Choose a provider language’s star to save it with future downloads.</Text>
                )}
                <Pressable onPress={() => chooseNativeSubtitle()} style={styles.settingOption}>
                  <Text style={styles.settingOptionLabel}>Off</Text>
                  {subtitleSelection.source === 'off' ? <Ionicons name="checkmark" size={16} color={colors.primary} /> : null}
                </Pressable>
                {nativeSubtitleTracks.map((track, index) => {
                  const id = String(track.id || track.label || track.language || `native-${index}`);
                  const label = String(track.label || track.name || track.language || `Embedded subtitle ${index + 1}`);
                  return (
                    <Pressable key={`native-${id}`} onPress={() => chooseNativeSubtitle(track)} style={styles.settingOption}>
                      <Text numberOfLines={1} style={styles.settingOptionLabel}>{label}</Text>
                      {activeNativeSubtitleId === id ? <Ionicons name="checkmark" size={16} color={colors.primary} /> : null}
                    </Pressable>
                  );
                })}
                {subtitleOptions.map((subtitle, index) => {
                  const language = subtitle.language || 'Subtitle';
                  const selected = (subtitleSelection.source === 'provider' && subtitleSelection.url === subtitle.url)
                    || (subtitleSelection.source === 'local' && subtitleSelection.language.toLocaleLowerCase() === language.toLocaleLowerCase());
                  const preferred = !!preferences.preferredSubtitleLanguage
                    && !!findPreferredSubtitle([subtitle], preferences.preferredSubtitleLanguage);
                  return (
                    <View key={`${subtitle.code}-${language}-${index}`} style={[styles.settingOption, { gap: 6 }]}>
                      <Pressable
                        onPress={() => void downloadSubtitleTrack(subtitle)}
                        disabled={!!savingSubtitleUrl}
                        style={{ flex: 1, minHeight: 36, justifyContent: 'center' }}
                        accessibilityRole="button"
                        accessibilityLabel={`Download and apply ${language} subtitles`}
                        accessibilityState={{ selected, disabled: !!savingSubtitleUrl }}
                        testID={`subtitle-track-${index}`}
                      >
                        <Text numberOfLines={1} style={styles.settingOptionLabel}>{language}</Text>
                        {subtitle.code ? <Text style={styles.settingsHint}>{subtitle.code}</Text> : null}
                      </Pressable>
                      {selected ? <Ionicons name="checkmark" size={16} color={colors.primary} /> : null}
                      <Pressable
                        onPress={() => setPreferredLanguage(preferred ? '' : language)}
                        accessibilityRole="button"
                        accessibilityLabel={`${preferred ? 'Remove' : 'Set'} ${language} as preferred subtitles for future downloads`}
                        accessibilityState={{ selected: preferred }}
                        testID={`prefer-subtitle-${index}`}
                        style={styles.subtitleStyleButton}
                      >
                        <Ionicons name={preferred ? 'star' : 'star-outline'} size={15} color={preferred ? colors.primary : '#fff'} />
                      </Pressable>
                      <Pressable
                        onPress={() => void downloadSubtitleTrack(subtitle)}
                        disabled={!subtitleMediaKey || !!savingSubtitleUrl}
                        accessibilityRole="button"
                        accessibilityLabel={`Download ${language} subtitles for offline use`}
                        testID={`save-subtitle-${index}`}
                        style={[styles.subtitleStyleButton, (!subtitleMediaKey || !!savingSubtitleUrl) && styles.disabledControl]}
                      >
                        <Ionicons name={savingSubtitleUrl === subtitle.url ? 'refresh' : 'download-outline'} size={15} color="#fff" />
                      </Pressable>
                    </View>
                  );
                })}
                {subtitleSelection.source === 'local' ? (
                  <View style={styles.settingOption}>
                    <Text numberOfLines={1} style={styles.settingOptionLabel}>{subtitleLanguage || 'Imported subtitle file'}</Text>
                    <Ionicons name="checkmark" size={16} color={colors.primary} />
                  </View>
                ) : null}
                {!subtitleOptions.length && !nativeSubtitleTracks.length && !subtitleTracksLoading && !subtitleTracksError ? (
                  <Text style={styles.settingsHint}>
                    {sourceQuery.isFetching ? 'Preparing the subtitle search…' : 'Open this section to search for available subtitles.'}
                  </Text>
                ) : null}

                {savedSubtitleFiles.length ? (
                  <>
                    <Text style={styles.settingSection}>SAVED FOR THIS TITLE</Text>
                    {savedSubtitleFiles.map((file) => (
                      <View key={file.id} style={[styles.settingOption, { gap: 7 }]}>
                        <Pressable onPress={() => void chooseSavedSubtitle(file)} style={{ flex: 1, minHeight: 36, justifyContent: 'center' }} accessibilityRole="button" accessibilityLabel={`Use saved ${file.language} subtitles offline`} testID={`saved-subtitle-${file.id}`}>
                          <Text numberOfLines={1} style={styles.settingOptionLabel}>{file.language} · Offline</Text>
                          <Text style={styles.settingsHint}>{file.format.toUpperCase()} · {file.mediaTitle}</Text>
                        </Pressable>
                        <Pressable onPress={() => void deleteSavedSubtitle(file)} accessibilityRole="button" accessibilityLabel={`Remove saved ${file.language} subtitles`} testID={`remove-saved-subtitle-${file.id}`} style={styles.subtitleStyleButton}>
                          <Ionicons name="trash-outline" size={14} color="#fff" />
                        </Pressable>
                      </View>
                    ))}
                  </>
                ) : null}

                <View style={styles.subtitleImportActions}>
                  <Pressable
                    onPress={() => void importSubtitleFile()}
                    accessibilityRole="button"
                    accessibilityLabel="Import subtitle file"
                    style={({ pressed }) => [styles.subtitleImportButton, pressed && styles.pressed]}
                  >
                    <Ionicons name="folder-open-outline" size={16} color="#fff" />
                    <Text style={styles.subtitleImportLabel}>Choose file</Text>
                  </Pressable>
                  <Pressable
                    onPress={() => { setSubtitleUrlInput(subtitleUrl); setSubtitleUrlError(''); setSubtitleUrlModalOpen(true); }}
                    accessibilityRole="button"
                    accessibilityLabel="Enter subtitle URL"
                    style={({ pressed }) => [styles.subtitleImportButton, pressed && styles.pressed]}
                  >
                    <Ionicons name="link-outline" size={16} color="#fff" />
                    <Text style={styles.subtitleImportLabel}>Subtitle URL</Text>
                  </Pressable>
                </View>
                <Text style={styles.settingsHint}>SRT and WebVTT files are supported.</Text>
                {!!subtitleLoadError ? <Text style={styles.subtitleError}>{subtitleLoadError}</Text> : null}
                  </>
                ) : null}

                {settingsCategory === 'display' ? (
                  <>
                <Text style={styles.settingSection}>VIDEO FIT</Text>
                <View style={styles.choiceWrap}>
                  {(['contain', 'cover'] as const).map((fit) => (
                    <Pressable
                      key={fit}
                      onPress={() => setVideoFit(fit)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: videoFit === fit }}
                      accessibilityLabel={fit === 'contain' ? 'Fit full video frame' : 'Fill screen and crop video'}
                      testID={`player-video-fit-${fit}`}
                      style={[styles.choicePill, videoFit === fit && styles.choicePillActive]}
                    >
                      <Text style={[styles.choiceLabel, videoFit === fit && styles.choiceLabelActive]}>
                        {fit === 'contain' ? 'Fit' : 'Fill'}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={styles.settingSection}>SUBTITLE STYLE</Text>
                <Text style={styles.settingsHint}>Style controls apply to imported and URL captions. Embedded tracks use native formatting.</Text>
                <View style={styles.subtitleStyleRow}>
                  <Text style={styles.settingOptionLabel}>Caption timing</Text>
                  <View style={styles.subtitleSizeControl}>
                    <Pressable
                      onPress={() => changeSubtitleOffset(-1)}
                      disabled={!canAdjustSubtitleOffset}
                      accessibilityRole="button"
                      accessibilityLabel="Show captions earlier"
                      accessibilityHint="Moves captions 0.5 seconds earlier without interrupting or seeking the video."
                      accessibilityValue={{ text: `Current correction: ${subtitleTimingDescription}` }}
                      testID="subtitle-timing-earlier"
                      style={[styles.subtitleStyleButton, !canAdjustSubtitleOffset && styles.disabledControl]}
                    >
                      <Ionicons name="remove" size={16} color="#fff" />
                    </Pressable>
                    <Text
                      accessibilityLabel={`Current caption timing correction: ${subtitleTimingDescription}. Select a timing button to adjust it.`}
                      accessibilityLiveRegion="polite"
                      style={styles.subtitleSizeValue}
                    >
                      {effectiveSubtitleOffsetSeconds > 0 ? '+' : ''}{effectiveSubtitleOffsetSeconds.toFixed(1)}s
                    </Text>
                    <Pressable
                      onPress={() => changeSubtitleOffset(1)}
                      disabled={!canAdjustSubtitleOffset}
                      accessibilityRole="button"
                      accessibilityLabel="Show captions later"
                      accessibilityHint="Moves captions 0.5 seconds later without interrupting or seeking the video."
                      accessibilityValue={{ text: `Current correction: ${subtitleTimingDescription}` }}
                      testID="subtitle-timing-later"
                      style={[styles.subtitleStyleButton, !canAdjustSubtitleOffset && styles.disabledControl]}
                    >
                      <Ionicons name="add" size={16} color="#fff" />
                    </Pressable>
                    <Pressable
                      onPress={resetSubtitleOffset}
                      disabled={!canAdjustSubtitleOffset || effectiveSubtitleOffsetSeconds === 0}
                      accessibilityRole="button"
                      accessibilityLabel="Reset caption timing to zero"
                      accessibilityHint="Clears the correction without interrupting or seeking the video."
                      accessibilityValue={{ text: `Current correction: ${subtitleTimingDescription}` }}
                      testID="subtitle-timing-reset"
                      style={[styles.subtitleStyleButton, (!canAdjustSubtitleOffset || effectiveSubtitleOffsetSeconds === 0) && styles.disabledControl]}
                    >
                      <Ionicons name="refresh" size={15} color="#fff" />
                    </Pressable>
                  </View>
                </View>
                <Text style={styles.settingsHint}>
                  {canAdjustSubtitleOffset
                    ? 'Adjusts SRT and WebVTT captions in half-second steps without interrupting playback.'
                    : 'Timing adjustment is available for SRT and WebVTT captions.'}
                </Text>
                {!!subtitleTimingError ? <Text style={styles.subtitleError}>{subtitleTimingError}</Text> : null}
                <View style={styles.subtitleStyleRow}>
                  <Text style={styles.settingOptionLabel}>Text size</Text>
                  <View style={styles.subtitleSizeControl}>
                    <Pressable onPress={() => setSubtitleFontSize((size) => adjustSubtitleFontSize(size, -1))} accessibilityRole="button" accessibilityLabel="Decrease subtitle text size" style={styles.subtitleStyleButton}>
                      <Ionicons name="remove" size={16} color="#fff" />
                    </Pressable>
                    <Text style={styles.subtitleSizeValue}>{subtitleFontSize}</Text>
                    <Pressable onPress={() => setSubtitleFontSize((size) => adjustSubtitleFontSize(size, 1))} accessibilityRole="button" accessibilityLabel="Increase subtitle text size" style={styles.subtitleStyleButton}>
                      <Ionicons name="add" size={16} color="#fff" />
                    </Pressable>
                  </View>
                </View>
                <Text style={styles.settingsHint}>Text color</Text>
                <View style={styles.choiceWrap}>
                  {SUBTITLE_COLORS.map((option) => (
                    <Pressable
                      key={option.value}
                      onPress={() => setSubtitleColor(option.value)}
                      accessibilityRole="button"
                      accessibilityLabel={`${option.label} subtitles`}
                      accessibilityState={{ selected: subtitleColor === option.value }}
                      style={[styles.subtitleColorChoice, subtitleColor === option.value && styles.subtitleColorChoiceActive]}
                    >
                      <View style={[styles.subtitleColorSwatch, { backgroundColor: option.value }]} />
                      <Text style={styles.choiceLabel}>{option.label}</Text>
                    </Pressable>
                  ))}
                </View>
                <Text style={styles.settingsHint}>Caption position</Text>
                <View style={styles.choiceWrap}>
                  {SUBTITLE_POSITIONS.map((position) => (
                    <Pressable
                      key={position}
                      onPress={() => setSubtitlePosition(position)}
                      accessibilityRole="button"
                      accessibilityState={{ selected: subtitlePosition === position }}
                      style={[styles.choicePill, subtitlePosition === position && styles.choicePillActive]}
                    >
                      <Text style={[styles.choiceLabel, subtitlePosition === position && styles.choiceLabelActive]}>
                        {position[0].toUpperCase() + position.slice(1)}
                      </Text>
                    </Pressable>
                  ))}
                </View>

                <Text style={styles.settingSection}>SCREEN BRIGHTNESS</Text>
                <View style={styles.subtitleStyleRow}>
                  <Text style={styles.settingOptionLabel}>{brightnessAvailable ? `${Math.round(brightness * 100)}%` : 'Unavailable'}</Text>
                  <View style={styles.subtitleSizeControl}>
                    <Pressable
                      onPress={() => applyBrightness(brightness - 0.1)}
                      disabled={!brightnessAvailable}
                      accessibilityRole="button"
                      accessibilityLabel="Decrease screen brightness"
                      style={[styles.subtitleStyleButton, !brightnessAvailable && styles.disabledControl]}
                    >
                      <Ionicons name="remove" size={16} color="#fff" />
                    </Pressable>
                    <Pressable
                      onPress={() => applyBrightness(brightness + 0.1)}
                      disabled={!brightnessAvailable}
                      accessibilityRole="button"
                      accessibilityLabel="Increase screen brightness"
                      style={[styles.subtitleStyleButton, !brightnessAvailable && styles.disabledControl]}
                    >
                      <Ionicons name="add" size={16} color="#fff" />
                    </Pressable>
                  </View>
                </View>
                <Text style={styles.settingsHint}>
                  {brightnessAvailable
                    ? 'Adjusts this app’s screen brightness and restores the previous level when you leave the player.'
                    : 'Screen brightness adjustment is not available on this device.'}
                </Text>

                <Text style={styles.settingSection}>VOLUME</Text>
                <Text style={styles.volumeLimitLabel}>{Math.round(volume * 100)}% · available range 0–100%</Text>
                <View style={styles.volumeRow}>
                  <Pressable onPress={() => setVolume((value) => Math.max(0, Number((value - 0.1).toFixed(1))))} accessibilityLabel="Lower volume" style={styles.volumeButton}>
                    <Ionicons name="volume-low-outline" size={17} color="#fff" />
                  </Pressable>
                  <View style={styles.volumeTrack}>
                    <View style={[styles.volumeFill, { width: `${volume * 100}%`, backgroundColor: colors.primary }]} />
                  </View>
                  <Pressable onPress={() => setVolume((value) => Math.min(1, Number((value + 0.1).toFixed(1))))} accessibilityLabel="Raise volume" style={styles.volumeButton}>
                    <Ionicons name="volume-high-outline" size={17} color="#fff" />
                  </Pressable>
                </View>
                <Text style={styles.settingsHint}>This player safely supports up to 100%. It cannot amplify audio to 200%; use your device volume buttons for more control.</Text>
                  </>
                ) : null}

                {settingsCategory === 'info' ? (
                  <>
                <Text style={styles.settingSection}>VIDEO INFORMATION</Text>
                <View style={styles.infoRow}><Text style={styles.infoLabel}>Status</Text><Text style={styles.infoValue}>{playerStatus === 'readyToPlay' ? 'Ready' : playerStatus}</Text></View>
                <View style={styles.infoRow}><Text style={styles.infoLabel}>Resolution</Text><Text numberOfLines={1} style={styles.infoValue}>{videoDimensions}</Text></View>
                <View style={styles.infoRow}><Text style={styles.infoLabel}>Format</Text><Text numberOfLines={1} style={styles.infoValue}>{videoFormat}</Text></View>
                <View style={styles.infoRow}><Text style={styles.infoLabel}>Stream</Text><Text numberOfLines={1} style={styles.infoValue}>{isLocal ? 'This device' : 'Verified source'}</Text></View>
                <View style={styles.infoRow}><Text style={styles.infoLabel}>Duration</Text><Text style={styles.infoValue}>{isLive ? 'Live stream' : formatTime(duration)}</Text></View>

                <Text style={styles.settingSection}>PICTURE-IN-PICTURE</Text>
                {pipSupported ? (
                  <Pressable onPress={() => void enterPictureInPicture()} accessibilityRole="button" accessibilityLabel="Open video in picture-in-picture" style={styles.settingOption}>
                    <Text style={styles.settingOptionLabel}>Open floating player</Text>
                    <Ionicons name="open-outline" size={16} color="#fff" />
                  </Pressable>
                ) : (
                  <Text style={styles.settingsHint}>Picture-in-picture is not supported on this device.</Text>
                )}
                  </>
                ) : null}
                  </>
                )}
              </ScrollView>
            </Animated.View>
          ) : null}

          {!isBuffering ? (
          <View style={[styles.centerDock, isLandscape ? styles.centerDockLandscape : styles.centerDockPortrait]}>
            <View style={[styles.centerControls, !isLandscape && styles.centerControlsPortrait]}>
            {!displayedFailure ? (
              <>
                <Pressable onPress={() => { seekToTime(currentTimeRef.current - 10); revealControls(); }} accessibilityRole="button" accessibilityLabel="Back ten seconds" style={({ pressed }) => [styles.skipButton, !isLandscape && styles.skipButtonPortrait, pressed && styles.pressed]}>
                  <View style={styles.skipIconWrap}>
                    <Ionicons name="play-back-circle-outline" color="#fff" size={31} />
                    <Text style={styles.skipText}>10</Text>
                  </View>
                </Pressable>
                <Pressable onPress={togglePlayback} accessibilityRole="button" accessibilityLabel={playing ? 'Pause video' : 'Play video'} testID="player-play-pause" style={({ pressed }) => [styles.playButton, !isLandscape && styles.playButtonPortrait, pressed && styles.pressed]}>
                  <Ionicons name={playing ? 'pause' : 'play'} color="#fff" size={32} />
                </Pressable>
                <Pressable onPress={() => { seekToTime(currentTimeRef.current + 10); revealControls(); }} accessibilityRole="button" accessibilityLabel="Forward ten seconds" style={({ pressed }) => [styles.skipButton, !isLandscape && styles.skipButtonPortrait, pressed && styles.pressed]}>
                  <View style={styles.skipIconWrap}>
                    <Ionicons name="play-forward-circle-outline" color="#fff" size={31} />
                    <Text style={styles.skipText}>10</Text>
                  </View>
                </Pressable>
              </>
            ) : (
              <View style={styles.errorCard}>
                <Ionicons name="alert-circle-outline" color="#fff" size={25} />
                <Text style={styles.errorTitle}>{displayedFailure}</Text>
                <Pressable onPress={() => {
                  triedSourcesRef.current.clear();
                  if (autoplayRecoveryState !== 'none') {
                    setFailure('');
                    if (url) {
                      player.replace(playerSource(url));
                      player.play();
                    }
                  } else if (params.channelId) {
                    retryPlayback();
                  } else {
                    setFailure('');
                    if (url) player.replace(playerSource(url));
                  }
                }} accessibilityRole="button" testID="player-retry" style={[styles.retryButton, { backgroundColor: colors.primary }]}>
                  <Text style={styles.retryLabel}>{autoplayRecoveryState !== 'none'
                    ? 'Retry downloaded episode'
                    : isPartialDownload
                      ? 'Retry downloaded part'
                      : isLocal
                        ? 'Retry downloaded video'
                        : 'Reload video'}</Text>
                </Pressable>
                {autoplayRecoveryState === 'available' ? (
                  <Pressable
                    onPress={stopDownloadedEpisodeAutoplay}
                    accessibilityRole="button"
                    accessibilityLabel="Stop downloaded episode autoplay"
                    testID="player-stop-autoplay"
                    style={styles.stopAutoplayButton}
                  >
                    <Text style={styles.stopAutoplayLabel}>Stop autoplay</Text>
                  </Pressable>
                ) : null}
              </View>
            )}
            </View>
          </View>
          ) : null}

          <View style={[styles.bottomBar, !isLandscape && styles.bottomBarPortrait, { paddingBottom: isLandscape ? Math.max(insets.bottom, 12) + 8 : 5 }]}>
            {!isLive ? (
              <>
                <View style={[styles.timelineSection, !isLandscape && styles.timelineSectionPortrait]}>
                  <View style={styles.timelineLineRow}>
                    <Text style={styles.timeLabel}>{formatTime(isScrubbing ? scrubTime : currentTime)}</Text>
                  <View
                    {...seekPanResponder.panHandlers}
                    onLayout={(event) => setTrackWidth(Math.max(1, event.nativeEvent.layout.width))}
                    style={[styles.progressTouchArea, !isLandscape && styles.progressTouchAreaPortrait, styles.progressTouchAreaInline]}
                  >
                    <Pressable
                      accessibilityRole="adjustable"
                      accessibilityLabel="Video progress"
                      onPress={(event) => seekTo(event.nativeEvent.locationX)}
                      style={({ pressed }) => [styles.progressTrack, pressed && styles.progressTrackPressed]}
                    >
                      <View style={[styles.bufferedTrack, { width: `${bufferedProgress * 100}%` }]} />
                      <View style={[styles.progressFill, { width: `${(isScrubbing && duration ? scrubTime / duration : progress) * 100}%`, backgroundColor: colors.primary }]} />
                      <View style={[styles.progressThumb, { left: `${(isScrubbing && duration ? scrubTime / duration : progress) * 100}%`, borderColor: colors.primary, backgroundColor: colors.primary }, isScrubbing && styles.progressThumbActive]} />
                    </Pressable>
                    {isScrubbing ? (
                      <View pointerEvents="none" style={styles.scrubReadout}>
                        <Text style={styles.scrubReadoutLabel}>SEEKING</Text>
                        <Text style={styles.scrubReadoutTime}>{formatTime(scrubTime)}</Text>
                      </View>
                    ) : null}
                  </View>
                    <Text style={styles.timeLabelMuted}>{formatTime(duration)}</Text>
                    {selectedQuality ? <Text style={styles.timelineQuality}>{selectedQuality.replace(/p$/i, '')}p</Text> : null}
                  </View>
                </View>
              </>
            ) : (
              <View style={styles.liveRow}>
                <View style={[styles.liveDot, { backgroundColor: colors.primary }]} />
                <Text style={styles.liveLabel}>LIVE</Text>
                <Text style={styles.liveCaption}>{isSportsLive ? 'Live match coverage' : 'Playing live channel'}</Text>
              </View>
            )}
            <View style={[styles.quickActionRow, !isLandscape && styles.quickActionRowPortrait]}>
              <View style={[styles.quickActionLeftGroup, !isLandscape && styles.quickActionLeftGroupPortrait]}>
                {previousEpisode ? (
                  <Pressable onPress={() => navigateEpisode(previousEpisode)} accessibilityRole="button" accessibilityLabel="Previous episode" testID="player-previous-episode" style={({ pressed }) => [styles.episodeSkipButton, pressed && styles.pressed]}>
                    <Ionicons name="play-skip-back" color="#fff" size={20} />
                  </Pressable>
                ) : null}
                {nextEpisode ? (
                  <Pressable onPress={() => navigateEpisode(nextEpisode)} accessibilityRole="button" accessibilityLabel="Next episode" testID="player-next-episode" style={({ pressed }) => [styles.episodeSkipButton, pressed && styles.pressed]}>
                    <Ionicons name="play-skip-forward" color="#fff" size={20} />
                  </Pressable>
                ) : null}
                {isLandscape && !isLocal && !isPartialDownload && !isSportsContent && !isLive && !!url ? (
                  <Pressable onPress={() => void downloadCurrentVideo()} accessibilityRole="button" accessibilityLabel="Download this video" style={({ pressed }) => [styles.downloadButton, pressed && styles.pressed]}>
                    <Ionicons name="download-outline" size={18} color="#fff" />
                    <Text style={styles.downloadLabel}>Download</Text>
                  </Pressable>
                ) : null}
              </View>
              <View style={[styles.quickActionGroup, !isLandscape && styles.quickActionGroupPortrait]}>
                <Pressable
                  onPress={() => setVideoFit((fit) => fit === 'contain' ? 'cover' : 'contain')}
                  accessibilityRole="button"
                  accessibilityLabel={`Video fit ${videoFit === 'contain' ? 'contain' : 'crop to fill'}`}
                  accessibilityHint="Switches between showing the full frame and filling the screen."
                  testID="player-fit-mode"
                  style={({ pressed }) => [styles.actionButton, !isLandscape && styles.actionButtonPortrait, pressed && styles.pressed]}
                >
                  <Ionicons name={videoFit === 'contain' ? 'scan-outline' : 'contract-outline'} size={isLandscape ? 18 : 16} color="#fff" />
                  <Text style={styles.actionButtonLabel}>Fit</Text>
                </Pressable>
                <Pressable onPress={() => openSettings('language')} accessibilityRole="button" accessibilityLabel="Open audio and subtitle options" testID="player-subtitles" style={({ pressed }) => [styles.actionButton, !isLandscape && styles.actionButtonPortrait, pressed && styles.pressed]}>
                  <Ionicons name="chatbox-ellipses-outline" size={isLandscape ? 18 : 16} color="#fff" />
                  <Text style={styles.actionButtonLabel}>{isLandscape ? 'Language' : 'Subs'}</Text>
                </Pressable>
                <Pressable
                  onPress={() => chooseSpeed(speedSteps[(speedSteps.indexOf(speed) + 1) % speedSteps.length])}
                  accessibilityRole="button"
                  accessibilityLabel={`Playback speed ${speed} times`}
                  accessibilityHint="Cycles through playback speeds."
                  testID="player-speed"
                  style={({ pressed }) => [styles.actionButton, !isLandscape && styles.actionButtonPortrait, pressed && styles.pressed]}
                >
                  <Ionicons name="speedometer-outline" size={isLandscape ? 18 : 16} color="#fff" />
                  <Text style={styles.actionButtonLabel}>{speed}×</Text>
                </Pressable>
                <Pressable onPress={() => { setControlsLocked(true); setControlsVisible(false); }} accessibilityRole="button" accessibilityLabel="Lock player controls" testID="player-lock" style={({ pressed }) => [styles.actionButton, !isLandscape && styles.actionButtonPortrait, pressed && styles.pressed]}>
                  <Ionicons name="lock-closed-outline" size={isLandscape ? 17 : 15} color="#fff" />
                  <Text style={styles.actionButtonLabel}>Lock</Text>
                </Pressable>
                <Pressable
                  onPress={() => void (isLandscape ? restorePlayerOrientation() : rotateToLandscape())}
                  accessibilityRole="button"
                  accessibilityLabel={isLandscape ? 'Return to mini player' : 'Open fullscreen player'}
                  testID="player-custom-fullscreen"
                  style={({ pressed }) => [styles.actionButton, !isLandscape && styles.actionButtonPortrait, pressed && styles.pressed]}
                >
                  <Ionicons name={isLandscape ? 'contract-outline' : 'expand-outline'} size={isLandscape ? 18 : 16} color="#fff" />
                  <Text style={styles.actionButtonLabel}>{isLandscape ? 'Mini' : 'Fullscreen'}</Text>
                </Pressable>
              </View>
            </View>
          </View>
        </Animated.View>
      )}

      {!!seekFeedback && controlsVisible && !controlsLocked ? (
        <Animated.View
          entering={FadeIn.duration(90)}
          exiting={FadeOut.duration(180)}
          pointerEvents="none"
          style={[styles.seekFeedback, seekFeedback === 'back' ? styles.seekFeedbackLeft : styles.seekFeedbackRight]}
        >
          <Ionicons name={seekFeedback === 'back' ? 'play-back' : 'play-forward'} size={25} color="#fff" />
          <Text style={styles.seekFeedbackLabel}>10 SEC</Text>
        </Animated.View>
      ) : null}

      <SwipeFeedbackOverlay
        visible={!!swipeFeedback && !controlsLocked}
        type={swipeFeedback || 'volume'}
        percent={swipeFeedback === 'brightness' && !brightnessAvailable ? undefined : (swipeFeedback === 'brightness' ? brightness : volume) * 100}
        limitationNote={swipeFeedback === 'brightness' && !brightnessAvailable ? 'Brightness adjustment is not available on this device.' : undefined}
      />
      {!!playerNotice && controlsVisible && !controlsLocked ? (
        <View pointerEvents="none" style={styles.playerNoticeWrap}>
          <Text style={styles.playerNotice}>{playerNotice}</Text>
        </View>
      ) : null}

      <Modal
        visible={subtitleUrlModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setSubtitleUrlModalOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.subtitleModalBackdrop}
        >
          <View style={styles.subtitleModalCard}>
            <Text style={styles.settingsTitle}>Add subtitles from a URL</Text>
            <Text style={styles.settingsSubtitle}>Use a direct SRT or WebVTT file address.</Text>
            <TextInput
              value={subtitleUrlInput}
              onChangeText={(value) => { setSubtitleUrlInput(value); setSubtitleUrlError(''); }}
              placeholder="https://example.com/subtitles.vtt"
              placeholderTextColor="rgba(255,255,255,.4)"
              keyboardType="url"
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="Subtitle file URL"
              style={styles.subtitleUrlInput}
              returnKeyType="done"
              onSubmitEditing={applySubtitleUrl}
            />
            {!!subtitleUrlError ? <Text style={styles.subtitleError}>{subtitleUrlError}</Text> : null}
            <View style={styles.subtitleModalActions}>
              <Pressable onPress={() => setSubtitleUrlModalOpen(false)} style={[styles.subtitleModalButton, styles.subtitleModalCancel]}>
                <Text style={styles.subtitleModalButtonLabel}>Cancel</Text>
              </Pressable>
              <Pressable onPress={applySubtitleUrl} style={[styles.subtitleModalButton, styles.subtitleModalApply]}>
                <Text style={styles.subtitleModalButtonLabel}>Use subtitles</Text>
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {showSubtitleLoading ? (
        <View pointerEvents="none" style={[styles.captionWrap, subtitlePosition === 'top' ? { top: insets.top + 86 } : subtitlePosition === 'middle' ? styles.captionMiddle : { bottom: controlsVisible ? 152 : 62 }]}>
          <Text style={[styles.captionText, { color: subtitleColor, fontSize: subtitleFontSize, lineHeight: subtitleFontSize + 7 }]}>Loading {subtitleLanguage || 'subtitles'}…</Text>
        </View>
      ) : activeCaption ? (
        <View pointerEvents="none" style={[styles.captionWrap, subtitlePosition === 'top' ? { top: insets.top + 86 } : subtitlePosition === 'middle' ? styles.captionMiddle : { bottom: controlsVisible ? 152 : 62 }]}>
          <Text style={[styles.captionText, { color: subtitleColor, fontSize: subtitleFontSize, lineHeight: subtitleFontSize + 7 }]}>{activeCaption}</Text>
        </View>
      ) : null}
      <DownloadStartedSheet
        summary={downloadStarted}
        onClose={() => setDownloadStarted(null)}
        onViewDownloads={() => router.push(DOWNLOADING_TAB_ROUTE as never)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#050506', justifyContent: 'center' },
  sportsEmbedContainer: { ...StyleSheet.absoluteFill, backgroundColor: '#000' },
  sportsOpenButton: { position: 'absolute', top: 14, right: 14, zIndex: 14, minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 12, borderRadius: 20, backgroundColor: 'rgba(15,16,18,.76)', borderWidth: 1, borderColor: 'rgba(255,255,255,.16)' },
  sportsOpenLabel: { color: '#fff', fontFamily: 'Outfit_600SemiBold', fontSize: 10 },
  portraitInfoScroll: { ...StyleSheet.absoluteFill, zIndex: 0 },
  portraitInfoContent: { paddingHorizontal: 22 },
  portraitVideo: { position: 'absolute', top: 0, left: 0, right: 0, width: '100%', backgroundColor: '#050506' },
  portraitSurface: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1 },
  watchEyebrow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  watchLiveDot: { width: 7, height: 7, borderRadius: 4 },
  watchEyebrowText: { color: 'rgba(242,238,231,.56)', fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 1.55 },
  watchTitle: { color: '#f4f1ed', fontFamily: 'Outfit_700Bold', fontSize: 25, lineHeight: 31, letterSpacing: -.35 },
  watchMeta: { color: 'rgba(233,230,225,.58)', fontFamily: 'Outfit_400Regular', fontSize: 12, lineHeight: 18, marginTop: 6 },
  episodeCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 76, marginTop: 22, paddingHorizontal: 16, paddingVertical: 13, borderRadius: 17, backgroundColor: '#171719', borderWidth: 1, borderColor: 'rgba(255,255,255,.07)' },
  episodeCardCopy: { flex: 1, minWidth: 0 },
  episodeCardLabel: { color: 'rgba(236,232,225,.44)', fontFamily: 'Outfit_700Bold', fontSize: 8, letterSpacing: 1.3 },
  episodeCardTitle: { color: '#f4f1ed', fontFamily: 'Outfit_600SemiBold', fontSize: 13, marginTop: 5 },
  episodeCardActions: { flexDirection: 'row', gap: 8 },
  episodeInfoButton: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,.08)' },
  watchActionRow: { flexDirection: 'row', alignItems: 'center', gap: 13, marginTop: 18, minHeight: 44 },
  watchDownloadButton: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingHorizontal: 16, borderRadius: 22, backgroundColor: '#262628' },
  watchDownloadLabel: { color: '#f4f1ed', fontFamily: 'Outfit_600SemiBold', fontSize: 12 },
  watchActionHint: { flex: 1, color: 'rgba(233,230,225,.45)', fontFamily: 'Outfit_400Regular', fontSize: 10, lineHeight: 15 },
  chrome: { ...StyleSheet.absoluteFill, zIndex: 5, elevation: 8, justifyContent: 'space-between' },
  chromePortrait: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 5, elevation: 8, justifyContent: 'space-between' },
  topFade: { position: 'absolute', top: 0, left: 0, right: 0, height: 250 },
  bottomFade: { position: 'absolute', bottom: 0, left: 0, right: 0, height: 300 },
  closeButton: { position: 'absolute', left: 18, width: 42, height: 42, zIndex: 12, borderRadius: 21, backgroundColor: 'rgba(8,9,11,.48)', borderWidth: 1, borderColor: 'rgba(255,255,255,.2)', alignItems: 'center', justifyContent: 'center' },
  closeButtonPortrait: { left: 12, width: 38, height: 38, borderRadius: 19, backgroundColor: 'rgba(8,9,11,.54)' },
  topBar: { paddingHorizontal: 20, paddingLeft: 78, paddingBottom: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  topBarPortrait: { paddingHorizontal: 14, paddingLeft: 62, paddingBottom: 5, gap: 8 },
  titleWrap: { flex: 1, minWidth: 0 },
  title: { color: '#fff', fontFamily: 'Outfit_600SemiBold', fontSize: 15, letterSpacing: .05 },
  subtitle: { color: 'rgba(255,255,255,.64)', fontFamily: 'Outfit_400Regular', fontSize: 9, letterSpacing: .1, marginTop: 3 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 13 },
  headerAction: { minWidth: 35, alignItems: 'center', justifyContent: 'center', gap: 1 },
  headerActionLabel: { color: 'rgba(255,255,255,.84)', fontFamily: 'Outfit_400Regular', fontSize: 8 },
  iconButton: { width: 48, height: 48, borderRadius: 24, backgroundColor: 'rgba(235,238,242,.13)', borderWidth: 1, borderColor: 'rgba(255,255,255,.25)', alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOpacity: .28, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 5 },
  iconButtonActive: { backgroundColor: 'rgba(228,17,17,.42)', borderColor: 'rgba(255,255,255,.38)' },
  qualityBadge: { minWidth: 58, height: 38, paddingHorizontal: 13, borderRadius: 12, backgroundColor: 'rgba(16,18,22,.48)', borderWidth: 1, borderColor: 'rgba(255,255,255,.25)', alignItems: 'center', justifyContent: 'center' },
  qualityBadgeText: { color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 10, letterSpacing: .8 },
  settingsPanel: { position: 'absolute', alignSelf: 'center', right: '4%', bottom: 122, width: '92%', maxWidth: 440, maxHeight: '70%', overflow: 'hidden', borderRadius: 26, backgroundColor: 'rgba(19,21,25,.78)', borderWidth: 1, borderColor: 'rgba(255,255,255,.3)', zIndex: 9, shadowColor: '#000', shadowOpacity: .52, shadowRadius: 28, shadowOffset: { width: 0, height: 12 }, elevation: 18 },
  settingsPanelLandscape: { right: 18, bottom: 88, width: 356, maxHeight: '78%' },
  settingsPanelMenu: { maxWidth: 330, borderRadius: 20 },
  settingsPanelLandscapeMenu: { width: 242, maxHeight: '80%' },
  settingsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 19, paddingTop: 18, paddingBottom: 15, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,.15)', backgroundColor: 'rgba(255,255,255,.065)' },
  settingsTitle: { color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 15 },
  settingsSubtitle: { color: 'rgba(255,255,255,.58)', fontFamily: 'Outfit_400Regular', fontSize: 10, marginTop: 3 },
  settingsClose: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,.13)', borderWidth: 1, borderColor: 'rgba(255,255,255,.16)', alignItems: 'center', justifyContent: 'center' },
  settingsContent: { paddingHorizontal: 17, paddingTop: 7, paddingBottom: 20 },
  settingsMenuList: { gap: 2 },
  settingsMenuRow: { minHeight: 53, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 11, borderRadius: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,.1)' },
  settingsMenuCopy: { flex: 1, minWidth: 0, gap: 2 },
  settingSection: { color: 'rgba(244,224,204,.76)', fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 1.45, marginTop: 18, marginBottom: 10 },
  choiceWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choicePill: { minHeight: 40, paddingHorizontal: 14, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,.18)', backgroundColor: 'rgba(255,255,255,.075)', alignItems: 'center', justifyContent: 'center' },
  choicePillActive: { backgroundColor: 'rgba(228,17,17,.24)', borderColor: 'rgba(255,255,255,.58)', shadowColor: '#e41111', shadowOpacity: .16, shadowRadius: 8, elevation: 2 },
  choiceLabel: { color: 'rgba(255,255,255,.82)', fontFamily: 'Outfit_500Medium', fontSize: 10 },
  choiceLabelActive: { color: '#fff', fontFamily: 'Outfit_700Bold' },
  settingOption: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 12, borderRadius: 13, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,.07)' },
  settingOptionLabel: { color: '#fff', fontFamily: 'Outfit_500Medium', fontSize: 11 },
  settingsHint: { color: 'rgba(255,255,255,.54)', fontFamily: 'Outfit_400Regular', fontSize: 10, lineHeight: 15, marginHorizontal: 10, marginTop: 3 },
  subtitleImportActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  subtitleImportButton: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 13, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,255,255,.18)', backgroundColor: 'rgba(255,255,255,.08)' },
  subtitleImportLabel: { color: '#fff', fontFamily: 'Outfit_600SemiBold', fontSize: 11 },
  subtitleError: { color: '#ffb8b8', fontFamily: 'Outfit_500Medium', fontSize: 11, lineHeight: 16, marginHorizontal: 10, marginTop: 8 },
  subtitleStyleRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 10 },
  subtitleSizeControl: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  subtitleStyleButton: { width: 36, height: 36, borderRadius: 18, backgroundColor: 'rgba(255,255,255,.1)', alignItems: 'center', justifyContent: 'center' },
  disabledControl: { opacity: 0.42 },
  subtitleSizeValue: { minWidth: 22, color: '#fff', fontFamily: 'Outfit_600SemiBold', fontSize: 12, textAlign: 'center' },
  subtitleColorChoice: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 11, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,.18)', backgroundColor: 'rgba(255,255,255,.075)' },
  subtitleColorChoiceActive: { borderColor: 'rgba(255,255,255,.65)', backgroundColor: 'rgba(228,17,17,.2)' },
  subtitleColorSwatch: { width: 12, height: 12, borderRadius: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,.55)' },
  volumeLimitLabel: { color: '#fff', fontFamily: 'Outfit_600SemiBold', fontSize: 12, marginHorizontal: 10, marginBottom: 6 },
  volumeRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 5, paddingVertical: 2 },
  volumeButton: { width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(255,255,255,.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,.14)', alignItems: 'center', justifyContent: 'center' },
  volumeTrack: { flex: 1, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,.2)', overflow: 'hidden' },
  volumeFill: { height: '100%', borderRadius: 3 },
  infoRow: { minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,.08)' },
  infoLabel: { color: 'rgba(255,255,255,.58)', fontFamily: 'Outfit_500Medium', fontSize: 10 },
  infoValue: { flexShrink: 1, color: '#fff', fontFamily: 'Outfit_500Medium', fontSize: 10, textAlign: 'right' },
  centerDock: { minHeight: 120, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' },
  centerDockLandscape: { minHeight: 108 },
  centerDockPortrait: { minHeight: 47, transform: [{ translateY: 2 }] },
  centerControls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 38, paddingHorizontal: 10 },
  centerControlsPortrait: { gap: 22, paddingHorizontal: 7 },
  episodeSkipButton: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,.08)' },
  skipButton: { width: 54, height: 58, borderRadius: 28, backgroundColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  skipButtonPortrait: { width: 42, height: 44 },
  skipIconWrap: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  skipText: { position: 'absolute', color: '#fff', fontSize: 8, fontFamily: 'Outfit_700Bold', textShadowColor: 'rgba(0,0,0,.5)', textShadowRadius: 3 },
  playButton: { width: 68, height: 68, borderRadius: 34, backgroundColor: 'transparent', alignItems: 'center', justifyContent: 'center', paddingLeft: 4 },
  playButtonPortrait: { width: 58, height: 58, borderRadius: 29 },
  pressed: { transform: [{ scale: .94 }], opacity: .86 },
  bottomBar: { paddingHorizontal: 20, paddingTop: 16, marginHorizontal: 14, marginBottom: 9 },
  bottomBarPortrait: { paddingHorizontal: 14, paddingTop: 0, marginHorizontal: 4, marginBottom: 0 },
  timelineSection: { marginBottom: 12 },
  timelineSectionPortrait: { marginBottom: 3 },
  timelineLineRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  timelineLabels: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 2 },
  timeDivider: { color: 'rgba(255,255,255,.38)', fontFamily: 'Outfit_400Regular', fontSize: 11 },
  timeLabelMuted: { color: 'rgba(255,255,255,.55)', fontFamily: 'Outfit_500Medium', fontSize: 11, fontVariant: ['tabular-nums'] },
  timelineQuality: { color: 'rgba(255,255,255,.72)', fontFamily: 'Outfit_600SemiBold', fontSize: 9, letterSpacing: .9 },
  progressTouchArea: { height: 38, justifyContent: 'center' },
  progressTouchAreaPortrait: { height: 23, justifyContent: 'center' },
  progressTouchAreaInline: { flex: 1, marginHorizontal: 2 },
  progressTrack: { height: 3, borderRadius: 3, backgroundColor: 'rgba(255,255,255,.35)', overflow: 'visible' },
  progressTrackPressed: { height: 6 },
  bufferedTrack: { position: 'absolute', top: 0, left: 0, height: 3, borderRadius: 3, backgroundColor: 'rgba(255,255,255,.52)' },
  progressFill: { position: 'absolute', top: 0, left: 0, height: 3, borderRadius: 3 },
  progressThumb: { position: 'absolute', top: -5, width: 13, height: 13, marginLeft: -6, borderRadius: 7, borderWidth: 2, shadowColor: '#fff', shadowOpacity: .3, shadowRadius: 4, elevation: 3 },
  progressThumbActive: { transform: [{ scale: 1.24 }] },
  scrubReadout: { position: 'absolute', top: -50, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 14, backgroundColor: 'rgba(18,20,24,.84)', borderWidth: 1, borderColor: 'rgba(255,255,255,.24)' },
  scrubReadoutLabel: { color: 'rgba(255,255,255,.58)', fontFamily: 'Outfit_700Bold', fontSize: 8, letterSpacing: 1.1 },
  scrubReadoutTime: { color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 12, fontVariant: ['tabular-nums'] },
  timeRow: { flexDirection: 'row', alignItems: 'center', marginTop: 7, gap: 8 },
  timeLabel: { color: 'rgba(255,255,255,.94)', fontFamily: 'Outfit_600SemiBold', fontSize: 12, fontVariant: ['tabular-nums'] },
  downloadButton: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 9, paddingHorizontal: 13, borderRadius: 15, backgroundColor: 'rgba(255,255,255,.11)', borderWidth: 1, borderColor: 'rgba(255,255,255,.2)' },
  downloadLabel: { color: '#fff', fontFamily: 'Outfit_600SemiBold', fontSize: 10 },
  quickActionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 8, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,.18)' },
  quickActionRowPortrait: { paddingTop: 3, borderTopWidth: 0 },
  quickActionSpacer: { flex: 1 },
  quickActionLeftGroup: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 8 },
  quickActionLeftGroupPortrait: { gap: 2 },
  quickActionGroup: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  quickActionGroupPortrait: { gap: 2 },
  actionButton: { minWidth: 48, height: 38, paddingHorizontal: 8, borderRadius: 12, backgroundColor: 'rgba(12,14,17,.52)', borderWidth: 1, borderColor: 'rgba(255,255,255,.18)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5 },
  actionButtonPortrait: { minWidth: 36, height: 34, paddingHorizontal: 4, borderRadius: 11, gap: 2, borderWidth: 0 },
  actionButtonLabel: { color: 'rgba(255,255,255,.9)', fontFamily: 'Outfit_500Medium', fontSize: 9 },
  actionButtonActive: { borderColor: 'rgba(255,255,255,.65)', backgroundColor: 'rgba(255,255,255,.18)' },
  liveRow: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 37, marginBottom: 4 },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  liveLabel: { color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 10, letterSpacing: 1.1 },
  liveCaption: { color: 'rgba(255,255,255,.64)', fontFamily: 'Outfit_500Medium', fontSize: 11 },
  centerMessage: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: 26, gap: 13 },
  lockOverlay: { ...StyleSheet.absoluteFill, zIndex: 8, alignItems: 'center', justifyContent: 'center' },
  lockBadge: { width: 58, height: 58, borderRadius: 29, backgroundColor: 'rgba(0,0,0,.62)', borderWidth: 1, borderColor: 'rgba(255,255,255,.23)', alignItems: 'center', justifyContent: 'center' },
  lockHint: { color: 'rgba(255,255,255,.72)', fontFamily: 'Outfit_500Medium', fontSize: 11, marginTop: 9 },
  seekFeedback: { position: 'absolute', top: '40%', width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center', gap: 3, backgroundColor: 'rgba(10,12,16,.72)', borderWidth: 1, borderColor: 'rgba(255,255,255,.22)', zIndex: 7 },
  seekFeedbackLeft: { left: '17%' },
  seekFeedbackRight: { right: '17%' },
  seekFeedbackLabel: { color: 'rgba(255,255,255,.82)', fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: .6 },
  playerNoticeWrap: { position: 'absolute', top: '58%', left: 22, right: 22, alignItems: 'center', zIndex: 7 },
  playerNotice: { overflow: 'hidden', color: '#fff', fontFamily: 'Outfit_500Medium', fontSize: 12, lineHeight: 17, textAlign: 'center', paddingHorizontal: 14, paddingVertical: 9, borderRadius: 14, backgroundColor: 'rgba(16,18,22,.88)', borderWidth: 1, borderColor: 'rgba(255,255,255,.18)' },
  subtitleModalBackdrop: { flex: 1, justifyContent: 'center', padding: 22, backgroundColor: 'rgba(0,0,0,.74)' },
  subtitleModalCard: { width: '100%', maxWidth: 440, alignSelf: 'center', padding: 20, borderRadius: 22, backgroundColor: '#18191d', borderWidth: 1, borderColor: 'rgba(255,255,255,.18)' },
  subtitleUrlInput: { minHeight: 50, marginTop: 18, paddingHorizontal: 13, borderRadius: 12, borderWidth: 1, borderColor: 'rgba(255,255,255,.2)', color: '#fff', fontFamily: 'Outfit_400Regular', fontSize: 12, backgroundColor: 'rgba(255,255,255,.06)' },
  subtitleModalActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 9, marginTop: 18 },
  subtitleModalButton: { minHeight: 42, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 14 },
  subtitleModalCancel: { backgroundColor: 'rgba(255,255,255,.1)' },
  subtitleModalApply: { backgroundColor: '#b81119' },
  subtitleModalButtonLabel: { color: '#fff', fontFamily: 'Outfit_600SemiBold', fontSize: 11 },
  captionWrap: { position: 'absolute', left: 22, right: 22, alignItems: 'center', zIndex: 6 },
  captionMiddle: { top: '48%' },
  captionText: { overflow: 'hidden', color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 17, lineHeight: 24, textAlign: 'center', paddingHorizontal: 12, paddingVertical: 5, borderRadius: 6, backgroundColor: 'rgba(0,0,0,.78)', textShadowColor: 'rgba(0,0,0,.85)', textShadowOffset: { width: 1, height: 1 }, textShadowRadius: 3 },
  bufferText: { color: 'rgba(255,255,255,.76)', fontFamily: 'Outfit_600SemiBold', fontSize: 13, textAlign: 'center' },
  errorCard: { maxWidth: 320, alignItems: 'center', gap: 10, padding: 24, borderRadius: 20, backgroundColor: 'rgba(18,18,21,.92)' },
  errorTitle: { color: '#fff', fontFamily: 'Outfit_600SemiBold', fontSize: 16, textAlign: 'center', lineHeight: 23 },
  retryButton: { marginTop: 6, paddingHorizontal: 18, paddingVertical: 11, borderRadius: 22 },
  retryLabel: { color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 12 },
  stopAutoplayButton: { marginTop: 2, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,.35)' },
  stopAutoplayLabel: { color: 'rgba(255,255,255,.9)', fontFamily: 'Outfit_600SemiBold', fontSize: 12 },
});
