import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Image, ImageBackground } from 'expo-image';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, {
  FadeInDown,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSpring,
} from 'react-native-reanimated';
import { useColors } from '@/hooks/useColors';
import { AudioOption, getDetails, getRecommendations, getStreams, getSubtitles, isAdultContent, Movie, Stream } from '@/lib/providers';
import { userSafeErrorMessage } from '@/lib/userErrors';
import { PlaybackOptionsPanel } from '@/components/PlaybackOptionsPanel';
import { useFavorites } from '@/lib/Favorites';
import { useDownloads } from '@/lib/Downloads';
import {
  findMatchingDownloadVariant,
  getDownloadAudioLabel,
  getDownloadAudioVariantKey,
  normalizeDownloadResolution,
} from '@/lib/downloadVariants';
import { buildPlaybackSeasons, loadEpisodeSizes } from '@/lib/playbackSeasons';
import { saveProviderSubtitle } from '@/lib/savedSubtitles';
import { findPreferredSubtitle, getSubtitleMediaKey } from '@/lib/subtitles';
import { useUserPreferences } from '@/lib/UserPreferences';
import { useWatchHistory } from '@/lib/WatchHistory';
import { Loading, Problem, Rail } from '@/lib/ui';
import DownloadStartedSheet, { type DownloadStartedSummary } from '@/components/DownloadStartedSheet';
import { DOWNLOADING_TAB_ROUTE } from '@/lib/downloadNavigation';

export default function MovieDetails() {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const { id, detailPath: requestedDetailPath } = useLocalSearchParams<{ id?: string; detailPath?: string }>();
  const [season, setSeason] = useState(1);
  const [episode, setEpisode] = useState(1);
  const [showFullSynopsis, setShowFullSynopsis] = useState(false);
  const [isMuted, setIsMuted] = useState(true);
  const posterArrival = useSharedValue(0);
  const [selectedStreamId, setSelectedStreamId] = useState('');
  const [selectedAudio, setSelectedAudio] = useState('auto');
  const [selectedSubtitle, setSelectedSubtitle] = useState('');
  const [selectedDownloadEpisodes, setSelectedDownloadEpisodes] = useState<number[]>([]);
  const [downloadProgress, setDownloadProgress] = useState<{ current: number; total: number } | null>(null);
  const [downloadNotice, setDownloadNotice] = useState('');
  const [downloadStarted, setDownloadStarted] = useState<DownloadStartedSummary | null>(null);
  const [actionLoading, setActionLoading] = useState<'play' | 'download' | null>(null);
  const [actionError, setActionError] = useState('');
  const detailsQuery = useQuery({
    queryKey: ['details', id, requestedDetailPath],
    queryFn: () => getDetails(String(requestedDetailPath || id)),
    enabled: !!(requestedDetailPath || id),
    staleTime: 300_000,
  });
  const details = detailsQuery.data;
  const subject = details?.subject as Movie | undefined;
  const title = subject?.title || 'Movie details';
  const isSeries = subject?.subjectType === 2;
  const detailPath = String(subject?.detailPath || requestedDetailPath || id || '');
  const posterUrl = subject?.cover?.url || subject?.coverUrl || subject?.still?.url || '';
  const rawDubs = subject?.dubs?.length ? subject.dubs : details?.dubs || [];
  const audioDubs = useMemo<AudioOption[]>(() => (Array.isArray(rawDubs) ? rawDubs : [])
    .map((dub: any) => {
      const sourceSubjectId = String(dub.subjectId || dub.subject_id || '');
      const sourceDetailPath = String(dub.detailPath || dub.detail_path || '');
      const language = String(dub.lanName || dub.language || dub.lanCode || 'Audio dub');
      const isOriginal = !!dub.original;
      return {
        id: `dub:${sourceSubjectId}`,
        language,
        code: String(dub.lanCode || dub.languageCode || ''),
        label: `${language}${isOriginal ? ' · Original' : ''}`,
        kind: 'dub' as const,
        sourceSubjectId,
        sourceDetailPath,
        isOriginal,
      };
    })
    .filter((dub) => !!dub.sourceSubjectId && !!dub.sourceDetailPath), [subject?.dubs, details?.dubs]);
  const selectedDub = audioDubs.find((track) => track.id === selectedAudio);
  const playbackSubject = subject && selectedDub
    ? { ...subject, subjectId: selectedDub.sourceSubjectId!, detailPath: selectedDub.sourceDetailPath! }
    : subject;
  const sourceSeason = isSeries ? season : 0;
  const sourceEpisode = isSeries ? episode : 0;
  const trailerUrl = subject?.trailer?.videoAddress?.url;
  const trailerPlayer = useVideoPlayer(trailerUrl || null);
  const { items: favorites, toggle } = useFavorites();
  const { items: downloadItems, start: startDownload, canStart: canStartDownload } = useDownloads();
  const { record: recordWatch } = useWatchHistory();
  const { preferences } = useUserPreferences();
  const isFavorite = favorites.some((item) => item.subjectId === subject?.subjectId);
  const sourceQuery = useQuery({
    queryKey: ['movie-api-source', playbackSubject?.subjectId, playbackSubject?.detailPath, sourceSeason, sourceEpisode],
    queryFn: () => getStreams(playbackSubject!, sourceSeason, sourceEpisode),
    enabled: !!playbackSubject?.subjectId && !!playbackSubject?.detailPath,
    staleTime: 0,
    refetchOnReconnect: true,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const recommendationsQuery = useQuery({
    queryKey: ['recommendations', subject?.subjectId],
    queryFn: () => getRecommendations(String(subject!.subjectId), details),
    enabled: !!subject?.subjectId,
    staleTime: 300_000,
  });
  const recommendationItems = (recommendationsQuery.data || []).filter((movie) => (
    !preferences.parentalControlsEnabled || !isAdultContent(movie)
  ));
  const directEpisodes = details?.resource?.episodes || details?.episodes;
  const rawSeasons = details?.resource?.seasons?.length
    ? details.resource.seasons
    : subject?.seasons?.length
      ? subject.seasons
      : Array.isArray(directEpisodes)
        ? [{ se: details?.resource?.season || details?.season || 1, episodes: directEpisodes }]
        : [];
  const playbackSeasons = useMemo(() => buildPlaybackSeasons(rawSeasons), [rawSeasons]);
  const activeSeason = playbackSeasons.find((item) => item.number === season);
  const streams = sourceQuery.data || [];
  const selectedStream = streams.find((stream) => stream.id === selectedStreamId) || streams[0];
  const episodeResourcesQuery = useQuery({
    queryKey: ['episode-source-sizes', playbackSubject?.subjectId, playbackSubject?.detailPath, sourceSeason],
    queryFn: () => loadEpisodeSizes(playbackSubject!, sourceSeason, activeSeason?.episodes || []),
    enabled: isSeries && !!playbackSubject?.subjectId && !!activeSeason?.episodes.length,
    staleTime: 300_000,
    retry: false,
  });
  const subtitleQuery = useQuery({
    queryKey: ['movie-api-subtitles', playbackSubject?.subjectId, playbackSubject?.detailPath, sourceSeason, sourceEpisode, selectedStream?.id],
    queryFn: () => selectedStream?.subtitles.length
      ? Promise.resolve(selectedStream.subtitles)
      : getSubtitles(playbackSubject!, selectedStream!, sourceSeason, sourceEpisode),
    enabled: !!playbackSubject?.subjectId && !!selectedStream?.id,
    staleTime: 60_000,
    retry: false,
  });
  const embeddedAudioTracks = useMemo(
    () => [...new Map(streams.flatMap((stream) => stream.audioTracks).map((track) => [track.id || track.code || track.label, track])).values()],
    [streams],
  );
  const audioTracks = useMemo(() => [...audioDubs, ...embeddedAudioTracks], [audioDubs, embeddedAudioTracks]);
  const subtitles = selectedStream?.subtitles.length ? selectedStream.subtitles : subtitleQuery.data || [];
  const selectedAudioVariantKey = getDownloadAudioVariantKey(selectedAudio, audioTracks);
  const selectedAudioLabel = getDownloadAudioLabel(selectedAudio, audioTracks);
  const existingMovieVariant = useMemo(() => {
    if (isSeries || !subject || !playbackSubject || !selectedStream) return undefined;
    return findMatchingDownloadVariant(downloadItems, {
      kind: 'movie',
      sourceSubjectId: String(playbackSubject.subjectId),
      sourceDetailPath: String(playbackSubject.detailPath || detailPath),
      baseTitle: title,
      audioVariantKey: selectedAudioVariantKey,
      audioLabel: selectedAudioLabel,
      resolution: normalizeDownloadResolution(selectedStream.quality),
    });
  }, [
    detailPath,
    downloadItems,
    isSeries,
    playbackSubject,
    selectedAudioLabel,
    selectedAudioVariantKey,
    selectedStream,
    subject,
    title,
  ]);
  const existingEpisodeVariants = useMemo(() => {
    if (!isSeries || !subject || !playbackSubject || !selectedStream || !activeSeason) return {};
    return Object.fromEntries(activeSeason.episodes.flatMap((item) => {
      const baseTitle = `${title} S${season} E${item.number} · ${item.title}`;
      const match = findMatchingDownloadVariant(downloadItems, {
        kind: 'episode',
        sourceSubjectId: String(playbackSubject.subjectId),
        sourceDetailPath: String(playbackSubject.detailPath || detailPath),
        seriesKey: String(subject.subjectId),
        seriesTitle: title,
        season,
        episode: item.number,
        baseTitle,
        audioVariantKey: selectedAudioVariantKey,
        audioLabel: selectedAudioLabel,
        resolution: normalizeDownloadResolution(selectedStream.quality),
      });
      return match
        ? [[item.number, {
            state: match.state,
            resolution: match.resolution || selectedStream.quality,
            audioLabel: match.audioLabel || selectedAudioLabel,
          }]]
        : [];
    }));
  }, [
    activeSeason,
    detailPath,
    downloadItems,
    isSeries,
    playbackSubject,
    season,
    selectedAudioLabel,
    selectedAudioVariantKey,
    selectedStream,
    subject,
    title,
  ]);

  const savePreferredSubtitleForMedia = async (
    stream: Stream,
    targetSubject: Movie,
    targetSeason: number,
    targetEpisode: number,
    targetTitle: string,
  ): Promise<string | null> => {
    const preferredLanguage = preferences.preferredSubtitleLanguage;
    if (!preferredLanguage) return null;
    const tracks = stream.subtitles?.length
      ? stream.subtitles
      : await getSubtitles(targetSubject, stream, targetSeason, targetEpisode);
    const match = findPreferredSubtitle(tracks, preferredLanguage);
    if (!match) return null;
    const mediaKey = getSubtitleMediaKey(
      String(targetSubject.subjectId),
      targetSubject.subjectType === 2 ? 'series' : 'movie',
      targetSeason,
      targetEpisode,
    );
    const saved = await saveProviderSubtitle({
      mediaKey,
      mediaTitle: targetTitle,
      language: match.language,
      code: match.code,
      sourceUrl: match.url,
    });
    return saved.file.language;
  };

  useEffect(() => {
    if (playbackSeasons.length && !playbackSeasons.some((item) => item.number === season)) {
      setSeason(playbackSeasons[0].number);
      setEpisode(1);
    }
  }, [playbackSeasons, season]);

  useEffect(() => {
    const streams = sourceQuery.data || [];
    if (!streams.length) return;
    setSelectedStreamId((current) => streams.some((stream) => stream.id === current) ? current : streams[0].id);
  }, [sourceQuery.data]);

  useEffect(() => {
    if (selectedSubtitle && !subtitles.some((subtitle) => subtitle.url === selectedSubtitle)) {
      setSelectedSubtitle('');
    }
    if (selectedAudio !== 'auto' && !audioTracks.some((track) => track.id === selectedAudio || track.code === selectedAudio)) {
      setSelectedAudio('auto');
    }
  }, [selectedStreamId, selectedSubtitle, selectedAudio, subtitles, audioTracks]);

  useEffect(() => {
    trailerPlayer.muted = isMuted;
  }, [trailerPlayer, isMuted]);

  useEffect(() => {
    posterArrival.value = 0;
    posterArrival.value = withDelay(100, withSpring(1, { damping: 22, stiffness: 105, mass: 0.9 }));
  }, [id, posterArrival]);

  useFocusEffect(
    useCallback(() => {
      if (!trailerUrl) return undefined;
      trailerPlayer.loop = true;
      trailerPlayer.muted = isMuted;
      trailerPlayer.play();
      return () => trailerPlayer.pause();
    }, [trailerPlayer, trailerUrl, isMuted]),
  );

  const changeSeason = (nextSeason: number) => {
    setSeason(nextSeason);
    setEpisode(1);
    setSelectedDownloadEpisodes([]);
    setDownloadNotice('');
    setActionError('');
  };

  const toggleDownloadEpisode = (episodeNumber: number) => {
    if (existingEpisodeVariants[episodeNumber]) return;
    setSelectedDownloadEpisodes((current) => current.includes(episodeNumber)
      ? current.filter((number) => number !== episodeNumber)
      : [...current, episodeNumber].sort((a, b) => a - b));
    setDownloadNotice('');
    setActionError('');
  };

  const toggleSelectAllEpisodes = () => {
    const availableEpisodes = activeSeason?.episodes
      .map((item) => item.number)
      .filter((number) => !existingEpisodeVariants[number]) || [];
    const allSelected = availableEpisodes.length > 0
      && availableEpisodes.every((number) => selectedDownloadEpisodes.includes(number));
    setSelectedDownloadEpisodes(allSelected ? [] : availableEpisodes);
    setDownloadNotice('');
    setActionError('');
  };

  const refreshSelectedStream = async (requested?: Stream): Promise<Stream> => {
    const result = await sourceQuery.refetch();
    if (result.isError) {
      throw result.error instanceof Error ? result.error : new Error('The Movie API could not refresh this stream.');
    }
    const freshStreams = result.data || [];
    const selected = freshStreams.find((stream) => stream.id === (requested || selectedStream)?.id)
      || freshStreams.find((stream) => stream.quality === (requested || selectedStream)?.quality)
      || freshStreams[0];
    if (!selected?.url) throw new Error('No playable source is available for this title, episode, and audio selection.');
    setSelectedStreamId(selected.id);
    return selected;
  };

  const openPlayer = async (requested?: Stream) => {
    if (!subject || actionLoading) return;
    setActionLoading('play');
    setActionError('');
    try {
      const stream = await refreshSelectedStream(requested);
      const audioChoice = audioTracks.find((track) => track.id === selectedAudio || track.code === selectedAudio);
      const oldSubtitle = subtitles.find((item) => item.url === selectedSubtitle);
      const playerSubject = playbackSubject || subject;
      let freshSubtitleOptions = stream.subtitles;
      if (selectedSubtitle && !freshSubtitleOptions.some((item) => item.url === selectedSubtitle)) {
        freshSubtitleOptions = await getSubtitles(playerSubject, stream, sourceSeason, sourceEpisode);
      }
      const freshSubtitle = freshSubtitleOptions.find((item) => item.url === selectedSubtitle)
        || freshSubtitleOptions.find((item) => item.code === oldSubtitle?.code || item.language === oldSubtitle?.language)
        || oldSubtitle;
      recordWatch(subject, isSeries ? { season: sourceSeason, episode: sourceEpisode } : undefined);
      router.push({
        pathname: '/player',
        params: {
          title,
          episodeTitle: isSeries ? activeSeason?.episodes.find((item) => item.number === sourceEpisode)?.title || '' : '',
          episodeNumbers: isSeries ? activeSeason?.episodes.map((item) => item.number).join(',') || '' : '',
          posterUrl,
          id: String(playerSubject.subjectId),
          detailPath: String(playerSubject.detailPath || detailPath),
          seriesKey: isSeries ? String(subject.subjectId) : '',
          season: String(sourceSeason),
          episode: String(sourceEpisode),
          kind: isSeries ? 'series' : 'movie',
          subjectType: String(subject.subjectType || 1),
          quality: stream.quality,
          audio: audioChoice?.kind === 'embedded' ? selectedAudio : 'auto',
          subtitleUrl: freshSubtitle?.url || '',
          subtitleLanguage: freshSubtitle?.language || '',
          url: stream.url,
        },
      });
    } catch (error) {
      setActionError(userSafeErrorMessage(error, 'Could not load this stream. Check your connection and try again.'));
    } finally {
      setActionLoading(null);
    }
  };

  const downloadSelected = async () => {
    if (!subject || actionLoading) return;
    setActionLoading('download');
    setActionError('');
    setDownloadNotice('');
    setDownloadStarted(null);
    try {
      if (!(await canStartDownload())) throw new Error('Your download network setting is blocking this connection.');
      const stream = await refreshSelectedStream();
      const downloadUrl = stream.downloadUrl || stream.proxyUrl || stream.url;
      if (!downloadUrl) throw new Error('This source does not provide a downloadable file.');
      const audioSuffix = selectedAudioVariantKey === 'auto' ? '' : ` · ${selectedAudioLabel}`;
      const episodeTitle = isSeries
        ? activeSeason?.episodes.find((item) => item.number === sourceEpisode)?.title
          || `Episode ${String(sourceEpisode).padStart(2, '0')}`
        : '';
      const mediaTitle = isSeries
        ? `${title} S${sourceSeason} E${sourceEpisode} · ${episodeTitle}`
        : title;
      const started = await startDownload(
        `${mediaTitle}${audioSuffix} · ${stream.quality}p`,
        downloadUrl,
        {
          ...(isSeries ? {
            seriesKey: String(subject.subjectId),
            seriesTitle: title,
            seriesDetailPath: String(subject.detailPath || detailPath),
            season: sourceSeason,
            episode: sourceEpisode,
            episodeTitle,
          } : {}),
          posterUrl,
          sourceSubjectId: String(playbackSubject?.subjectId || subject.subjectId),
          sourceDetailPath: String(playbackSubject?.detailPath || detailPath),
          baseTitle: mediaTitle,
          audioVariantKey: selectedAudioVariantKey,
          audioLabel: selectedAudioLabel,
          resolution: normalizeDownloadResolution(stream.quality),
          sourceKind: stream.sourceKind,
          sourceLabel: stream.sourceKind === 'fallback' ? 'Backup' : 'MovieBox',
        },
        stream.headers,
      );
      if (!started) return;
      let message = isSeries ? 'The episode is downloading.' : 'The movie is downloading.';
      if (preferences.preferredSubtitleLanguage) {
        try {
          const savedLanguage = await savePreferredSubtitleForMedia(
            stream,
            playbackSubject || subject,
            sourceSeason,
            sourceEpisode,
            mediaTitle,
          );
          message += savedLanguage
            ? ` ${savedLanguage} subtitles were saved for offline playback.`
            : ` No ${preferences.preferredSubtitleLanguage} subtitle track was provided.`;
        } catch {
          message += ' The preferred subtitle could not be saved.';
        }
      }
      setDownloadNotice(message);
      const subtitleDetails = message.replace(/^The (?:episode|movie) is downloading\.\s*/, '').trim();
      setDownloadStarted({
        itemCount: 1,
        itemKind: isSeries ? 'episode' : 'movie',
        details: subtitleDetails || undefined,
      });
    } catch (error) {
      setActionError(userSafeErrorMessage(error, 'Could not prepare this download. Check your connection and try again.'));
    } finally {
      setActionLoading(null);
    }
  };

  const downloadEpisodes = async () => {
    const episodeNumbers = [...new Set(selectedDownloadEpisodes)]
      .filter((number) => !existingEpisodeVariants[number])
      .sort((a, b) => a - b);
    if (!subject || !playbackSubject || !selectedStream || !episodeNumbers.length || actionLoading) return;
    if (Platform.OS === 'web') {
      setActionError('Episode downloads are available in the Android app.');
      return;
    }

    setActionLoading('download');
    setActionError('');
    setDownloadNotice('');
    setDownloadStarted(null);
    setDownloadProgress({ current: 0, total: episodeNumbers.length });
    const failedEpisodes: number[] = [];
    let queued = 0;
    let subtitlesSaved = 0;
    let subtitlesUnavailable = 0;
    const selectedResolution = normalizeDownloadResolution(selectedStream.quality);

    try {
      if (!(await canStartDownload())) {
        setActionError('Your download network setting is blocking this connection.');
        return;
      }
      for (let offset = 0; offset < episodeNumbers.length; offset += 3) {
        const batch = episodeNumbers.slice(offset, offset + 3);
        const resolved = await Promise.all(batch.map(async (episodeNumber) => {
          try {
            const availableStreams = await getStreams(playbackSubject, sourceSeason, episodeNumber);
            const stream = availableStreams.find(
              (item) => normalizeDownloadResolution(item.quality) === selectedResolution,
            );
            return { episodeNumber, stream };
          } catch {
            return { episodeNumber, stream: undefined };
          }
        }));

        for (const { episodeNumber, stream } of resolved) {
          const downloadUrl = stream?.downloadUrl || stream?.proxyUrl || stream?.url;
          if (!stream || !downloadUrl) {
            failedEpisodes.push(episodeNumber);
            continue;
          }
          const episodeTitle = activeSeason?.episodes.find((item) => item.number === episodeNumber)?.title
            || `Episode ${String(episodeNumber).padStart(2, '0')}`;
          const audioSuffix = selectedAudioVariantKey === 'auto' ? '' : ` · ${selectedAudioLabel}`;
          const baseTitle = `${title} S${season} E${episodeNumber} · ${episodeTitle}`;
          const downloadTitle = `${baseTitle}${audioSuffix} · ${stream.quality}p`;
          const started = await startDownload(downloadTitle, downloadUrl, {
            seriesKey: String(subject.subjectId),
            seriesTitle: title,
            seriesDetailPath: String(subject.detailPath || detailPath),
            posterUrl,
            season,
            episode: episodeNumber,
            episodeTitle,
            sourceSubjectId: String(playbackSubject.subjectId),
            sourceDetailPath: String(playbackSubject.detailPath || detailPath),
            baseTitle,
            audioVariantKey: selectedAudioVariantKey,
            audioLabel: selectedAudioLabel,
            resolution: normalizeDownloadResolution(stream.quality),
            sourceKind: stream.sourceKind,
            sourceLabel: stream.sourceKind === 'fallback' ? 'Backup' : 'MovieBox',
          }, stream.headers);
          if (started) {
            queued += 1;
            if (preferences.preferredSubtitleLanguage) {
              try {
                const savedLanguage = await savePreferredSubtitleForMedia(
                  stream,
                  playbackSubject,
                  sourceSeason,
                  episodeNumber,
                  `${title} S${season} E${episodeNumber} · ${episodeTitle}`,
                );
                if (savedLanguage) subtitlesSaved += 1;
                else subtitlesUnavailable += 1;
              } catch {
                subtitlesUnavailable += 1;
              }
            }
          }
          else failedEpisodes.push(episodeNumber);
        }
        setDownloadProgress({ current: Math.min(offset + batch.length, episodeNumbers.length), total: episodeNumbers.length });
      }

      if (queued) {
        const subtitleNotice = preferences.preferredSubtitleLanguage
          ? subtitlesSaved
            ? ` ${subtitlesSaved} preferred subtitle file${subtitlesSaved === 1 ? '' : 's'} saved.`
            : ''
          : '';
        const unavailableNotice = subtitlesUnavailable
          ? ` ${subtitlesUnavailable} preferred subtitle track${subtitlesUnavailable === 1 ? ' was' : 's were'} unavailable or could not be saved.`
          : '';
        setDownloadNotice(`${queued} episode download${queued === 1 ? '' : 's'} started. Track progress in Downloads.${subtitleNotice}${unavailableNotice}`);
        const failedNotice = failedEpisodes.length
          ? `${failedEpisodes.length} selected episode${failedEpisodes.length === 1 ? ' was' : 's were'} not started.`
          : '';
        setDownloadStarted({
          itemCount: queued,
          itemKind: 'episode',
          details: [failedNotice, subtitleNotice.trim(), unavailableNotice.trim()].filter(Boolean).join(' ') || undefined,
        });
      }
      if (failedEpisodes.length) {
        setActionError(`${failedEpisodes.length} selected episode${failedEpisodes.length === 1 ? '' : 's'} had no source for the selected audio and resolution.`);
      }
    } catch (error) {
      setActionError(userSafeErrorMessage(error, 'Could not prepare the selected episode downloads. Check your connection and try again.'));
    } finally {
      setActionLoading(null);
      setDownloadProgress(null);
    }
  };

  const openRecommendation = (movie: Movie) => {
    router.push({ pathname: '/movie', params: { id: String(movie.subjectId), detailPath: String(movie.detailPath || '') } });
  };

  const synopsis = String(subject?.description || details?.description || '').trim();
  const actors = (details?.stars || []).filter((person: any) => person.staffType === 1 && person.staffId);
  const crew = (details?.stars || []).filter((person: any) => person.staffType !== 1);
  const image = subject?.cover?.url || subject?.coverUrl || subject?.still?.url || '';
  const heroHeight = Math.min(650, Math.max(540, screenHeight * 0.72));
  const posterStyle = useAnimatedStyle(() => {
    const startWidth = Math.min(screenWidth * 0.76, 310);
    const startHeight = heroHeight * 0.66;
    return {
      left: interpolate(posterArrival.value, [0, 1], [(screenWidth - startWidth) / 2, 20]),
      top: interpolate(posterArrival.value, [0, 1], [heroHeight * 0.035, heroHeight - 194]),
      width: interpolate(posterArrival.value, [0, 1], [startWidth, 104]),
      height: interpolate(posterArrival.value, [0, 1], [startHeight, 154]),
      borderRadius: interpolate(posterArrival.value, [0, 1], [24, 17]),
    };
  });
  const heroContentStyle = useAnimatedStyle(() => ({
    opacity: posterArrival.value,
    transform: [{ translateY: interpolate(posterArrival.value, [0, 1], [17, 0]) }],
  }));

  if (detailsQuery.isLoading) {
    return <View style={{ flex: 1, backgroundColor: colors.background }}><Loading label="Loading title details…"/></View>;
  }
  if (!subject) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
        <Pressable onPress={() => router.back()} accessibilityLabel="Go back" style={{ padding: 18 }}>
          <Ionicons name="arrow-back" size={23} color={colors.foreground} />
        </Pressable>
        <Problem message={detailsQuery.error?.message || 'This title could not be found.'} retry={() => void detailsQuery.refetch()} />
      </View>
    );
  }

  const playSelected = () => { void openPlayer(selectedStream); };

  return (
    <>
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ paddingBottom: 116 }}
      showsVerticalScrollIndicator={false}
    >
      <View style={{ height: heroHeight, backgroundColor: colors.card, overflow: 'hidden' }}>
        <ImageBackground source={{ uri: image }} contentFit="cover" cachePolicy="disk" transition={260} style={StyleSheet.absoluteFill} />
        {trailerUrl ? (
          <VideoView
            player={trailerPlayer}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            surfaceType={Platform.OS === 'android' ? 'textureView' : undefined}
            nativeControls={false}
          />
        ) : null}
        <LinearGradient
          colors={['rgba(8,9,11,.2)', 'rgba(8,9,11,.05)', 'rgba(8,9,11,.34)', colors.background]}
          locations={[0, 0.38, 0.66, 1]}
          style={StyleSheet.absoluteFill}
        />
        <Pressable
          onPress={() => router.back()}
          accessibilityLabel="Go back"
          style={{ position: 'absolute', top: insets.top + 8, left: 18, width: 43, height: 43, borderRadius: 24, backgroundColor: 'rgba(8,9,11,.62)', borderWidth: 1, borderColor: 'rgba(255,255,255,.13)', alignItems: 'center', justifyContent: 'center', zIndex: 7 }}
        >
          <Ionicons name="arrow-back" size={21} color={colors.foreground} />
        </Pressable>
        {trailerUrl ? (
          <Pressable
            onPress={() => setIsMuted((muted) => !muted)}
            accessibilityLabel={isMuted ? 'Unmute background trailer' : 'Mute background trailer'}
            style={{ position: 'absolute', top: insets.top + 8, right: 18, width: 43, height: 43, borderRadius: 24, backgroundColor: 'rgba(8,9,11,.62)', borderWidth: 1, borderColor: 'rgba(255,255,255,.13)', alignItems: 'center', justifyContent: 'center', zIndex: 7 }}
          >
            <Ionicons name={isMuted ? 'volume-mute-outline' : 'volume-high-outline'} size={19} color={colors.foreground} />
          </Pressable>
        ) : null}

        <Animated.View
          pointerEvents="none"
          style={[{ position: 'absolute', overflow: 'hidden', zIndex: 5, borderWidth: 1, borderColor: 'rgba(255,255,255,.38)', backgroundColor: colors.card, shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 22, shadowOffset: { width: 0, height: 12 }, elevation: 12 }, posterStyle]}
        >
          <Image source={{ uri: image }} contentFit="cover" cachePolicy="disk" transition={320} style={{ width: '100%', height: '100%' }} />
          <LinearGradient colors={['transparent', 'rgba(0,0,0,.36)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 54 }} />
        </Animated.View>

        <Animated.View style={[{ position: 'absolute', left: 140, right: 18, bottom: 22, zIndex: 4 }, heroContentStyle]}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 7 }}>
            <View style={{ paddingHorizontal: 8, paddingVertical: 4, borderRadius: 7, backgroundColor: colors.primary }}>
              <Text style={{ color: colors.primaryForeground, fontFamily: 'Outfit_700Bold', fontSize: 8, letterSpacing: 1 }}>{isSeries ? 'SERIES' : 'MOVIE'}</Text>
            </View>
            <Text style={{ color: 'rgba(255,255,255,.86)', fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>
              {subject.releaseDate?.slice(0, 4) || 'FEATURED'}  ·  ★ {subject.imdbRatingValue || subject.rating || '—'}
            </Text>
          </View>
          <Text numberOfLines={2} style={{ color: colors.foreground, fontFamily: 'Outfit_800ExtraBold', fontSize: 22, lineHeight: 26 }}>
            {title}
          </Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 11 }}>
            <Pressable
              onPress={playSelected}
              testID="play-movie"
              style={{ minHeight: 39, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: colors.foreground, borderRadius: 20, paddingHorizontal: 13 }}
            >
              <Ionicons name="play" size={14} color={colors.background} />
              <Text style={{ color: colors.background, fontFamily: 'Outfit_700Bold', fontSize: 11 }}>Watch now</Text>
            </Pressable>
            <Pressable
              onPress={() => toggle(subject)}
              accessibilityLabel={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              style={{ width: 39, height: 39, borderRadius: 20, backgroundColor: 'rgba(255,255,255,.13)', borderWidth: 1, borderColor: 'rgba(255,255,255,.28)', alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name={isFavorite ? 'heart' : 'heart-outline'} size={17} color={isFavorite ? colors.primary : colors.foreground} />
            </Pressable>
          </View>
        </Animated.View>
      </View>

      {subject.genre ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 20, paddingTop: 18 }}>
          {String(subject.genre).split(',').map((genre: string) => (
            <View key={genre.trim()} style={{ borderRadius: 20, backgroundColor: colors.card, paddingHorizontal: 12, paddingVertical: 7, borderWidth: 1, borderColor: colors.border }}>
              <Text style={{ color: colors.mutedForeground, fontSize: 11, fontFamily: 'Outfit_500Medium' }}>{genre.trim()}</Text>
            </View>
          ))}
        </ScrollView>
      ) : null}

      {synopsis ? (
        <View style={{ marginHorizontal: 16, marginTop: 17, padding: 13, borderRadius: 17, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 14 }}>Synopsis</Text>
          <Text
            numberOfLines={showFullSynopsis ? undefined : 3}
            style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 17, marginTop: 6 }}
          >
            {synopsis}
          </Text>
          {synopsis.length > 170 ? (
            <Pressable
              onPress={() => setShowFullSynopsis((expanded) => !expanded)}
              accessibilityRole="button"
              accessibilityLabel={showFullSynopsis ? 'Show less synopsis' : 'Show more synopsis'}
              style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4, paddingTop: 7, paddingRight: 8 }}
            >
              <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 11 }}>
                {showFullSynopsis ? 'Less' : 'More'}
              </Text>
              <Ionicons name={showFullSynopsis ? 'chevron-up' : 'chevron-down'} size={13} color={colors.primary} />
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {isSeries || subject ? (
        <PlaybackOptionsPanel
          title={title}
          isSeries={isSeries}
          seasons={playbackSeasons}
          selectedSeason={season}
          selectedEpisode={episode}
          onSeasonChange={changeSeason}
          onEpisodeChange={setEpisode}
          streams={streams}
          episodeResources={episodeResourcesQuery.data}
          episodeResourcesLoading={episodeResourcesQuery.isFetching}
          loading={sourceQuery.isFetching}
          error={sourceQuery.isError ? sourceQuery.error.message : undefined}
          onRetry={() => { setActionError(''); void sourceQuery.refetch(); }}
          actionLoading={actionLoading}
          selectedStreamId={selectedStreamId}
          onStreamChange={setSelectedStreamId}
          selectedAudio={selectedAudio}
          audioTracks={audioTracks}
          onAudioChange={setSelectedAudio}
          selectedSubtitle={selectedSubtitle}
          subtitles={subtitles}
          subtitlesLoading={subtitleQuery.isFetching && !subtitles.length}
          onSubtitleChange={setSelectedSubtitle}
          selectedDownloadEpisodes={selectedDownloadEpisodes}
          alreadyDownloadedEpisodes={existingEpisodeVariants}
          downloadAlreadyExists={existingMovieVariant ? { state: existingMovieVariant.state } : undefined}
          onToggleDownloadEpisode={toggleDownloadEpisode}
          onSelectAllEpisodes={toggleSelectAllEpisodes}
          onDownloadEpisodes={() => { void downloadEpisodes(); }}
          downloadProgress={downloadProgress}
          downloadNotice={downloadNotice}
          actionError={actionError}
          onDownload={() => { void downloadSelected(); }}
        />
      ) : null}

      {actors.length ? (
        <View style={{ marginTop: 30 }}>
          <View style={{ paddingHorizontal: 20, marginBottom: 12 }}>
            <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 20 }}>Cast</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 12, marginTop: 2 }}>Actors and actresses</Text>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 13, paddingHorizontal: 20 }}>
            {actors.map((person: any, index: number) => (
              <Animated.View key={`${person.staffId}-${index}`} entering={FadeInDown.delay(index * 35).duration(360)} style={{ width: 78, alignItems: 'center' }}>
                <Pressable
                  onPress={() => router.push({
                    pathname: '/actor/[staffId]',
                    params: {
                      staffId: String(person.staffId),
                      name: String(person.name || 'Actor'),
                      avatarUrl: String(person.avatarUrl || ''),
                      character: String(person.character || ''),
                    },
                  } as any)}
                  accessibilityRole="button"
                  accessibilityLabel={`See ${person.name || 'actor'} filmography`}
                  testID={`cast-${person.staffId}`}
                  style={{ width: '100%', alignItems: 'center' }}
                >
                  {person.avatarUrl ? (
                    <Image source={{ uri: person.avatarUrl }} contentFit="cover" cachePolicy="disk" transition={180} style={{ width: 66, height: 66, borderRadius: 34, backgroundColor: colors.card }} />
                  ) : (
                    <View style={{ width: 66, height: 66, borderRadius: 34, backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name="person-outline" size={24} color={colors.mutedForeground} />
                    </View>
                  )}
                  <Text numberOfLines={1} style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 11, marginTop: 8, textAlign: 'center' }}>
                    {person.name}
                  </Text>
                  <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 2, textAlign: 'center' }}>
                    {person.character || 'Cast'}
                  </Text>
                </Pressable>
              </Animated.View>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {crew.length ? (
        <View style={{ marginTop: 25 }}>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 20, paddingHorizontal: 20, marginBottom: 12 }}>Featured creators</Text>
          <View style={{ gap: 9, paddingHorizontal: 20 }}>
            {crew.slice(0, 6).map((person: any, index: number) => (
              <Animated.View key={`${person.staffId}-${index}`} entering={FadeInDown.delay(index * 35).duration(360)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: 15, backgroundColor: colors.card, padding: 12 }}>
                {person.avatarUrl ? (
                  <Image source={{ uri: person.avatarUrl }} contentFit="cover" cachePolicy="disk" transition={180} style={{ width: 45, height: 45, borderRadius: 24 }} />
                ) : (
                  <View style={{ width: 45, height: 45, borderRadius: 24, backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="person-outline" size={18} color={colors.mutedForeground} />
                  </View>
                )}
                <View><Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold' }}>{person.name}</Text><Text style={{ color: colors.mutedForeground, fontSize: 11, marginTop: 2 }}>{person.character || 'Creator'}</Text></View>
              </Animated.View>
            ))}
          </View>
        </View>
      ) : null}

      {recommendationItems.length ? (
        <View style={{ marginTop: 25 }}>
          <Rail title="You might also like" items={recommendationItems} onMovie={openRecommendation} />
        </View>
      ) : null}
    </ScrollView>
    <DownloadStartedSheet
      summary={downloadStarted}
      onClose={() => setDownloadStarted(null)}
      onViewDownloads={() => router.push(DOWNLOADING_TAB_ROUTE as never)}
    />
    </>
  );
}
