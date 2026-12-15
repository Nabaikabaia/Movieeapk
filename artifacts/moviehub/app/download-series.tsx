import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, NativeModules, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Image } from 'expo-image';
import * as Sharing from 'expo-sharing';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import { DownloadItem, SaveToDevicePermissionError, useDownloads, saveToDevice } from '@/lib/Downloads';
import DownloadActionSheet from '@/components/DownloadActionSheet';
import DownloadSelectionSheet from '@/components/DownloadSelectionSheet';
import { PlaybackOptionsPanel } from '@/components/PlaybackOptionsPanel';
import type { AudioOption, Movie } from '@/lib/providers';
import { findMovies, getDetails, getStreams, getSubtitles } from '@/lib/providers';
import { buildPlaybackSeasons, loadEpisodeSizes } from '@/lib/playbackSeasons';
import {
  findMatchingDownloadVariant,
  getDownloadAudioLabel,
  getDownloadAudioVariantKey,
  getDownloadVariantLabels,
  normalizeDownloadResolution,
} from '@/lib/downloadVariants';
import { saveProviderSubtitle } from '@/lib/savedSubtitles';
import { findPreferredSubtitle, getSubtitleMediaKey } from '@/lib/subtitles';
import { useUserPreferences } from '@/lib/UserPreferences';
import { userSafeErrorMessage } from '@/lib/userErrors';
import { episodeBelongsToSeries, getEpisodeIdentity, sortEpisodesNumerically } from '@/lib/downloadEpisodes';
import DownloadStartedSheet, { type DownloadStartedSummary } from '@/components/DownloadStartedSheet';
import { DOWNLOADING_TAB_ROUTE } from '@/lib/downloadNavigation';
import { getCompletedLocalFileUri } from '@/lib/downloadSharing';
import { createDownloadExportCopy, removeDownloadExportCopy } from '@/lib/downloadExport';
import { getSelectedDownloadItems, selectAllDownloadIds, toggleDownloadSelection } from '@/lib/downloadSelection';

const bytesLabel = (bytes: number) => bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
  : bytes >= 1024 ** 2 ? `${(bytes / 1024 ** 2).toFixed(0)} MB`
    : `${Math.max(0, Math.round(bytes / 1024))} KB`;

export default function DownloadSeriesScreen() {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { preferences } = useUserPreferences();
  const params = useLocalSearchParams<{ seriesKey?: string | string[]; seriesTitle?: string | string[]; posterUrl?: string | string[]; detailPath?: string | string[] }>();
  const seriesKey = Array.isArray(params.seriesKey) ? params.seriesKey[0] : params.seriesKey;
  const seriesTitle = Array.isArray(params.seriesTitle) ? params.seriesTitle[0] : params.seriesTitle;
  const posterUrl = Array.isArray(params.posterUrl) ? params.posterUrl[0] : params.posterUrl;
  const detailPath = Array.isArray(params.detailPath) ? params.detailPath[0] : params.detailPath;
  const { items, pause, resume, retry, cancel, remove, removeMany, start: startDownload, canStart } = useDownloads();
  const [actionItem, setActionItem] = useState<DownloadItem | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionActionsVisible, setSelectionActionsVisible] = useState(false);
  const longPressHandled = useRef(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [season, setSeason] = useState(1);
  const [episode, setEpisode] = useState(1);
  const [selectedAudio, setSelectedAudio] = useState('auto');
  const [selectedStreamId, setSelectedStreamId] = useState('');
  const [selectedDownloadEpisodes, setSelectedDownloadEpisodes] = useState<number[]>([]);
  const [actionLoading, setActionLoading] = useState<'download' | null>(null);
  const [actionError, setActionError] = useState('');
  const [downloadNotice, setDownloadNotice] = useState('');
  const [downloadProgress, setDownloadProgress] = useState<{ current: number; total: number } | null>(null);
  const [downloadStarted, setDownloadStarted] = useState<DownloadStartedSummary | null>(null);
  const episodes = useMemo(() => sortEpisodesNumerically(items.filter((item) => {
    return episodeBelongsToSeries(item, seriesKey, seriesTitle);
  })), [items, seriesKey, seriesTitle]);
  const selectedItems = useMemo(
    () => getSelectedDownloadItems(episodes, selectedIds),
    [episodes, selectedIds],
  );
  const selectedIdsSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const seasons = useMemo(() => {
    const map = new Map<number, DownloadItem[]>();
    episodes.forEach((item) => {
      const season = getEpisodeIdentity(item)?.season || 1;
      map.set(season, [...(map.get(season) || []), item]);
    });
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [episodes]);
  const detailsQuery = useQuery({
    queryKey: ['download-series-live-details', seriesKey, detailPath, seriesTitle],
    queryFn: async () => {
      const lookup = detailPath || (/^\d+$/.test(String(seriesKey || '')) ? String(seriesKey) : '');
      if (lookup) return getDetails(lookup);
      const matches = await findMovies(String(seriesTitle || ''), 1, 20);
      const normalizedTitle = String(seriesTitle || '').trim().toLocaleLowerCase();
      const match = matches.find((movie) => movie.subjectType === 2
        && String(movie.title || '').trim().toLocaleLowerCase() === normalizedTitle);
      if (!match?.detailPath) throw new Error('The live series details are not available.');
      return getDetails(match.detailPath);
    },
    enabled: pickerOpen && !!(detailPath || seriesKey || seriesTitle),
    staleTime: 0,
    refetchOnReconnect: true,
    refetchOnMount: 'always',
    retry: 1,
  });
  const details = detailsQuery.data;
  const subject = details?.subject as Movie | undefined;
  const rawEpisodes = details?.resource?.episodes || details?.episodes;
  const rawSeasons = details?.resource?.seasons?.length
    ? details.resource.seasons
    : subject?.seasons?.length
      ? subject.seasons
      : Array.isArray(rawEpisodes)
        ? [{ se: details?.resource?.season || details?.season || 1, episodes: rawEpisodes }]
        : [];
  const playbackSeasons = useMemo(() => buildPlaybackSeasons(rawSeasons), [rawSeasons]);
  const title = String(subject?.title || seriesTitle || 'Series');
  const sourceSeriesKey = String(seriesKey || subject?.subjectId || '');
  const sourceDetailPath = String(subject?.detailPath || detailPath || '');
  const sourcePosterUrl = String(subject?.cover?.url || subject?.coverUrl || posterUrl || '');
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
    .filter((dub) => !!dub.sourceSubjectId && !!dub.sourceDetailPath), [rawDubs]);
  const selectedDub = audioDubs.find((track) => track.id === selectedAudio);
  const playbackSubject = subject && selectedDub
    ? { ...subject, subjectId: selectedDub.sourceSubjectId!, detailPath: selectedDub.sourceDetailPath! }
    : subject;
  const selectedSeason = playbackSeasons.find((item) => item.number === season);
  const activeEpisode = selectedSeason?.episodes.find((item) => item.number === episode);
  const sourceQuery = useQuery({
    queryKey: ['download-series-source', playbackSubject?.subjectId, playbackSubject?.detailPath, season, episode],
    queryFn: () => getStreams(playbackSubject!, season, episode),
    enabled: pickerOpen && !!playbackSubject?.subjectId && !!playbackSubject?.detailPath && !!activeEpisode,
    staleTime: 0,
    refetchOnReconnect: true,
    retry: false,
  });
  const streams = sourceQuery.data || [];
  const selectedStream = streams.find((stream) => stream.id === selectedStreamId) || streams[0];
  const embeddedAudioTracks = useMemo(
    () => [...new Map(streams.flatMap((stream) => stream.audioTracks).map((track) => [track.id || track.code || track.label, track])).values()],
    [streams],
  );
  const audioTracks = useMemo(() => [...audioDubs, ...embeddedAudioTracks], [audioDubs, embeddedAudioTracks]);
  const selectedAudioVariantKey = getDownloadAudioVariantKey(selectedAudio, audioTracks);
  const selectedAudioLabel = getDownloadAudioLabel(selectedAudio, audioTracks);
  const episodeResourcesQuery = useQuery({
    queryKey: ['download-series-episode-sizes', playbackSubject?.subjectId, playbackSubject?.detailPath, season],
    queryFn: () => loadEpisodeSizes(playbackSubject!, season, selectedSeason?.episodes || []),
    enabled: pickerOpen && !!playbackSubject?.subjectId && !!selectedSeason?.episodes.length,
    staleTime: 300_000,
    retry: false,
  });
  const existingEpisodeVariants = useMemo(() => {
    if (!subject || !playbackSubject || !selectedStream || !selectedSeason) return {};
    return Object.fromEntries(selectedSeason.episodes.flatMap((item) => {
      const baseTitle = `${title} S${season} E${item.number} · ${item.title}`;
      const match = findMatchingDownloadVariant(items, {
        kind: 'episode',
        sourceSubjectId: String(playbackSubject.subjectId),
        sourceDetailPath: String(playbackSubject.detailPath || sourceDetailPath),
        seriesKey: sourceSeriesKey,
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
    items,
    playbackSubject,
    selectedAudioLabel,
    selectedAudioVariantKey,
    selectedSeason,
    selectedStream,
    season,
    sourceDetailPath,
    sourceSeriesKey,
    subject,
    title,
  ]);

  useEffect(() => {
    if (!playbackSeasons.length) return;
    if (!playbackSeasons.some((item) => item.number === season)) {
      const firstSeason = playbackSeasons[0];
      setSeason(firstSeason.number);
      setEpisode(firstSeason.episodes[0]?.number || 1);
      setSelectedDownloadEpisodes([]);
    }
  }, [playbackSeasons, season]);

  useEffect(() => {
    const available = sourceQuery.data || [];
    if (!available.length) return;
    setSelectedStreamId((current) => available.some((stream) => stream.id === current) ? current : available[0].id);
  }, [sourceQuery.data]);

  const changeSeason = (nextSeason: number) => {
    setSeason(nextSeason);
    setEpisode(playbackSeasons.find((item) => item.number === nextSeason)?.episodes[0]?.number || 1);
    setSelectedDownloadEpisodes([]);
    setActionError('');
  };

  const toggleDownloadEpisode = (episodeNumber: number) => {
    if (existingEpisodeVariants[episodeNumber]) return;
    setSelectedDownloadEpisodes((current) => current.includes(episodeNumber)
      ? current.filter((number) => number !== episodeNumber)
      : [...current, episodeNumber].sort((a, b) => a - b));
    setActionError('');
  };

  const toggleSelectAllEpisodes = () => {
    const selectable = (selectedSeason?.episodes || [])
      .map((item) => item.number)
      .filter((number) => !existingEpisodeVariants[number]);
    const allSelected = selectable.length > 0
      && selectable.every((number) => selectedDownloadEpisodes.includes(number));
    setSelectedDownloadEpisodes((current) => allSelected
      ? current.filter((number) => !selectable.includes(number))
      : [...new Set([...current, ...selectable])].sort((a, b) => a - b));
  };

  const downloadMoreEpisodes = async () => {
    const episodeNumbers = [...new Set(selectedDownloadEpisodes)]
      .filter((number) => !existingEpisodeVariants[number])
      .sort((a, b) => a - b);
    if (!subject || !playbackSubject || !selectedStream || !episodeNumbers.length || actionLoading) return;
    if (Platform.OS === 'web') {
      Alert.alert('Use an Android device', 'Episode downloads are available in the Android app.');
      return;
    }
    if (!(await canStart())) return;

    setActionLoading('download');
    setActionError('');
    setDownloadNotice('');
    setDownloadStarted(null);
    setDownloadProgress({ current: 0, total: episodeNumbers.length });
    const selectedResolution = normalizeDownloadResolution(selectedStream.quality);
    let queued = 0;
    let failed = 0;
    let subtitlesSaved = 0;
    let subtitlesUnavailable = 0;

    try {
      for (let offset = 0; offset < episodeNumbers.length; offset += 3) {
        const batch = episodeNumbers.slice(offset, offset + 3);
        const resolved = await Promise.all(batch.map(async (episodeNumber) => {
          try {
            const sources = await getStreams(playbackSubject, season, episodeNumber);
            return {
              episodeNumber,
              source: sources.find(
                (item) => normalizeDownloadResolution(item.quality) === selectedResolution,
              ),
            };
          } catch {
            return { episodeNumber, source: undefined };
          }
        }));

        for (const { episodeNumber, source } of resolved) {
          if (!source) {
            failed += 1;
            continue;
          }
          const url = source.downloadUrl || source.proxyUrl || source.url;
          if (!url) {
            failed += 1;
            continue;
          }
          const episodeTitle = selectedSeason?.episodes.find((item) => item.number === episodeNumber)?.title
            || `Episode ${String(episodeNumber).padStart(2, '0')}`;
          const baseTitle = `${title} S${season} E${episodeNumber} · ${episodeTitle}`;
          const audioSuffix = selectedAudioVariantKey === 'auto' ? '' : ` · ${selectedAudioLabel}`;
          const started = await startDownload(
            `${baseTitle}${audioSuffix} · ${source.quality}p`,
            url,
            {
              seriesKey: sourceSeriesKey,
              seriesTitle: title,
              seriesDetailPath: sourceDetailPath,
              posterUrl: sourcePosterUrl,
              season,
              episode: episodeNumber,
              episodeTitle,
              sourceSubjectId: String(playbackSubject.subjectId),
              sourceDetailPath: String(playbackSubject.detailPath || sourceDetailPath),
              baseTitle,
              audioVariantKey: selectedAudioVariantKey,
              audioLabel: selectedAudioLabel,
              resolution: normalizeDownloadResolution(source.quality),
              sourceKind: source.sourceKind,
              sourceLabel: source.sourceKind === 'fallback' ? 'Backup' : 'MovieBox',
            },
            source.headers,
          );
          if (started) {
            queued += 1;
            if (preferences.preferredSubtitleLanguage) {
              try {
                const subtitleTracks = source.subtitles?.length
                  ? source.subtitles
                  : await getSubtitles(playbackSubject, source, season, episodeNumber);
                const preferred = findPreferredSubtitle(subtitleTracks, preferences.preferredSubtitleLanguage);
                if (preferred) {
                  await saveProviderSubtitle({
                    mediaKey: getSubtitleMediaKey(String(playbackSubject.subjectId), 'series', season, episodeNumber),
                    mediaTitle: baseTitle,
                    language: preferred.language,
                    code: preferred.code,
                    sourceUrl: preferred.url,
                  });
                  subtitlesSaved += 1;
                } else {
                  subtitlesUnavailable += 1;
                }
              } catch {
                subtitlesUnavailable += 1;
              }
            }
          } else failed += 1;
        }
        setDownloadProgress({ current: Math.min(offset + batch.length, episodeNumbers.length), total: episodeNumbers.length });
      }

      if (queued) {
        const subtitleNotice = subtitlesSaved
          ? ` ${subtitlesSaved} preferred subtitle file${subtitlesSaved === 1 ? '' : 's'} saved.`
          : '';
        const unavailableNotice = subtitlesUnavailable
          ? ` ${subtitlesUnavailable} preferred subtitle track${subtitlesUnavailable === 1 ? ' was' : 's were'} unavailable or could not be saved.`
          : '';
        setDownloadNotice(`${queued} episode download${queued === 1 ? '' : 's'} started. Track progress in Downloads.${subtitleNotice}${unavailableNotice}`);
        const failedNotice = failed
          ? `${failed} episode${failed === 1 ? ' was' : 's were'} not started for the selected audio and resolution.`
          : '';
        setDownloadStarted({
          itemCount: queued,
          itemKind: 'episode',
          details: [failedNotice, subtitleNotice.trim(), unavailableNotice.trim()].filter(Boolean).join(' ') || undefined,
        });
        setSelectedDownloadEpisodes([]);
      }
      if (failed) {
        setActionError(`${failed} selected episode${failed === 1 ? '' : 's'} had no source for the selected audio and resolution.`);
      }
      if (!queued && !failed) setActionError('No episodes were added to Downloads.');
    } catch (error) {
      setActionError(userSafeErrorMessage(error, 'Episode downloads could not be started. Check your connection and try again.'));
    } finally {
      setActionLoading(null);
      setDownloadProgress(null);
    }
  };

  const play = (item: DownloadItem) => {
    const identity = getEpisodeIdentity(item);
    const partial = item.state !== 'complete';
    if (partial && (Platform.OS === 'web' || item.bytes < 1024 * 1024)) {
      Alert.alert('Preview is still preparing', 'Wait until at least 1 MB has downloaded before previewing this episode.');
      return;
    }
    const episodeNumbers = episodes.map((candidate) => getEpisodeIdentity(candidate))
      .filter((candidate) => candidate?.season === identity?.season)
      .map((candidate) => candidate?.episode)
      .filter((value): value is number => typeof value === 'number')
      .sort((a, b) => a - b)
      .join(',');
    router.push({
      pathname: '/player',
      params: {
        title: seriesTitle || identity?.seriesTitle || item.title,
        episodeTitle: identity?.episodeTitle || '',
        episodeNumbers,
        season: identity?.season ? String(identity.season) : '',
        episode: identity?.episode ? String(identity.episode) : '',
        kind: 'series',
        id: String(item.sourceSubjectId || item.seriesKey || ''),
        detailPath: String(item.sourceDetailPath || item.seriesDetailPath || ''),
        subjectType: '2',
        url: item.localUri || item.uri,
        local: '1',
        partial: partial ? '1' : '0',
        downloadId: item.id,
      },
    });
  };

  const shareEpisode = async (item: DownloadItem) => {
    if (!getCompletedLocalFileUri(item, Platform.OS)) {
      Alert.alert('Sharing unavailable', 'Only completed downloads can be shared from Android.');
      return;
    }
    let exportUri = '';
    try {
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Sharing unavailable', 'The Android share sheet is not available on this device.');
        return;
      }
      exportUri = await createDownloadExportCopy(item);
      await Sharing.shareAsync(exportUri, { dialogTitle: `Share ${item.title}`, mimeType: 'video/mp4' });
    } catch (error) {
      Alert.alert('Could not share video', userSafeErrorMessage(error, 'Try again after checking device storage.'));
    } finally {
      if (exportUri) await removeDownloadExportCopy(exportUri).catch(() => undefined);
    }
  };

  const shareSelectedFiles = async () => {
    const shareableItems = selectedItems.filter((item) => !!getCompletedLocalFileUri(item, Platform.OS));
    if (!shareableItems.length) {
      Alert.alert('Nothing ready to share', 'Only completed episodes with a saved video file can be shared.');
      return;
    }
    if (shareableItems.length === 1) {
      await shareEpisode(shareableItems[0]);
      return;
    }
    const shareModule = NativeModules.MoviehubDownloadShare;
    if (Platform.OS !== 'android' || typeof shareModule?.shareFiles !== 'function') {
      Alert.alert('Update needed', 'Sharing multiple episodes together requires the latest installed Android app.');
      return;
    }
    const exportUris: string[] = [];
    let chooserOpened = false;
    try {
      for (const item of shareableItems) exportUris.push(await createDownloadExportCopy(item));
      await shareModule.shareFiles(exportUris, `Share ${exportUris.length} ${title} episodes`);
      chooserOpened = true;
    } catch (error) {
      Alert.alert('Could not share episodes', userSafeErrorMessage(error, 'Try again after checking device storage.'));
    } finally {
      if (!chooserOpened) {
        await Promise.all(exportUris.map((uri) => removeDownloadExportCopy(uri).catch(() => undefined)));
      }
    }
  };

  const exportEpisodesToDevice = async (itemsToExport: DownloadItem[]) => {
    const exportable = itemsToExport.filter((item) => !!getCompletedLocalFileUri(item, Platform.OS));
    if (!exportable.length) {
      Alert.alert('Nothing ready to export', 'Only completed episodes with a saved video file can be exported.');
      return;
    }
    let saved = 0;
    let failed = 0;
    for (const [index, item] of exportable.entries()) {
      let exportUri = '';
      try {
        exportUri = await createDownloadExportCopy(item);
        if (await saveToDevice(exportUri)) saved += 1;
      } catch (error) {
        if (error instanceof SaveToDevicePermissionError) {
          const remainingItems = exportable.slice(index);
          Alert.alert('Video library access needed', error.canAskAgain
            ? 'Allow Moviehub to add videos to your Android library.'
            : 'Allow video access in Android settings, then try again.',
          [
            { text: 'Not now', style: 'cancel' },
            ...(error.canAskAgain ? [{ text: 'Try again', onPress: () => void exportEpisodesToDevice(remainingItems) }] : []),
            { text: 'Open Settings', onPress: () => void Linking.openSettings() },
          ]);
          break;
        }
        failed += 1;
      } finally {
        if (exportUri) await removeDownloadExportCopy(exportUri).catch(() => undefined);
      }
    }
    if (saved || failed) {
      Alert.alert(
        saved ? 'Export complete' : 'Export unavailable',
        `${saved} of ${exportable.length} completed episode${exportable.length === 1 ? '' : 's'} saved to your device library${failed ? ` · ${failed} could not be exported` : ''}.`,
      );
    }
  };

  const deleteSelectedFiles = async () => {
    try {
      await removeMany(selectedItems.map((item) => item.id));
      setSelectedIds([]);
      setSelectionMode(false);
      setSelectionActionsVisible(false);
    } catch {
      Alert.alert('Could not delete episodes', 'Some selected episodes could not be removed. Try again.');
    }
  };

  const toggleSelectedItems = (ids: string[]) => {
    setSelectedIds((current) => toggleDownloadSelection(current, ids));
  };

  const selectByLongPress = (ids: string[]) => {
    setSelectionMode(true);
    setSelectedIds((current) => current.length ? toggleDownloadSelection(current, ids) : [...new Set(ids)]);
  };

  const handleEpisodePress = (item: DownloadItem) => {
    if (longPressHandled.current) {
      longPressHandled.current = false;
      return;
    }
    if (selectionMode) toggleSelectedItems([item.id]);
    else play(item);
  };

  const handleEpisodeLongPress = (item: DownloadItem) => {
    longPressHandled.current = true;
    setTimeout(() => { longPressHandled.current = false; }, 1200);
    selectByLongPress([item.id]);
  };

  const selectAllEpisodes = () => {
    setSelectedIds((current) => selectAllDownloadIds(current, episodes.map((item) => item.id)));
  };

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedIds([]);
    setSelectionActionsVisible(false);
  };

  const saveEpisodeToLibrary = async (item: DownloadItem) => {
    let exportUri = '';
    try {
      exportUri = await createDownloadExportCopy(item);
      if (await saveToDevice(exportUri)) {
        Alert.alert('Export complete', 'This video was added to your Android library with an export-friendly filename.');
      }
    } catch (error) {
      if (error instanceof SaveToDevicePermissionError) {
        Alert.alert('Video library access needed', error.canAskAgain
          ? 'Allow Moviehub to add this video to your device library.'
          : 'Allow video access in Android settings, then try again.',
        [
          { text: 'Not now', style: 'cancel' },
          ...(error.canAskAgain ? [{ text: 'Try again', onPress: () => void saveEpisodeToLibrary(item) }] : []),
          { text: 'Open Settings', onPress: () => void Linking.openSettings() },
        ]);
      } else Alert.alert('Could not save video', userSafeErrorMessage(error, 'Try again after checking device storage.'));
    } finally {
      if (exportUri) await removeDownloadExportCopy(exportUri).catch(() => undefined);
    }
  };

  const openEpisodeActions = (item: DownloadItem) => setActionItem(item);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: 18, paddingBottom: 50 }} showsVerticalScrollIndicator={false}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back to downloads" testID="series-back" style={{ width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
            <Ionicons name="arrow-back" size={19} color={colors.foreground} />
          </Pressable>
          <View style={{ width: 42 }} />
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 15, marginTop: 19 }}>
          <View style={{ width: 82, height: 111, borderRadius: 15, overflow: 'hidden', backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center' }}>
            {sourcePosterUrl ? <Image source={{ uri: sourcePosterUrl }} contentFit="cover" cachePolicy="disk" style={{ width: '100%', height: '100%' }} /> : <Ionicons name="albums-outline" size={29} color={colors.primary} />}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 10, letterSpacing: 1.5 }}>YOUR SERIES DOWNLOADS</Text>
            <Text style={{ color: colors.foreground, fontFamily: 'Outfit_800ExtraBold', fontSize: 24, lineHeight: 29, marginTop: 5 }}>{title}</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 12, marginTop: 6 }}>{episodes.filter((item) => item.state === 'complete').length} ready · {episodes.filter((item) => item.state !== 'complete').length} saving</Text>
          </View>
        </View>

        <Pressable
          onPress={() => {
            setPickerOpen((open) => !open);
            setActionError('');
          }}
          accessibilityRole="button"
          accessibilityLabel={pickerOpen ? 'Close download more episodes' : 'Download more episodes'}
          testID="series-download-more"
          style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, marginTop: 18, borderRadius: 15, backgroundColor: colors.primary, paddingHorizontal: 14 }}
        >
          <Ionicons name={pickerOpen ? 'chevron-up' : 'add-circle-outline'} size={18} color={colors.primaryForeground} />
          <Text style={{ color: colors.primaryForeground, fontFamily: 'Outfit_700Bold', fontSize: 13 }}>{pickerOpen ? 'Close episode picker' : 'Download more episodes'}</Text>
        </Pressable>

        {selectionMode ? (
          <View style={{ marginTop: 12, padding: 12, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text accessibilityLiveRegion="polite" style={{ flex: 1, color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 12 }}>
                {selectedItems.length} selected
              </Text>
              <Pressable onPress={selectAllEpisodes} accessibilityRole="button" accessibilityLabel={`Select all ${episodes.length} episodes`} testID="series-select-all" style={{ minHeight: 34, justifyContent: 'center', paddingHorizontal: 9 }}>
                <Text style={{ color: colors.primary, fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>Select all</Text>
              </Pressable>
              <Pressable onPress={() => setSelectedIds([])} accessibilityRole="button" accessibilityLabel="Clear selected episodes" testID="series-clear-selection" style={{ minHeight: 34, justifyContent: 'center', paddingHorizontal: 9 }}>
                <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>Clear</Text>
              </Pressable>
              <Pressable onPress={exitSelectionMode} accessibilityRole="button" accessibilityLabel="Finish selecting episodes" testID="series-toggle-selection" style={{ minHeight: 34, justifyContent: 'center', paddingHorizontal: 9 }}>
                <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>Done</Text>
              </Pressable>
            </View>
            <Pressable
              onPress={() => setSelectionActionsVisible(true)}
              disabled={!selectedItems.length}
              accessibilityRole="button"
              accessibilityState={{ disabled: !selectedItems.length }}
              accessibilityLabel={`Open actions for ${selectedItems.length} selected episodes`}
              testID="series-open-selection-actions"
              style={{ minHeight: 43, marginTop: 7, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, opacity: selectedItems.length ? 1 : 0.45 }}
            >
              <Text style={{ color: colors.primaryForeground, fontFamily: 'Outfit_700Bold', fontSize: 12 }}>Actions</Text>
            </Pressable>
          </View>
        ) : null}

        {pickerOpen ? (
          <View style={{ marginTop: 15 }}>
            {detailsQuery.isLoading ? (
              <View style={{ paddingVertical: 27, alignItems: 'center', gap: 10, borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
                <ActivityIndicator color={colors.primary} />
                <Text style={{ color: colors.mutedForeground, fontSize: 12 }}>Loading live episode options…</Text>
              </View>
            ) : detailsQuery.isError ? (
              <View style={{ padding: 16, borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
                <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 14 }}>Episode options are unavailable</Text>
                <Text style={{ color: colors.mutedForeground, fontSize: 12, lineHeight: 18, marginTop: 6 }}>Check your connection and retry. No sample episode list is shown.</Text>
                <Pressable onPress={() => void detailsQuery.refetch()} accessibilityRole="button" accessibilityLabel="Retry loading live series options" testID="series-options-retry" style={{ alignSelf: 'flex-start', marginTop: 12, paddingVertical: 9, paddingHorizontal: 13, borderRadius: 10, backgroundColor: colors.secondary }}>
                  <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 12 }}>Try again</Text>
                </Pressable>
              </View>
            ) : subject && playbackSeasons.length ? (
              <PlaybackOptionsPanel
                title={title}
                isSeries
                seasons={playbackSeasons}
                selectedSeason={season}
                selectedEpisode={episode}
                onSeasonChange={changeSeason}
                onEpisodeChange={(number) => {
                  setEpisode(number);
                  setActionError('');
                }}
                streams={streams}
                episodeResources={episodeResourcesQuery.data || {}}
                episodeResourcesLoading={episodeResourcesQuery.isFetching}
                loading={sourceQuery.isLoading}
                error={sourceQuery.isError ? 'Episode sources could not be loaded. Check your connection and retry.' : undefined}
                onRetry={() => void sourceQuery.refetch()}
                selectedStreamId={selectedStream?.id || selectedStreamId}
                onStreamChange={setSelectedStreamId}
                selectedAudio={selectedAudio}
                audioTracks={audioTracks}
                onAudioChange={(value) => {
                  setSelectedAudio(value);
                  setSelectedStreamId('');
                  setActionError('');
                }}
                selectedSubtitle=""
                subtitles={selectedStream?.subtitles || []}
                showSubtitleSelector={false}
                onSubtitleChange={() => undefined}
                selectedDownloadEpisodes={selectedDownloadEpisodes}
                alreadyDownloadedEpisodes={existingEpisodeVariants}
                onToggleDownloadEpisode={toggleDownloadEpisode}
                onSelectAllEpisodes={toggleSelectAllEpisodes}
                onDownloadEpisodes={() => void downloadMoreEpisodes()}
                downloadProgress={downloadProgress || undefined}
                downloadNotice={downloadNotice}
                actionError={actionError}
                onDownload={() => undefined}
                actionLoading={actionLoading || undefined}
              />
            ) : (
              <View style={{ padding: 16, borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
                <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 14 }}>No live episode list is available</Text>
                <Text style={{ color: colors.mutedForeground, fontSize: 12, lineHeight: 18, marginTop: 6 }}>The provider did not return seasons for this series. Existing downloads are still available below.</Text>
              </View>
            )}
          </View>
        ) : null}

        {episodes.length === 0 ? (
          <View style={{ alignItems: 'center', paddingHorizontal: 20, paddingVertical: 31, marginTop: 21, borderRadius: 22, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
            <Ionicons name="cloud-download-outline" size={28} color={colors.primary} />
            <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 15, marginTop: 12 }}>No episodes ready yet</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 5 }}>Completed episodes from this series will appear here for offline viewing.</Text>
          </View>
        ) : (
          <View style={{ marginTop: 24 }}>
            {seasons.map(([seasonNumber, seasonEpisodes]) => (
              <View key={seasonNumber} style={{ marginBottom: 23 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                  <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 17 }}>Season {seasonNumber}</Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>{seasonEpisodes.length} episode{seasonEpisodes.length === 1 ? '' : 's'}</Text>
                </View>
                <View style={{ gap: 9 }}>
                  {seasonEpisodes.map((item) => {
                    const identity = getEpisodeIdentity(item);
                    const variantLabels = item.state === 'complete' ? getDownloadVariantLabels(item) : [];
                    const isSelected = selectedIdsSet.has(item.id);
                    return (
                      <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 11, borderRadius: 17, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
                        {selectionMode ? (
                          <Pressable
                            onPress={() => toggleSelectedItems([item.id])}
                            accessibilityRole="checkbox"
                            accessibilityState={{ checked: isSelected }}
                            accessibilityLabel={`${isSelected ? 'Deselect' : 'Select'} ${identity?.episodeTitle || item.title}`}
                            testID={`series-select-${item.id}`}
                            hitSlop={8}
                            style={{ width: 28, height: 42, alignItems: 'center', justifyContent: 'center' }}
                          >
                            <Ionicons name={isSelected ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={isSelected ? colors.primary : colors.mutedForeground} />
                          </Pressable>
                        ) : null}
                        <Pressable
                          onPress={() => handleEpisodePress(item)}
                          onLongPress={() => handleEpisodeLongPress(item)}
                          delayLongPress={350}
                          accessibilityRole={selectionMode ? 'checkbox' : 'button'}
                          accessibilityState={selectionMode ? { checked: isSelected } : undefined}
                          accessibilityLabel={selectionMode ? `${isSelected ? 'Deselect' : 'Select'} ${identity?.episodeTitle || item.title}` : `Play ${identity?.episodeTitle || item.title} offline`}
                          accessibilityHint="Press and hold to select this episode"
                          testID={`series-play-${item.id}`}
                          style={{ width: 65, height: 76, borderRadius: 11, overflow: 'hidden', backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center' }}
                        >
                          {item.posterUrl || posterUrl
                            ? <Image source={{ uri: item.posterUrl || posterUrl! }} contentFit="cover" cachePolicy="disk" style={{ width: '100%', height: '100%' }} />
                            : <Ionicons name="film-outline" size={22} color={colors.primary} />}
                          <View style={{ position: 'absolute', right: 5, bottom: 5, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(10,10,12,.84)', alignItems: 'center', justifyContent: 'center' }}>
                            <Ionicons name="play" size={11} color={colors.foreground} />
                          </View>
                        </Pressable>
                        <Pressable
                          onPress={() => handleEpisodePress(item)}
                          onLongPress={() => handleEpisodeLongPress(item)}
                          delayLongPress={350}
                          accessibilityRole={selectionMode ? 'checkbox' : 'button'}
                          accessibilityState={selectionMode ? { checked: isSelected } : undefined}
                          accessibilityLabel={selectionMode ? `${isSelected ? 'Deselect' : 'Select'} ${identity?.episodeTitle || item.title}` : `Play ${identity?.episodeTitle || item.title} offline`}
                          accessibilityHint="Press and hold to select this episode"
                          testID={`series-longpress-select-episode-${item.id}`}
                          style={{ flex: 1, minWidth: 0 }}
                        >
                          <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 10 }}>EPISODE {String(identity?.episode || 1).padStart(2, '0')}</Text>
                          <Text numberOfLines={2} style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 13, marginTop: 4 }}>{identity?.episodeTitle || item.title}</Text>
                          {variantLabels.length ? (
                            <View testID={`series-variant-badges-${item.id}`} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                              {variantLabels.map((label) => (
                                <Text key={label} style={{ overflow: 'hidden', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 3, backgroundColor: colors.secondary, color: colors.mutedForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 9 }}>{label}</Text>
                              ))}
                            </View>
                          ) : null}
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 }}>
                            <Ionicons name={item.state === 'complete' ? 'checkmark-circle' : 'cloud-download-outline'} size={13} color={item.state === 'complete' ? colors.primary : colors.mutedForeground} />
                            <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                              {item.state === 'complete' ? `Offline · ${bytesLabel(item.bytes)}`
                                : item.state === 'error' ? item.error || 'Download failed'
                                  : item.state === 'paused' ? item.error || 'Paused'
                                    : item.state === 'queued' ? 'Waiting to start'
                                      : item.total > 0 ? `${Math.min(100, Math.round((item.bytes / item.total) * 100))}% · ${bytesLabel(item.bytes)} of ${bytesLabel(item.total)}`
                                        : `${bytesLabel(item.bytes)} downloaded`}
                            </Text>
                          </View>
                        </Pressable>
                        {!selectionMode && item.state === 'downloading' ? (
                          <Pressable onPress={() => void pause(item.id)} accessibilityRole="button" accessibilityLabel={`Pause ${identity?.episodeTitle || item.title}`} testID={`series-pause-${item.id}`} style={{ width: 35, height: 38, alignItems: 'center', justifyContent: 'center' }}>
                            <Ionicons name="pause-circle" size={25} color={colors.foreground} />
                          </Pressable>
                        ) : !selectionMode && ((item.state === 'paused' && !item.resumeUnsupported) || item.state === 'queued' || (item.state === 'error' && !!item.resumeData && !item.resumeUnsupported)) ? (
                          <Pressable onPress={() => void resume(item.id)} accessibilityRole="button" accessibilityLabel={`Resume ${identity?.episodeTitle || item.title}`} testID={`series-resume-${item.id}`} style={{ width: 35, height: 38, alignItems: 'center', justifyContent: 'center' }}>
                            <Ionicons name="play-circle" size={25} color={colors.primary} />
                          </Pressable>
                        ) : !selectionMode && (item.state === 'error' || item.state === 'cancelled' || (item.state === 'paused' && item.resumeUnsupported)) ? (
                          <Pressable onPress={() => void retry(item.id)} accessibilityRole="button" accessibilityLabel={`${item.resumeUnsupported || item.bytes > 0 ? 'Restart' : 'Retry'} ${identity?.episodeTitle || item.title}`} testID={`series-retry-${item.id}`} style={{ width: 35, height: 38, alignItems: 'center', justifyContent: 'center' }}>
                            <Ionicons name="refresh-circle" size={25} color={colors.primary} />
                          </Pressable>
                        ) : !selectionMode ? (
                          <Pressable onPress={() => play(item)} accessibilityRole="button" accessibilityLabel={`Play episode ${identity?.episode || ''}`} testID={`series-play-action-${item.id}`} style={{ width: 35, height: 38, alignItems: 'center', justifyContent: 'center' }}>
                            <Ionicons name="play-circle" size={25} color={colors.primary} />
                          </Pressable>
                        ) : null}
                        {!selectionMode ? (
                          <Pressable onPress={() => openEpisodeActions(item)} accessibilityRole="button" accessibilityLabel={`More actions for ${identity?.episodeTitle || item.title}`} testID={`series-actions-${item.id}`} style={{ width: 30, height: 38, alignItems: 'center', justifyContent: 'center' }}>
                            <Ionicons name="ellipsis-vertical" size={17} color={colors.mutedForeground} />
                          </Pressable>
                        ) : null}
                      </View>
                    );
                  })}
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
      <DownloadActionSheet
        item={actionItem}
        visible={!!actionItem}
        onClose={() => setActionItem(null)}
        onDelete={(item) => void remove(item.id)}
        onCancel={(item) => void cancel(item.id)}
        onShare={(item) => void shareEpisode(item)}
        onSave={Platform.OS === 'android' ? (item) => void saveEpisodeToLibrary(item) : undefined}
      />
      <DownloadSelectionSheet
        items={selectedItems}
        visible={selectionActionsVisible}
        onClose={() => setSelectionActionsVisible(false)}
        onDelete={() => void deleteSelectedFiles()}
        onShare={() => void shareSelectedFiles()}
        onExport={() => void exportEpisodesToDevice(selectedItems)}
      />
      <DownloadStartedSheet
        summary={downloadStarted}
        onClose={() => setDownloadStarted(null)}
        onViewDownloads={() => router.push(DOWNLOADING_TAB_ROUTE as never)}
      />
    </View>
  );
}
