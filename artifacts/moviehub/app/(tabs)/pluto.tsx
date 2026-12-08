import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Platform, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import {
  getPluto,
  getPlutoCategories,
  getPlutoCategory,
  getPlutoGuide,
  type PlutoCategory,
  type PlutoChannelGuide,
} from '@/lib/providers';
import {
  getPlutoChannelKey,
  getPlutoPlaybackTarget,
  loadPlutoFavoriteIds,
  savePlutoFavoriteIds,
  togglePlutoFavoriteIds,
} from '@/lib/plutoChannelFavorites';
import { Empty, Loading, Problem } from '@/lib/ui';

const CHANNELS_PER_BATCH = 10;

export default function PlutoTV() {
  const colors = useColors();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState('');
  const [favoriteIds, setFavoriteIds] = useState<string[]>([]);
  const [favoritesReady, setFavoritesReady] = useState(false);
  const [showFavorites, setShowFavorites] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [visibleCount, setVisibleCount] = useState(CHANNELS_PER_BATCH);
  const [favoriteError, setFavoriteError] = useState('');
  const favoriteIdsRef = useRef<string[]>([]);
  const savedFavoriteIdsRef = useRef<string[]>([]);
  const favoriteWriteRef = useRef(0);
  const favoriteStorageQueueRef = useRef<Promise<void>>(Promise.resolve());
  const query = useQuery({
    queryKey: ['pluto', 'channels'],
    queryFn: getPluto,
    staleTime: 300_000,
    retry: false,
    refetchOnMount: 'always',
  });
  const channels: any[] = query.data || [];
  const categoriesQuery = useQuery({
    queryKey: ['pluto', 'categories'],
    queryFn: getPlutoCategories,
    enabled: channels.length > 0,
    staleTime: 300_000,
    retry: false,
  });
  const categoryQuery = useQuery({
    queryKey: ['pluto', 'category', selectedCategory],
    queryFn: () => getPlutoCategory(selectedCategory),
    enabled: selectedCategory !== 'all' && channels.length > 0,
    staleTime: 300_000,
    retry: false,
  });
  const guideQuery = useQuery({
    queryKey: ['pluto', 'guide'],
    queryFn: getPlutoGuide,
    enabled: channels.length > 0,
    staleTime: 60_000,
    retry: false,
  });
  const guideByChannel = guideQuery.data || {};

  useEffect(() => {
    let active = true;
    void loadPlutoFavoriteIds(AsyncStorage)
      .then((saved) => {
        if (!active) return;
        favoriteIdsRef.current = saved;
        savedFavoriteIdsRef.current = saved;
        setFavoriteIds(saved);
      })
      .catch(() => {
        if (active) setFavoriteError('Saved channels could not be loaded from this device.');
      })
      .finally(() => {
        if (active) setFavoritesReady(true);
      });
    return () => { active = false; };
  }, []);

  const toggleFavorite = (channel: any) => {
    if (!favoritesReady) return;
    const id = getPlutoChannelKey(channel);
    if (!id) return;
    const next = togglePlutoFavoriteIds(favoriteIdsRef.current, id);
    const write = ++favoriteWriteRef.current;
    favoriteIdsRef.current = next;
    setFavoriteIds(next);
    setFavoriteError('');
    favoriteStorageQueueRef.current = favoriteStorageQueueRef.current
      .catch(() => undefined)
      .then(() => savePlutoFavoriteIds(AsyncStorage, next))
      .then(() => {
        savedFavoriteIdsRef.current = next;
        if (write === favoriteWriteRef.current) setFavoriteError('');
      })
      .catch(() => {
        if (write !== favoriteWriteRef.current) return;
        favoriteIdsRef.current = savedFavoriteIdsRef.current;
        setFavoriteIds(savedFavoriteIdsRef.current);
        setFavoriteError('Could not save channel changes. Try again.');
      });
  };

  const categories: PlutoCategory[] = useMemo(() => {
    const providerCategories = categoriesQuery.data || [];
    if (providerCategories.length) return providerCategories;
    const feedCategories = [...new Set(channels.flatMap((channel) => {
      const values = [channel.category, channel.genre, channel.genres, channel.categories]
        .flatMap((value) => Array.isArray(value) ? value : [value])
        .map((value) => String(value || '').trim())
        .filter(Boolean);
      return values;
    }))].sort((left, right) => left.localeCompare(right));
    return feedCategories.map((name) => ({ id: name, name, channelCount: 0 }));
  }, [categoriesQuery.data, channels]);

  const visible = useMemo(() => {
    const categoryChannels = selectedCategory === 'all'
      ? channels
      : categoryQuery.data?.length
        ? categoryQuery.data
        : channels.filter((channel) => {
          const values = [channel.category, channel.genre, channel.genres, channel.categories]
            .flatMap((value) => Array.isArray(value) ? value : [value])
            .map((value) => String(value || '').trim().toLowerCase());
          return values.includes(selectedCategory.toLowerCase());
        });
    const term = filter.trim().toLowerCase();
    return categoryChannels
      .filter((channel) => {
        const matchesSearch = `${channel.name || ''} ${channel.category || ''} ${channel.slug || ''}`.toLowerCase().includes(term);
        return matchesSearch && (!showFavorites || favoriteIds.includes(getPlutoChannelKey(channel)));
      })
      .sort((left, right) =>
        String(left.category || left.genre || '').localeCompare(String(right.category || right.genre || ''))
        || String(left.name || left.title || '').localeCompare(String(right.name || right.title || '')),
      );
  }, [channels, categoryQuery.data, selectedCategory, filter, favoriteIds, showFavorites]);
  const visibleBatch = useMemo(() => visible.slice(0, visibleCount), [visible, visibleCount]);

  useEffect(() => {
    setVisibleCount(CHANNELS_PER_BATCH);
  }, [filter, selectedCategory, showFavorites]);

  const openChannel = (channel: any) => {
    const playback = getPlutoPlaybackTarget(channel);
    if (!playback) return;
    router.push({
      pathname: '/player',
      params: {
        title: channel.name || channel.title || 'Pluto TV',
        ...playback,
        channelKey: getPlutoChannelKey(channel),
        channelName: channel.name || channel.title || '',
        kind: 'pluto',
        live: '1',
      },
    });
  };

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ paddingTop: insets.top + 14, paddingBottom: 125, flexGrow: 1 }}
      data={visibleBatch}
      keyExtractor={(channel, index) => getPlutoChannelKey(channel) || String(index)}
      initialNumToRender={8}
      maxToRenderPerBatch={CHANNELS_PER_BATCH}
      updateCellsBatchingPeriod={35}
      windowSize={7}
      removeClippedSubviews={Platform.OS === 'android'}
      onEndReached={() => {
        setVisibleCount((current) => visible.length > current
          ? Math.min(current + CHANNELS_PER_BATCH, visible.length)
          : current);
      }}
      onEndReachedThreshold={0.45}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={(
        <RefreshControl
          refreshing={query.isRefetching}
          onRefresh={() => {
            void Promise.all([query.refetch(), categoriesQuery.refetch(), guideQuery.refetch()]);
          }}
          tintColor={colors.primary}
          colors={[colors.primary]}
        />
      )}
      ListHeaderComponent={
        <View>
          <View style={{ paddingHorizontal: 20 }}>
            <Text style={{ color: colors.foreground, fontFamily: 'Outfit_800ExtraBold', fontSize: 30 }}>Pluto TV</Text>
            <Text style={{ color: colors.mutedForeground, marginTop: 3 }}>Free live channels, verified when you tune in.</Text>
          </View>

          <View style={{ marginHorizontal: 20, marginTop: 18, borderRadius: 15, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 13, flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <Ionicons name="search-outline" size={18} color={colors.mutedForeground} />
            <TextInput
              value={filter}
              onChangeText={setFilter}
              placeholder="Search Pluto channels"
              placeholderTextColor={colors.mutedForeground}
              returnKeyType="search"
              style={{ flex: 1, color: colors.foreground, paddingVertical: 13, fontFamily: 'Outfit_400Regular' }}
            />
          </View>

          <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 20, marginTop: 12 }}>
            <Pressable
              onPress={() => setShowFavorites(false)}
              accessibilityRole="button"
              accessibilityState={{ selected: !showFavorites }}
              accessibilityLabel="Show all Pluto channels"
              style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18, backgroundColor: !showFavorites ? colors.primary : colors.card, borderWidth: 1, borderColor: !showFavorites ? colors.primary : colors.border }}
            >
              <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>All channels</Text>
            </Pressable>
            <Pressable
              onPress={() => setShowFavorites(true)}
              disabled={!favoritesReady}
              accessibilityRole="button"
              accessibilityState={{ selected: showFavorites, disabled: !favoritesReady }}
              accessibilityLabel={`Show ${favoriteIds.length} saved Pluto channels`}
              style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: 18, backgroundColor: showFavorites ? colors.primary : colors.card, borderWidth: 1, borderColor: showFavorites ? colors.primary : colors.border, opacity: favoritesReady ? 1 : 0.6 }}
            >
              <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>Saved · {favoriteIds.length}</Text>
            </Pressable>
          </View>
          {categories.length ? (
            <View style={{ marginTop: 12 }}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>
                <Pressable
                  onPress={() => setSelectedCategory('all')}
                  accessibilityRole="button"
                  accessibilityState={{ selected: selectedCategory === 'all' }}
                  testID="pluto-category-all"
                  style={{ paddingHorizontal: 13, paddingVertical: 8, borderRadius: 17, backgroundColor: selectedCategory === 'all' ? colors.secondary : 'transparent', borderWidth: 1, borderColor: selectedCategory === 'all' ? colors.border : 'transparent' }}
                >
                  <Text style={{ color: selectedCategory === 'all' ? colors.foreground : colors.mutedForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>All categories</Text>
                </Pressable>
                {categories.map((category) => (
                  <Pressable
                    key={category.id}
                    onPress={() => setSelectedCategory(category.name)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: selectedCategory === category.name }}
                    testID={`pluto-category-${category.id}`}
                    style={{ paddingHorizontal: 13, paddingVertical: 8, borderRadius: 17, backgroundColor: selectedCategory === category.name ? colors.secondary : 'transparent', borderWidth: 1, borderColor: selectedCategory === category.name ? colors.border : 'transparent' }}
                  >
                    <Text style={{ color: selectedCategory === category.name ? colors.foreground : colors.mutedForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>
                      {category.name}{category.channelCount > 0 ? ` · ${category.channelCount}` : ''}
                    </Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          ) : null}
          {!!favoriteError ? <Text accessibilityRole="alert" style={{ color: colors.mutedForeground, paddingHorizontal: 20, marginTop: 8, fontSize: 12 }}>{favoriteError}</Text> : null}

          {query.isLoading && <Loading label="Finding Pluto channels…" />}
          {query.isError && <Problem message={query.error.message} retry={() => void query.refetch()} />}
          {!query.isLoading && !query.isError && channels.length > 0 && !channels.some(getPlutoPlaybackTarget) ? (
            <View accessibilityRole="alert" style={{ marginHorizontal: 20, marginTop: 12, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
              <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>Streams unavailable</Text>
              <Text style={{ color: colors.mutedForeground, fontSize: 12, lineHeight: 18, marginTop: 4 }}>
                The provider returned channels but no valid playback IDs or direct media URLs. Playback will be available when it returns a usable target.
              </Text>
            </View>
          ) : null}

          {selectedCategory !== 'all' && categoryQuery.isLoading ? <Loading label="Loading this channel category…" /> : null}
        </View>
      }
      ListEmptyComponent={(
        !query.isLoading && !query.isError && !(selectedCategory !== 'all' && categoryQuery.isLoading)
          ? <Empty
              icon={showFavorites ? 'heart-outline' : 'tv-outline'}
              title={showFavorites && !favoriteIds.length ? 'No saved channels yet' : 'No channels found'}
              subtitle={showFavorites && !favoriteIds.length
                ? 'Tap the heart beside a channel to save it here.'
                : selectedCategory !== 'all'
                  ? 'The live feed returned no channels in this category.'
                  : 'Try a different channel name.'}
            />
          : undefined
      )}
      ListFooterComponent={visible.length > visibleCount ? (
        <View style={{ paddingHorizontal: 20, paddingVertical: 16, alignItems: 'center' }}>
          <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>
            Scroll for more · {visibleBatch.length} of {visible.length} channels
          </Text>
        </View>
      ) : undefined}
      renderItem={({ item: channel, index }) => {
          const logo = channel.thumbnail || channel.logo || channel.image;
          const channelId = getPlutoChannelKey(channel);
          const playbackTarget = getPlutoPlaybackTarget(channel);
          const channelName = channel.name || channel.title || channel.slug || 'live channel';
          const isFavorite = !!channelId && favoriteIds.includes(channelId);
          const guideKey = String(channel.slug || channel.name || channel.title || '').trim().toLowerCase();
          const guide: PlutoChannelGuide | undefined = guideByChannel[guideKey] ||
            (channel.number !== undefined ? guideByChannel[`number:${channel.number}`] : undefined);
          const currentProgram = guide?.current;
          const upcomingProgram = guide?.upcoming;
          const programLabel = (label: string, program: NonNullable<PlutoChannelGuide['current']>) =>
            `${label}: ${program.title}${program.episode ? ` · ${program.episode}` : ''}`;
          return (
            <View style={{ paddingHorizontal: 17, marginBottom: 9 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, padding: 8, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
                <Pressable
                  onPress={() => openChannel(channel)}
                  disabled={!playbackTarget}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !playbackTarget }}
                  accessibilityLabel={[
                    playbackTarget ? `Play ${channelName}` : `Stream unavailable for ${channelName}`,
                    currentProgram ? programLabel('Now', currentProgram) : '',
                    upcomingProgram ? programLabel('Up next', upcomingProgram) : '',
                  ].filter(Boolean).join('. ')}
                  testID={`pluto-channel-${channelId || index}`}
                  style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 4, opacity: playbackTarget ? 1 : 0.68 }}
                >
                  {logo ? (
                    <Image source={{ uri: logo }} contentFit="contain" cachePolicy="disk" transition={180} style={{ width: 48, height: 48, borderRadius: 12, backgroundColor: colors.background }} />
                  ) : (
                    <View style={{ width: 48, height: 48, borderRadius: 12, backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name="tv-outline" size={20} color={colors.primary} />
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 13 }}>
                      {channel.name || channel.title || channel.slug || 'Live channel'}
                    </Text>
                    <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontSize: 11, marginTop: 4 }}>
                      {playbackTarget ? (channel.category || channel.genre || 'Live TV') : 'Stream unavailable'}
                    </Text>
                    {currentProgram ? (
                      <Text numberOfLines={1} style={{ color: colors.foreground, fontSize: 10, lineHeight: 14, marginTop: 5 }}>
                        <Text style={{ color: colors.primary, fontFamily: 'Outfit_600SemiBold' }}>Now · </Text>
                        {currentProgram.title}{currentProgram.episode ? ` · ${currentProgram.episode}` : ''}
                      </Text>
                    ) : null}
                    {upcomingProgram ? (
                      <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 14, marginTop: 2 }}>
                        <Text style={{ fontFamily: 'Outfit_600SemiBold' }}>Up next · </Text>
                        {upcomingProgram.title}{upcomingProgram.episode ? ` · ${upcomingProgram.episode}` : ''}
                      </Text>
                    ) : null}
                  </View>
                  <Ionicons name={playbackTarget ? 'play-circle' : 'alert-circle-outline'} size={26} color={playbackTarget ? colors.primary : colors.mutedForeground} />
                </Pressable>
                <Pressable
                  onPress={() => toggleFavorite(channel)}
                  disabled={!channelId || !favoritesReady}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isFavorite, disabled: !channelId || !favoritesReady }}
                  accessibilityLabel={`${isFavorite ? 'Remove' : 'Save'} ${channelName} ${isFavorite ? 'from' : 'to'} saved channels`}
                  testID={`pluto-favorite-${channelId || index}`}
                  style={{ width: 42, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, opacity: favoritesReady && channelId ? 1 : 0.55 }}
                >
                  <Ionicons name={isFavorite ? 'heart' : 'heart-outline'} size={20} color={isFavorite ? colors.primary : colors.mutedForeground} />
                </Pressable>
              </View>
            </View>
          );
      }}
    />
  );
}
