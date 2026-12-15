import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking, NativeModules, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Sharing from 'expo-sharing';
import { useColors } from '@/hooks/useColors';
import { DownloadItem, SaveToDevicePermissionError, useDownloads, saveToDevice } from '@/lib/Downloads';
import DownloadActionSheet from './DownloadActionSheet';
import DownloadSelectionSheet from './DownloadSelectionSheet';
import NabeesTechFooter from './NabeesTechFooter';
import { userSafeErrorMessage } from '@/lib/userErrors';
import { getCompletedLocalFileUri } from '@/lib/downloadSharing';
import { getEpisodeIdentity, groupEpisodesBySeries } from '@/lib/downloadEpisodes';
import { getDownloadVariantLabels } from '@/lib/downloadVariants';
import { getSelectedDownloadItems, selectAllDownloadIds, toggleDownloadSelection } from '@/lib/downloadSelection';
import { createDownloadExportCopy, removeDownloadExportCopy } from '@/lib/downloadExport';
import LocalLibrary from '../app/(tabs)/library';

const PREVIEW_MIN_BYTES = 1024 * 1024;
const mb = (n: number) => n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB`
  : n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(0)} MB`
    : n >= 1024 ? `${(n / 1024).toFixed(0)} KB` : `${Math.max(0, n)} B`;

function formatTransfer(item: DownloadItem) {
  if (item.state === 'error') return item.error || 'Download failed';
  if (item.state === 'cancelled') return 'Canceled · retry available';
  if (item.state === 'paused') return item.error || 'Paused';
  if (item.state === 'queued') return 'Waiting to start';
  const bytes = item.total > 0 ? `${mb(item.bytes)} of ${mb(item.total)}` : `${mb(item.bytes)} downloaded`;
  return `${item.state === 'complete' ? 'Ready offline' : 'Downloading'} · ${bytes}`;
}

export default function DownloadsScreen() {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ tab?: string | string[] }>();
  const { items, pause, resume, retry, cancel, remove, removeMany } = useDownloads();
  const [actionItem, setActionItem] = useState<DownloadItem | null>(null);
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [selectionActionsVisible, setSelectionActionsVisible] = useState(false);
  const longPressHandled = useRef(false);
  const [notificationsAllowed, setNotificationsAllowed] = useState(true);
  const requestedTab = Array.isArray(params.tab) ? params.tab[0] : params.tab;
  const [tab, setTab] = useState<'downloading' | 'downloaded' | 'library'>(requestedTab === 'downloaded' || requestedTab === 'library' ? requestedTab : 'downloading');
  const activeItems = useMemo(() => items.filter((item) => item.state !== 'complete'), [items]);
  const completedItems = useMemo(() => items.filter((item) => item.state === 'complete'), [items]);
  const visibleItems = tab === 'downloading' ? activeItems : tab === 'downloaded' ? completedItems : [];
  const series = useMemo(() => groupEpisodesBySeries(visibleItems), [visibleItems]);
  const selectedItems = useMemo(
    () => getSelectedDownloadItems(items, selectedIds),
    [items, selectedIds],
  );
  const selectedIdsSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  useEffect(() => {
    if (requestedTab === 'downloaded' || requestedTab === 'downloading' || requestedTab === 'library') {
      setTab(requestedTab);
      setSelectionMode(false);
      setSelectedIds([]);
    }
  }, [requestedTab]);

  useEffect(() => {
    let active = true;
    if (Platform.OS !== 'android') return () => { active = false; };
    void import('expo-notifications').then((notifications) => notifications.getPermissionsAsync()).then((permission) => {
      if (active) setNotificationsAllowed(permission.granted);
    }).catch(() => {
      if (active) setNotificationsAllowed(false);
    });
    return () => { active = false; };
  }, []);

  const openPlayer = (item: DownloadItem) => {
    const identity = getEpisodeIdentity(item);
    const partial = item.state !== 'complete';
    if (partial && (Platform.OS === 'web' || item.bytes < PREVIEW_MIN_BYTES)) {
      Alert.alert('Preview is still preparing', 'Wait until at least 1 MB has downloaded before previewing this video.');
      return;
    }
    const episodeNumbers = identity
      ? items.map((candidate) => getEpisodeIdentity(candidate))
          .filter((candidate) => candidate?.seriesKey === identity.seriesKey && candidate.season === identity.season)
          .map((candidate) => candidate?.episode)
          .filter((episode): episode is number => typeof episode === 'number')
          .sort((a, b) => a - b)
          .join(',')
      : '';
    router.push({
      pathname: '/player',
      params: {
        title: identity?.seriesTitle || item.title,
        episodeTitle: identity?.episodeTitle || '',
        episodeNumbers,
        season: identity?.season ? String(identity.season) : '',
        episode: identity?.episode ? String(identity.episode) : '',
        kind: identity ? 'series' : 'movie',
        id: String(item.sourceSubjectId || item.seriesKey || ''),
        detailPath: String(item.sourceDetailPath || item.seriesDetailPath || ''),
        subjectType: identity ? '2' : '1',
        url: item.localUri || item.uri,
        local: '1',
        partial: partial ? '1' : '0',
        downloadId: item.id,
      },
    });
  };

  const saveToLibrary = async (item: DownloadItem) => {
    let exportUri = '';
    try {
      exportUri = await createDownloadExportCopy(item);
      const saved = await saveToDevice(exportUri);
      if (saved) Alert.alert('Export complete', 'This video was added to your Android library with an export-friendly filename.');
    } catch (error) {
      if (error instanceof SaveToDevicePermissionError) {
        Alert.alert('Video library access needed', error.canAskAgain
          ? 'Allow Moviehub to add this video to your device library.'
          : 'Allow video access in Android settings, then try again.',
        [
          { text: 'Not now', style: 'cancel' },
          ...(error.canAskAgain ? [{ text: 'Try again', onPress: () => void saveToLibrary(item) }] : []),
          { text: 'Open Settings', onPress: () => void Linking.openSettings() },
        ]);
      } else Alert.alert('Could not save video', userSafeErrorMessage(error, 'Try again after checking device storage.'));
    } finally {
      if (exportUri) await removeDownloadExportCopy(exportUri).catch(() => undefined);
    }
  };

  const shareLocalFile = async (item: DownloadItem) => {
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
      await Sharing.shareAsync(exportUri, {
        dialogTitle: `Share ${item.title}`,
        mimeType: 'video/mp4',
      });
    } catch (error) {
      Alert.alert('Could not share video', userSafeErrorMessage(error, 'Try again after checking device storage.'));
    } finally {
      if (exportUri) await removeDownloadExportCopy(exportUri).catch(() => undefined);
    }
  };

  const shareSelectedFiles = async () => {
    const shareableItems = selectedItems.filter((item) => !!getCompletedLocalFileUri(item, Platform.OS));
    if (!shareableItems.length) {
      Alert.alert('Nothing ready to share', 'Only completed downloads with a saved video file can be shared.');
      return;
    }
    if (shareableItems.length === 1) {
      await shareLocalFile(shareableItems[0]);
      return;
    }
    const shareModule = NativeModules.MoviehubDownloadShare;
    if (Platform.OS !== 'android' || typeof shareModule?.shareFiles !== 'function') {
      Alert.alert('Update needed', 'Sharing multiple videos together requires the latest installed Android app.');
      return;
    }
    const exportUris: string[] = [];
    let chooserOpened = false;
    try {
      for (const item of shareableItems) exportUris.push(await createDownloadExportCopy(item));
      await shareModule.shareFiles(exportUris, `Share ${exportUris.length} Moviehub videos`);
      chooserOpened = true;
    } catch (error) {
      Alert.alert('Could not share videos', userSafeErrorMessage(error, 'Try again after checking device storage.'));
    } finally {
      if (!chooserOpened) {
        await Promise.all(exportUris.map((uri) => removeDownloadExportCopy(uri).catch(() => undefined)));
      }
    }
  };

  const exportSelectedFiles = async (itemsToExport: DownloadItem[]) => {
    const exportable = itemsToExport.filter((item) => !!getCompletedLocalFileUri(item, Platform.OS));
    if (!exportable.length) {
      Alert.alert('Nothing ready to export', 'Only completed downloads with a saved video file can be exported.');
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
            ...(error.canAskAgain ? [{ text: 'Try again', onPress: () => void exportSelectedFiles(remainingItems) }] : []),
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
        `${saved} of ${exportable.length} completed video${exportable.length === 1 ? '' : 's'} saved to your device library${failed ? ` · ${failed} could not be exported` : ''}.`,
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
      Alert.alert('Could not delete downloads', 'Some selected files could not be removed. Try again.');
    }
  };

  const toggleSelectedItems = (ids: string[]) => {
    setSelectedIds((current) => toggleDownloadSelection(current, ids));
  };

  const handleDownloadPress = (item: DownloadItem) => {
    if (longPressHandled.current) {
      longPressHandled.current = false;
      return;
    }
    if (selectionMode) toggleSelectedItems([item.id]);
    else openPlayer(item);
  };

  const handleDownloadLongPress = (ids: string[]) => {
    if (selectionMode) return;
    longPressHandled.current = true;
    setTimeout(() => { longPressHandled.current = false; }, 1200);
    setSelectionMode(true);
    setSelectedIds([...new Set(ids)]);
  };

  const selectAllVisibleItems = () => {
    setSelectedIds((current) => selectAllDownloadIds(current, visibleItems.map((item) => item.id)));
  };

  const exitSelectionMode = () => {
    setSelectionMode(false);
    setSelectedIds([]);
    setSelectionActionsVisible(false);
  };

  const openOverflow = (item: DownloadItem) => setActionItem(item);

  const bar = (progress: number) => (
    <View style={{ height: 4, borderRadius: 4, overflow: 'hidden', backgroundColor: colors.secondary }}>
      <View style={{ width: `${Math.max(progress > 0 ? 2 : 0, Math.min(100, progress * 100))}%`, height: '100%', backgroundColor: colors.primary }} />
    </View>
  );

  const transferControl = (item: DownloadItem) => {
    if (item.state === 'downloading') return (
      <Pressable onPress={() => void pause(item.id)} accessibilityRole="button" accessibilityLabel={`Pause ${item.title}`} testID={`pause-${item.id}`} style={styles.iconButton}>
        <Ionicons name="pause" size={17} color={colors.foreground} />
      </Pressable>
    );
    if ((item.state === 'paused' && !item.resumeUnsupported) || item.state === 'queued' || (item.state === 'error' && !!item.resumeData && !item.resumeUnsupported)) return (
      <Pressable onPress={() => void resume(item.id)} accessibilityRole="button" accessibilityLabel={`Resume ${item.title}`} testID={`resume-${item.id}`} style={styles.iconButton}>
        <Ionicons name="play" size={17} color={colors.primary} />
      </Pressable>
    );
    if (item.state === 'error' || item.state === 'cancelled' || (item.state === 'paused' && item.resumeUnsupported)) return (
      <Pressable onPress={() => void retry(item.id)} accessibilityRole="button" accessibilityLabel={`${item.resumeUnsupported || item.bytes > 0 ? 'Restart' : 'Retry'} ${item.title}`} testID={`retry-${item.id}`} style={styles.iconButton}>
        <Ionicons name="refresh" size={17} color={colors.primary} />
      </Pressable>
    );
    return null;
  };

  const poster = (item: DownloadItem, dimensions = { width: 64, height: 88 }) => {
    const playable = item.state === 'complete' || (Platform.OS !== 'web' && item.bytes >= PREVIEW_MIN_BYTES);
    return (
      <Pressable
        onPress={() => handleDownloadPress(item)}
        onLongPress={() => handleDownloadLongPress([item.id])}
        delayLongPress={360}
        accessibilityRole={selectionMode ? 'checkbox' : 'button'}
        accessibilityState={selectionMode ? { checked: selectedIdsSet.has(item.id) } : undefined}
        accessibilityLabel={selectionMode
          ? `${selectedIdsSet.has(item.id) ? 'Deselect' : 'Select'} ${item.title}`
          : item.state === 'complete' ? `Play ${item.title} offline` : playable ? `Preview ${item.title}` : `Preview ${item.title}, waiting for more data`}
        accessibilityHint={selectionMode ? undefined : 'Long press to select this download'}
        testID={`play-download-${item.id}`}
        style={{ width: dimensions.width, height: dimensions.height, borderRadius: 12, overflow: 'hidden', backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center' }}
      >
        {item.posterUrl
          ? <Image source={{ uri: item.posterUrl }} contentFit="cover" cachePolicy="disk" transition={180} style={{ width: '100%', height: '100%' }} />
          : <Ionicons name="film-outline" size={24} color={colors.primary} />}
        <View style={{ position: 'absolute', right: 5, bottom: 5, width: 23, height: 23, borderRadius: 12, backgroundColor: 'rgba(10,10,12,.82)', alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name={item.state === 'complete' ? 'play' : playable ? 'play' : 'time-outline'} size={12} color={colors.foreground} />
        </View>
      </Pressable>
    );
  };

  const renderItem = (item: DownloadItem) => {
    const progress = item.total > 0 ? Math.max(0, Math.min(1, item.bytes / item.total)) : 0;
    const identity = getEpisodeIdentity(item);
    const variantLabels = item.state === 'complete' ? getDownloadVariantLabels(item) : [];
    return (
      <View key={item.id} style={{ padding: 13, borderRadius: 19, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          {selectionMode ? (
            <Pressable
              onPress={() => toggleSelectedItems([item.id])}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: selectedIdsSet.has(item.id) }}
              accessibilityLabel={`${selectedIdsSet.has(item.id) ? 'Deselect' : 'Select'} ${item.title}`}
              testID={`select-download-${item.id}`}
              hitSlop={8}
              style={{ width: 31, height: 42, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name={selectedIdsSet.has(item.id) ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={selectedIdsSet.has(item.id) ? colors.primary : colors.mutedForeground} />
            </Pressable>
          ) : null}
          {poster(item, { width: 58, height: 78 })}
          <Pressable
            onPress={() => handleDownloadPress(item)}
            onLongPress={() => handleDownloadLongPress([item.id])}
            delayLongPress={360}
            accessibilityRole={selectionMode ? 'checkbox' : 'button'}
            accessibilityState={selectionMode ? { checked: selectedIdsSet.has(item.id) } : undefined}
            accessibilityLabel={selectionMode ? `${selectedIdsSet.has(item.id) ? 'Deselect' : 'Select'} ${item.title}` : `Open ${item.title}`}
            accessibilityHint={selectionMode ? undefined : 'Long press to select this download'}
            testID={`download-longpress-select-${item.id}`}
            style={{ flex: 1, minWidth: 0 }}
          >
            <Text numberOfLines={1} style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 14 }}>
              {identity ? `S${String(identity.season || 1).padStart(2, '0')} · E${String(identity.episode || 1).padStart(2, '0')}` : item.title}
            </Text>
            {identity ? <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontFamily: 'Outfit_500Medium', fontSize: 11, marginTop: 3 }}>{identity.episodeTitle || identity.seriesTitle}</Text> : null}
            {variantLabels.length ? (
              <View testID={`download-variant-badges-${item.id}`} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 6 }}>
                {variantLabels.map((label) => (
                  <Text key={label} style={{ overflow: 'hidden', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 3, backgroundColor: colors.secondary, color: colors.mutedForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 9 }}>{label}</Text>
                ))}
              </View>
            ) : null}
            <Text numberOfLines={1} style={{ color: item.state === 'error' ? colors.destructive : colors.mutedForeground, fontSize: 10, marginTop: 5 }}>{formatTransfer(item)}</Text>
            {item.state !== 'complete' && item.total > 0 ? (
              <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 10, marginTop: 5 }}>{Math.round(progress * 100)}%</Text>
            ) : null}
          </Pressable>
          {!selectionMode ? transferControl(item) : null}
          {!selectionMode ? (
            <Pressable onPress={() => openOverflow(item)} accessibilityRole="button" accessibilityLabel={`More actions for ${item.title}`} testID={`download-actions-${item.id}`} style={styles.iconButton}>
              <Ionicons name="ellipsis-vertical" size={18} color={colors.mutedForeground} />
            </Pressable>
          ) : null}
        </View>
        {item.state !== 'complete' ? <View style={{ marginTop: 12 }}>{bar(progress)}</View> : (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 11 }}>
            <Ionicons name="checkmark-circle" size={14} color={colors.primary} />
            <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>Available offline</Text>
          </View>
        )}
      </View>
    );
  };

  const renderSeries = (group: { key: string; title: string; posterUrl?: string; items: DownloadItem[] }) => {
    const detailPath = group.items.find((item) => item.seriesDetailPath)?.seriesDetailPath;
    const openSeries = () => router.push({
      pathname: '/download-series',
      params: {
        seriesKey: group.key,
        seriesTitle: group.title,
        ...(group.posterUrl ? { posterUrl: group.posterUrl } : {}),
        ...(detailPath ? { detailPath } : {}),
      },
    } as never);
    const selectedCount = group.items.filter((item) => selectedIdsSet.has(item.id)).length;
    const isFullySelected = selectedCount === group.items.length && group.items.length > 0;
    return (
      <Pressable key={group.key} onPress={() => {
        if (longPressHandled.current) {
          longPressHandled.current = false;
          return;
        }
        if (selectionMode) toggleSelectedItems(group.items.map((item) => item.id));
        else openSeries();
      }} onLongPress={() => handleDownloadLongPress(group.items.map((item) => item.id))} delayLongPress={360} accessibilityRole={selectionMode ? 'checkbox' : 'button'} accessibilityState={selectionMode ? { checked: isFullySelected ? true : selectedCount ? 'mixed' : false } : undefined} accessibilityLabel={selectionMode ? `${isFullySelected ? 'Deselect' : 'Select'} all ${group.items.length} downloads for ${group.title}` : `Open ${group.title}, ${group.items.length} downloads`} accessibilityHint={selectionMode ? undefined : 'Long press to select this series'} testID={`series-${group.key}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 13, padding: 13, borderRadius: 19, backgroundColor: colors.card, borderWidth: 1, borderColor: selectedCount ? colors.primary : colors.border }}>
        {selectionMode ? <Ionicons name={isFullySelected ? 'checkmark-circle' : selectedCount ? 'remove-circle' : 'ellipse-outline'} size={22} color={selectedCount ? colors.primary : colors.mutedForeground} /> : null}
        <View style={{ width: 58, height: 76, borderRadius: 11, overflow: 'hidden', backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center' }}>
          {group.posterUrl ? <Image source={{ uri: group.posterUrl }} contentFit="cover" cachePolicy="disk" style={{ width: '100%', height: '100%' }} /> : <Ionicons name="albums-outline" size={23} color={colors.primary} />}
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={2} style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 15 }}>{group.title}</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 11, marginTop: 6 }}>{group.items.length} {tab === 'downloaded' ? 'episode' : 'transfer'}{group.items.length === 1 ? '' : 's'}</Text>
          {tab === 'downloading' ? <Text style={{ color: colors.primary, fontFamily: 'Outfit_600SemiBold', fontSize: 10, marginTop: 4 }}>Manage series downloads</Text> : null}
        </View>
        {!selectionMode ? <Ionicons name="chevron-forward" size={18} color={colors.mutedForeground} /> : null}
      </Pressable>
    );
  };

  const currentCount = visibleItems.length;
  const downloadsHeader = (
    <>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' }}>
        <View>
          <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 10, letterSpacing: 1.6 }}>MADE FOR OFFLINE</Text>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_800ExtraBold', fontSize: 31, marginTop: 3 }}>Downloads</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 12, marginTop: 3 }}>{completedItems.length} ready offline · {activeItems.length} active</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 4 }}>
          <View style={{ width: 43, height: 43, borderRadius: 15, backgroundColor: `${colors.primary}20`, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="cloud-download-outline" size={20} color={colors.primary} />
          </View>
          {selectionMode ? (
            <Pressable onPress={exitSelectionMode} accessibilityRole="button" accessibilityLabel="Finish selecting downloads" testID="downloads-toggle-selection" style={{ minHeight: 40, paddingHorizontal: 12, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderWidth: 1, borderColor: colors.primary }}>
              <Text style={{ color: colors.primaryForeground, fontFamily: 'Outfit_700Bold', fontSize: 11 }}>Done</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
      <View accessibilityRole="tablist" style={{ flexDirection: 'row', padding: 4, marginTop: 23, borderRadius: 15, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
        {([
          { key: 'downloading' as const, label: 'Active', count: activeItems.length },
          { key: 'downloaded' as const, label: 'Ready', count: completedItems.length },
          { key: 'library' as const, label: 'Device', count: undefined },
        ]).map((entry) => {
          const selected = tab === entry.key;
          return (
            <Pressable key={entry.key} onPress={() => { setTab(entry.key); exitSelectionMode(); }} accessibilityRole="tab" accessibilityState={{ selected }} accessibilityLabel={entry.count === undefined ? 'On this device, local video library' : `${entry.key === 'downloaded' ? 'Completed downloads, ready offline' : 'Active downloads'}, ${entry.count} items`} testID={`downloads-tab-${entry.key}`} style={{ flex: 1, minHeight: 43, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 11, backgroundColor: selected ? colors.primary : 'transparent' }}>
              <Text style={{ color: selected ? colors.primaryForeground : colors.mutedForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>{entry.label}</Text>
              {entry.count === undefined ? <Ionicons name="folder-open-outline" size={14} color={selected ? colors.primaryForeground : colors.mutedForeground} /> : (
                <View style={{ minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: selected ? 'rgba(0,0,0,.2)' : colors.secondary }}>
                  <Text style={{ color: selected ? colors.primaryForeground : colors.mutedForeground, fontFamily: 'Outfit_700Bold', fontSize: 10 }}>{entry.count}</Text>
                </View>
              )}
            </Pressable>
          );
        })}
      </View>
    </>
  );

  if (tab === 'library') {
    return (
      <>
        <View style={{ flex: 1, backgroundColor: colors.background }}>
          <View style={{ paddingTop: insets.top + 14, paddingHorizontal: 18 }}>{downloadsHeader}</View>
          <View style={{ flex: 1, minHeight: 0, marginTop: 13, paddingHorizontal: 18 }}>
            <LocalLibrary embedded />
          </View>
          <NabeesTechFooter />
        </View>
        <DownloadActionSheet
          item={actionItem}
          visible={!!actionItem}
          onClose={() => setActionItem(null)}
          onDelete={(item) => void remove(item.id)}
          onCancel={(item) => void cancel(item.id)}
          onShare={(item) => void shareLocalFile(item)}
          onSave={Platform.OS === 'android' ? (item) => void saveToLibrary(item) : undefined}
        />
      </>
    );
  }

  return (
    <>
    <ScrollView style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ paddingTop: insets.top + 14, paddingHorizontal: 18, paddingBottom: 125 }} showsVerticalScrollIndicator={false}>
      {downloadsHeader}

      {selectionMode ? (
        <View style={{ marginTop: 12, padding: 12, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text accessibilityLiveRegion="polite" style={{ flex: 1, color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 12 }}>
              {selectedItems.length} selected
            </Text>
            <Pressable onPress={selectAllVisibleItems} accessibilityRole="button" accessibilityLabel="Select all visible downloads" testID="downloads-select-all" style={{ minHeight: 34, justifyContent: 'center', paddingHorizontal: 9 }}>
              <Text style={{ color: colors.primary, fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>Select all</Text>
            </Pressable>
            <Pressable onPress={() => setSelectedIds([])} accessibilityRole="button" accessibilityLabel="Clear selected downloads" testID="downloads-clear-selection" style={{ minHeight: 34, justifyContent: 'center', paddingHorizontal: 9 }}>
              <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>Clear</Text>
            </Pressable>
          </View>
          <Pressable
            onPress={() => setSelectionActionsVisible(true)}
            disabled={!selectedItems.length}
            accessibilityRole="button"
            accessibilityState={{ disabled: !selectedItems.length }}
            accessibilityLabel={`Open actions for ${selectedItems.length} selected downloads`}
            testID="downloads-open-selection-actions"
            style={{ minHeight: 43, marginTop: 7, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, opacity: selectedItems.length ? 1 : 0.45 }}
          >
            <Text style={{ color: colors.primaryForeground, fontFamily: 'Outfit_700Bold', fontSize: 12 }}>Actions</Text>
          </Pressable>
        </View>
      ) : null}

      {Platform.OS === 'android' && activeItems.some((item) => item.state === 'downloading') && !notificationsAllowed ? (
        <View style={{ marginTop: 12, padding: 13, borderRadius: 14, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>Android notifications are off</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 16, marginTop: 4 }}>
            Downloads can continue in the background, but Android may hide their progress and notification controls. Turn notifications on to see Pause and Cancel.
          </Text>
          <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="button" accessibilityLabel="Open notification settings" testID="open-download-notification-settings" style={{ alignSelf: 'flex-start', paddingVertical: 8 }}>
            <Text style={{ color: colors.primary, fontFamily: 'Outfit_600SemiBold', fontSize: 11 }}>Open Android settings</Text>
          </Pressable>
        </View>
      ) : null}

      {currentCount === 0 ? (
        <View style={{ marginTop: 19, paddingHorizontal: 22, paddingVertical: 29, borderRadius: 22, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, alignItems: 'center' }}>
          <View style={{ width: 54, height: 54, borderRadius: 18, backgroundColor: `${colors.primary}1A`, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name={tab === 'downloading' ? 'cloud-download-outline' : 'film-outline'} size={25} color={colors.primary} />
          </View>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 16, marginTop: 14 }}>
            {tab === 'downloading' ? 'Nothing is downloading' : 'Your watchlist, offline'}
          </Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 6 }}>
            {tab === 'downloading' ? 'Start a download from any movie or episode and track it here.' : 'Finished movies and episodes will be ready here, even without a connection.'}
          </Text>
        </View>
      ) : (
        <View style={{ gap: 11, marginTop: 16 }}>
          {series.groups.map(renderSeries)}
          {series.movies.map(renderItem)}
        </View>
      )}
      <NabeesTechFooter />
    </ScrollView>
    <DownloadActionSheet
      item={actionItem}
      visible={!!actionItem}
      onClose={() => setActionItem(null)}
      onDelete={(item) => void remove(item.id)}
      onCancel={(item) => void cancel(item.id)}
      onShare={(item) => void shareLocalFile(item)}
      onSave={Platform.OS === 'android' ? (item) => void saveToLibrary(item) : undefined}
    />
    <DownloadSelectionSheet
      items={selectedItems}
      visible={selectionActionsVisible}
      onClose={() => setSelectionActionsVisible(false)}
      onDelete={() => void deleteSelectedFiles()}
      onShare={() => void shareSelectedFiles()}
      onExport={() => void exportSelectedFiles(selectedItems)}
    />
    </>
  );
}

const styles = {
  iconButton: { width: 34, height: 38, alignItems: 'center' as const, justifyContent: 'center' as const },
};
