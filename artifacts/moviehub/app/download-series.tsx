import React, { useMemo } from 'react';
import { Alert, Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { Image } from 'expo-image';
import * as Sharing from 'expo-sharing';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import { DownloadItem, SaveToDevicePermissionError, useDownloads, saveToDevice } from '@/lib/Downloads';
import { userSafeErrorMessage } from '@/lib/userErrors';
import { getEpisodeIdentity } from '@/components/DownloadsScreen';

const bytesLabel = (bytes: number) => bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(1)} GB`
  : bytes >= 1024 ** 2 ? `${(bytes / 1024 ** 2).toFixed(0)} MB`
    : `${Math.max(0, Math.round(bytes / 1024))} KB`;

export default function DownloadSeriesScreen() {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ seriesKey?: string | string[]; seriesTitle?: string | string[]; posterUrl?: string | string[] }>();
  const seriesKey = Array.isArray(params.seriesKey) ? params.seriesKey[0] : params.seriesKey;
  const seriesTitle = Array.isArray(params.seriesTitle) ? params.seriesTitle[0] : params.seriesTitle;
  const posterUrl = Array.isArray(params.posterUrl) ? params.posterUrl[0] : params.posterUrl;
  const { items, pause, resume, retry, remove } = useDownloads();
  const episodes = useMemo(() => items.filter((item) => {
    const identity = getEpisodeIdentity(item);
    return !!identity && (identity.seriesKey === seriesKey || identity.seriesTitle.toLowerCase() === (seriesTitle || '').toLowerCase());
  }).sort((a, b) => {
    const left = getEpisodeIdentity(a);
    const right = getEpisodeIdentity(b);
    return (left?.season || 0) - (right?.season || 0) || (left?.episode || 0) - (right?.episode || 0);
  }), [items, seriesKey, seriesTitle]);
  const seasons = useMemo(() => {
    const map = new Map<number, DownloadItem[]>();
    episodes.forEach((item) => {
      const season = getEpisodeIdentity(item)?.season || 1;
      map.set(season, [...(map.get(season) || []), item]);
    });
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [episodes]);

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
        url: item.localUri || item.uri,
        local: '1',
        partial: partial ? '1' : '0',
        downloadId: item.id,
      },
    });
  };

  const deleteEpisode = (item: DownloadItem) => Alert.alert(
    'Delete download?',
    `Remove “${item.title}” and its local file from this device?`,
    [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void remove(item.id) },
    ],
  );

  const shareEpisode = async (item: DownloadItem) => {
    const uri = item.localUri || item.uri;
    if (Platform.OS !== 'android' || item.state !== 'complete' || !uri) {
      Alert.alert('Sharing unavailable', 'Only completed downloads can be shared from Android.');
      return;
    }
    try {
      if (!(await Sharing.isAvailableAsync())) {
        Alert.alert('Sharing unavailable', 'The Android share sheet is not available on this device.');
        return;
      }
      await Sharing.shareAsync(uri, { dialogTitle: `Share ${item.title}`, mimeType: 'video/mp4' });
    } catch (error) {
      Alert.alert('Could not share video', userSafeErrorMessage(error, 'Try again after checking device storage.'));
    }
  };

  const saveEpisodeToLibrary = async (item: DownloadItem) => {
    try {
      if (await saveToDevice(item.localUri || item.uri)) {
        Alert.alert('Saved to device', 'This video is now in your Android video library.');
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
    }
  };

  const openEpisodeActions = (item: DownloadItem) => {
    const actions: { text: string; style?: 'destructive' | 'cancel'; onPress?: () => void }[] = [];
    if (item.state === 'complete') {
      if (Platform.OS === 'android') actions.push({ text: 'Share local file', onPress: () => void shareEpisode(item) });
      actions.push({ text: 'Save to device library', onPress: () => void saveEpisodeToLibrary(item) });
    }
    actions.push({ text: 'Delete download', style: 'destructive', onPress: () => deleteEpisode(item) });
    actions.push({ text: 'Close', style: 'cancel' });
    Alert.alert(item.title, 'Manage this episode download', actions);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: 18, paddingBottom: 50 }} showsVerticalScrollIndicator={false}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back to downloads" testID="series-back" style={{ width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
          <Ionicons name="arrow-back" size={19} color={colors.foreground} />
        </Pressable>

        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 15, marginTop: 19 }}>
          <View style={{ width: 82, height: 111, borderRadius: 15, overflow: 'hidden', backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center' }}>
            {posterUrl ? <Image source={{ uri: posterUrl }} contentFit="cover" cachePolicy="disk" style={{ width: '100%', height: '100%' }} /> : <Ionicons name="albums-outline" size={29} color={colors.primary} />}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 10, letterSpacing: 1.5 }}>YOUR SERIES DOWNLOADS</Text>
            <Text style={{ color: colors.foreground, fontFamily: 'Outfit_800ExtraBold', fontSize: 24, lineHeight: 29, marginTop: 5 }}>{seriesTitle || 'Series'}</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 12, marginTop: 6 }}>{episodes.filter((item) => item.state === 'complete').length} ready · {episodes.filter((item) => item.state !== 'complete').length} saving</Text>
          </View>
        </View>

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
                    return (
                      <View key={item.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 11, borderRadius: 17, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
                        <Pressable onPress={() => play(item)} accessibilityRole="button" accessibilityLabel={`Play ${identity?.episodeTitle || item.title} offline`} testID={`series-play-${item.id}`} style={{ width: 65, height: 76, borderRadius: 11, overflow: 'hidden', backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center' }}>
                          {item.posterUrl || posterUrl
                            ? <Image source={{ uri: item.posterUrl || posterUrl! }} contentFit="cover" cachePolicy="disk" style={{ width: '100%', height: '100%' }} />
                            : <Ionicons name="film-outline" size={22} color={colors.primary} />}
                          <View style={{ position: 'absolute', right: 5, bottom: 5, width: 22, height: 22, borderRadius: 11, backgroundColor: 'rgba(10,10,12,.84)', alignItems: 'center', justifyContent: 'center' }}>
                            <Ionicons name="play" size={11} color={colors.foreground} />
                          </View>
                        </Pressable>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 10 }}>EPISODE {String(identity?.episode || 1).padStart(2, '0')}</Text>
                          <Text numberOfLines={2} style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 13, marginTop: 4 }}>{identity?.episodeTitle || item.title}</Text>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 }}>
                            <Ionicons name={item.state === 'complete' ? 'checkmark-circle' : 'cloud-download-outline'} size={13} color={item.state === 'complete' ? colors.primary : colors.mutedForeground} />
                            <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>
                              {item.state === 'complete' ? `Offline · ${bytesLabel(item.bytes)}`
                                : item.state === 'error' ? item.error || 'Download failed'
                                  : item.state === 'paused' ? 'Paused'
                                    : item.state === 'queued' ? 'Waiting to start'
                                      : item.total > 0 ? `${Math.min(100, Math.round((item.bytes / item.total) * 100))}% · ${bytesLabel(item.bytes)} of ${bytesLabel(item.total)}`
                                        : `${bytesLabel(item.bytes)} downloaded`}
                            </Text>
                          </View>
                        </View>
                        {item.state === 'downloading' ? (
                          <Pressable onPress={() => void pause(item.id)} accessibilityRole="button" accessibilityLabel={`Pause ${identity?.episodeTitle || item.title}`} testID={`series-pause-${item.id}`} style={{ width: 35, height: 38, alignItems: 'center', justifyContent: 'center' }}>
                            <Ionicons name="pause-circle" size={25} color={colors.foreground} />
                          </Pressable>
                        ) : item.state === 'paused' || item.state === 'queued' ? (
                          <Pressable onPress={() => void resume(item.id)} accessibilityRole="button" accessibilityLabel={`Resume ${identity?.episodeTitle || item.title}`} testID={`series-resume-${item.id}`} style={{ width: 35, height: 38, alignItems: 'center', justifyContent: 'center' }}>
                            <Ionicons name="play-circle" size={25} color={colors.primary} />
                          </Pressable>
                        ) : item.state === 'error' || item.state === 'cancelled' ? (
                          <Pressable onPress={() => void retry(item.id)} accessibilityRole="button" accessibilityLabel={`Retry ${identity?.episodeTitle || item.title}`} testID={`series-retry-${item.id}`} style={{ width: 35, height: 38, alignItems: 'center', justifyContent: 'center' }}>
                            <Ionicons name="refresh-circle" size={25} color={colors.primary} />
                          </Pressable>
                        ) : (
                          <Pressable onPress={() => play(item)} accessibilityRole="button" accessibilityLabel={`Play episode ${identity?.episode || ''}`} testID={`series-play-action-${item.id}`} style={{ width: 35, height: 38, alignItems: 'center', justifyContent: 'center' }}>
                            <Ionicons name="play-circle" size={25} color={colors.primary} />
                          </Pressable>
                        )}
                        <Pressable onPress={() => openEpisodeActions(item)} accessibilityRole="button" accessibilityLabel={`More actions for ${identity?.episodeTitle || item.title}`} testID={`series-actions-${item.id}`} style={{ width: 30, height: 38, alignItems: 'center', justifyContent: 'center' }}>
                          <Ionicons name="ellipsis-vertical" size={17} color={colors.mutedForeground} />
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
