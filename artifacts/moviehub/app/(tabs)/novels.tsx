import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import {
  novelsApi,
  type Novel,
  type NovelListResponse,
} from '@/lib/novelsApi';
import { listNovelReadingProgress, listOfflineNovels } from '@/lib/novelsOffline';
import { NovelEmpty, NovelError, NovelLoading, NovelPoster, NovelRail } from '@/components/novels/NovelComponents';

const PAGE_SIZE = 12;

function uniqueNovels(novels: Novel[]): Novel[] {
  const seen = new Set<string>();
  return novels.filter((novel) => {
    if (!novel?.novelId || seen.has(novel.novelId)) return false;
    seen.add(novel.novelId);
    return true;
  });
}

function nextPage(response: NovelListResponse | undefined): number | undefined {
  if (!response?.pager?.hasMore) return undefined;
  const next = Number(response.pager.nextPage);
  return Number.isFinite(next) && next > 0 ? next : undefined;
}

export default function NovelsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width: screenWidth } = useWindowDimensions();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [searchText, setSearchText] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedGenreId, setSelectedGenreId] = useState('');
  const [showOffline, setShowOffline] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchText.trim()), 320);
    return () => clearTimeout(timer);
  }, [searchText]);

  const healthQuery = useQuery({
    queryKey: ['novels', 'health'],
    queryFn: ({ signal }) => novelsApi.health(signal),
    staleTime: 60_000,
    retry: 1,
  });
  const featuredQuery = useInfiniteQuery({
    queryKey: ['novels', 'featured'],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => novelsApi.getFeatured(Number(pageParam), PAGE_SIZE, signal),
    getNextPageParam: (lastPage) => nextPage(lastPage),
    staleTime: 5 * 60_000,
  });
  const genresQuery = useQuery({
    queryKey: ['novels', 'genres'],
    queryFn: ({ signal }) => novelsApi.getAllGenres(signal),
    staleTime: 30 * 60_000,
  });
  const curatedQuery = useInfiniteQuery({
    queryKey: ['novels', 'curated', 52],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => novelsApi.getCurated(52, Number(pageParam), 10, signal),
    getNextPageParam: (lastPage) => nextPage(lastPage),
    staleTime: 5 * 60_000,
  });
  const mustReadQuery = useQuery({
    queryKey: ['novels', 'rankings', 1],
    queryFn: ({ signal }) => novelsApi.getRankings(1, 1, 10, signal),
    staleTime: 5 * 60_000,
  });
  const trendingQuery = useQuery({
    queryKey: ['novels', 'rankings', 2],
    queryFn: ({ signal }) => novelsApi.getRankings(2, 1, 10, signal),
    staleTime: 5 * 60_000,
  });
  const topRatedQuery = useQuery({
    queryKey: ['novels', 'rankings', 3],
    queryFn: ({ signal }) => novelsApi.getRankings(3, 1, 10, signal),
    staleTime: 5 * 60_000,
  });
  const genreQuery = useQuery({
    queryKey: ['novels', 'genre', selectedGenreId],
    queryFn: ({ signal }) => novelsApi.getGenre(selectedGenreId, 0, 2, 1, PAGE_SIZE, signal),
    enabled: !!selectedGenreId,
    staleTime: 5 * 60_000,
  });
  const searchQuery = useInfiniteQuery({
    queryKey: ['novels', 'search', debouncedSearch],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) => novelsApi.search(debouncedSearch, Number(pageParam), PAGE_SIZE, signal),
    getNextPageParam: (lastPage) => nextPage(lastPage),
    enabled: debouncedSearch.length >= 2,
    staleTime: 2 * 60_000,
  });
  const offlineQuery = useQuery({
    queryKey: ['novels', 'offline-library'],
    queryFn: listOfflineNovels,
    staleTime: 0,
  });
  const readingProgressQuery = useQuery({
    queryKey: ['novels', 'reading-progress'],
    queryFn: listNovelReadingProgress,
    staleTime: 0,
  });
  useFocusEffect(useCallback(() => {
    void readingProgressQuery.refetch();
  }, [readingProgressQuery.refetch]));

  const featuredNovels = useMemo(
    () => uniqueNovels(featuredQuery.data?.pages.flatMap((page) => page.contentList || []) || []),
    [featuredQuery.data?.pages],
  );
  const curatedNovels = useMemo(
    () => uniqueNovels(curatedQuery.data?.pages.flatMap((page) => page.contentList || []) || []),
    [curatedQuery.data?.pages],
  );
  const searchNovels = useMemo(
    () => uniqueNovels(searchQuery.data?.pages.flatMap((page) => page.list || []) || []),
    [searchQuery.data?.pages],
  );
  const selectedGenre = genresQuery.data?.find((genre) => genre.genreId === selectedGenreId);
  const openNovel = (novel: Novel) => router.push({
    pathname: '/novel/[detailPath]',
    params: { detailPath: novel.detailPath },
  } as never);
  const continueReading = (novelId: string) => {
    const saved = readingProgressQuery.data?.find((item) => item.novelId === novelId);
    if (!saved) return;
    router.push({
      pathname: '/novel-reader/[chapterId]',
      params: {
        chapterId: saved.chapterId,
        novelId: saved.novelId,
        novelTitle: saved.novelTitle,
        detailPath: saved.detailPath,
        seq: String(saved.seq),
        resume: '1',
      },
    } as never);
  };
  const refresh = async () => {
    await Promise.all([
      healthQuery.refetch(),
      featuredQuery.refetch(),
      genresQuery.refetch(),
      curatedQuery.refetch(),
      mustReadQuery.refetch(),
      trendingQuery.refetch(),
      topRatedQuery.refetch(),
    ]);
    if (selectedGenreId) await genreQuery.refetch();
    if (debouncedSearch.length >= 2) await searchQuery.refetch();
    await queryClient.invalidateQueries({ queryKey: ['novels', 'offline-library'] });
  };
  const isRefreshing = [
    healthQuery.isRefetching,
    featuredQuery.isRefetching,
    genresQuery.isRefetching,
    curatedQuery.isRefetching,
    mustReadQuery.isRefetching,
    trendingQuery.isRefetching,
    topRatedQuery.isRefetching,
  ].some(Boolean);

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 18, paddingBottom: 12 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <View>
            <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 1.4 }}>NABEES READS</Text>
            <Text style={{ color: colors.foreground, fontFamily: 'Outfit_800ExtraBold', fontSize: 27, marginTop: 2 }}>Novels</Text>
          </View>
          <Pressable
            onPress={() => setShowOffline((value) => !value)}
            accessibilityRole="button"
            accessibilityLabel={showOffline ? 'Browse online novels' : 'Open offline novel library'}
            testID="novels-offline-toggle"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, height: 40, borderRadius: 15, borderWidth: 1, borderColor: showOffline ? colors.primary : colors.border, backgroundColor: showOffline ? 'rgba(228,17,17,.15)' : colors.card }}
          >
            <Ionicons name={showOffline ? 'cloud-download' : 'bookmarks-outline'} size={16} color={showOffline ? colors.primary : colors.foreground} />
            <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>{showOffline ? 'Online' : `Saved${offlineQuery.data?.length ? ` · ${offlineQuery.data.length}` : ''}`}</Text>
          </Pressable>
        </View>
        {!showOffline && (
          <View style={{ height: 42, flexDirection: 'row', alignItems: 'center', gap: 9, borderRadius: 14, marginTop: 12, paddingHorizontal: 12, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
            <Ionicons name="search-outline" size={17} color={colors.mutedForeground} />
            <TextInput
              value={searchText}
              onChangeText={setSearchText}
              placeholder="Search stories, authors, or genres"
              placeholderTextColor={colors.mutedForeground}
              returnKeyType="search"
              accessibilityLabel="Search novels"
              testID="novels-search-input"
              style={{ flex: 1, color: colors.foreground, fontFamily: 'Outfit_400Regular', fontSize: 12, paddingVertical: 0 }}
            />
            {!!searchText && (
              <Pressable onPress={() => setSearchText('')} accessibilityRole="button" accessibilityLabel="Clear novel search">
                <Ionicons name="close-circle" size={18} color={colors.mutedForeground} />
              </Pressable>
            )}
          </View>
        )}
      </View>

      {showOffline ? (
        <ScrollView
          contentContainerStyle={{ paddingBottom: insets.bottom + 104, flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={offlineQuery.isRefetching} onRefresh={() => void offlineQuery.refetch()} tintColor={colors.primary} />}
        >
          <View style={{ paddingHorizontal: 18, marginTop: 5 }}>
            <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 18 }}>Your offline shelf</Text>
            <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 4 }}>Saved chapters stay on this device and open without a connection.</Text>
          </View>
          {offlineQuery.isLoading ? <NovelLoading label="Checking saved chapters…" /> : null}
          {offlineQuery.isError ? (
            <NovelError message="Saved chapters could not be read from this device." onRetry={() => void offlineQuery.refetch()} />
          ) : null}
          {!offlineQuery.isLoading && !offlineQuery.isError && !offlineQuery.data?.length ? (
            <NovelEmpty title="Nothing saved yet" subtitle="Open a novel and save a chapter or the full story for offline reading." icon="cloud-download-outline" />
          ) : null}
          <View style={{ paddingHorizontal: 18 }}>
            {offlineQuery.data?.map((item) => (
              <View
                key={item.novel.novelId}
                testID={`offline-novel-${item.novel.novelId}`}
                style={{ padding: 9, marginTop: 9, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
              >
                <Pressable
                  onPress={() => openNovel(item.novel)}
                  accessibilityRole="button"
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 82, opacity: pressed ? 0.78 : 1 })}
                >
                  {item.novel.cover?.url ? (
                    <Image source={{ uri: item.novel.cover.url }} contentFit="cover" cachePolicy="disk" style={{ width: 62, height: 82, borderRadius: 11, backgroundColor: colors.secondary }} />
                  ) : (
                    <View style={{ width: 62, height: 82, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.secondary }}>
                      <Ionicons name="book-outline" size={23} color={colors.mutedForeground} />
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={2} style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 13 }}>{item.novel.title}</Text>
                    <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 4 }}>{item.novel.author || 'Nabees Reads'}</Text>
                    <Text style={{ color: colors.primary, fontFamily: 'Outfit_600SemiBold', fontSize: 10, marginTop: 8 }}>{item.chapters.length} {item.chapters.length === 1 ? 'chapter' : 'chapters'} saved</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={17} color={colors.mutedForeground} />
                </Pressable>
                {readingProgressQuery.data?.some((progress) => progress.novelId === item.novel.novelId) ? (
                  <Pressable
                    onPress={() => continueReading(item.novel.novelId)}
                    accessibilityRole="button"
                    testID={`continue-novel-${item.novel.novelId}`}
                    style={{ alignSelf: 'flex-start', marginLeft: 74, marginTop: 7, paddingHorizontal: 9, paddingVertical: 6, borderRadius: 10, backgroundColor: 'rgba(228,17,17,.12)' }}
                  >
                    <Text style={{ color: colors.primary, fontFamily: 'Outfit_600SemiBold', fontSize: 9 }}>Continue reading</Text>
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        </ScrollView>
      ) : (
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: insets.bottom + 103 }}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => void refresh()} tintColor={colors.primary} />}
        >
          {healthQuery.isError ? (
            <View style={{ marginHorizontal: 18, marginTop: 3, padding: 10, borderRadius: 12, backgroundColor: 'rgba(228,17,17,.1)', flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Ionicons name="cloud-offline-outline" size={15} color={colors.primary} />
              <Text style={{ flex: 1, color: colors.mutedForeground, fontSize: 9 }}>You’re offline or the novel service is unavailable. Saved stories remain on this device.</Text>
              <Pressable onPress={() => void healthQuery.refetch()} accessibilityRole="button" accessibilityLabel="Retry novel connection">
                <Ionicons name="refresh" size={15} color={colors.foreground} />
              </Pressable>
            </View>
          ) : null}

          {debouncedSearch.length >= 2 ? (
            <View style={{ paddingHorizontal: 18, paddingTop: 16 }}>
              <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 16 }}>Search results</Text>
              <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 3 }}>{debouncedSearch}</Text>
              {searchQuery.isLoading ? <NovelLoading label="Searching live stories…" /> : null}
              {searchQuery.isError ? <NovelError message="Search couldn’t reach the novel service." onRetry={() => void searchQuery.refetch()} /> : null}
              {!searchQuery.isLoading && !searchQuery.isError && searchNovels.length === 0 ? (
                <NovelEmpty title="No stories found" subtitle="Try another title, author, or genre." icon="search-outline" />
              ) : null}
              {searchNovels.length > 0 ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginTop: 13 }}>
                  {searchNovels.map((novel) => <NovelPoster key={novel.novelId} novel={novel} onPress={() => openNovel(novel)} width={Math.min(124, screenWidth * 0.28)} />)}
                </View>
              ) : null}
              {searchQuery.hasNextPage ? (
                <Pressable
                  onPress={() => void searchQuery.fetchNextPage()}
                  disabled={searchQuery.isFetchingNextPage}
                  accessibilityRole="button"
                  style={{ height: 40, marginTop: 15, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
                >
                  {searchQuery.isFetchingNextPage ? <ActivityIndicator color={colors.primary} /> : <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 11 }}>Load more results</Text>}
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {featuredQuery.isLoading ? <NovelLoading label="Finding today’s featured stories…" /> : null}
          {featuredQuery.isError && featuredNovels.length === 0 ? (
            <NovelError message="Featured stories couldn’t be loaded. Check your connection and try again." onRetry={() => void featuredQuery.refetch()} />
          ) : null}
          {featuredNovels[0] ? (
            <Pressable
              onPress={() => openNovel(featuredNovels[0])}
              accessibilityRole="button"
              accessibilityLabel={`Read featured novel ${featuredNovels[0].title}`}
              testID="novels-featured"
              style={{ height: 218, marginHorizontal: 18, marginTop: 5, borderRadius: 21, overflow: 'hidden', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
            >
              {featuredNovels[0].cover?.url ? (
                <Image source={{ uri: featuredNovels[0].cover.url }} contentFit="cover" cachePolicy="disk" style={{ position: 'absolute', width: '100%', height: '100%' }} />
              ) : null}
              <LinearGradient colors={['rgba(0,0,0,.03)', 'rgba(0,0,0,.24)', 'rgba(0,0,0,.92)']} locations={[0, 0.42, 1]} style={{ flex: 1, justifyContent: 'flex-end', padding: 17 }}>
                <View style={{ alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 12, backgroundColor: 'rgba(228,17,17,.9)', flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Ionicons name="sparkles" size={11} color="#fff" />
                  <Text style={{ color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 0.7 }}>FEATURED</Text>
                </View>
                <Text numberOfLines={2} style={{ color: '#fff', fontFamily: 'Outfit_800ExtraBold', fontSize: 22, lineHeight: 27, marginTop: 9 }}>{featuredNovels[0].title}</Text>
                <Text numberOfLines={1} style={{ color: 'rgba(255,255,255,.8)', fontFamily: 'Outfit_500Medium', fontSize: 11, marginTop: 4 }}>
                  {featuredNovels[0].author || featuredNovels[0].novelStatusDesc || 'Featured story'}
                </Text>
                {!!featuredNovels[0].summary && (
                  <Text numberOfLines={2} style={{ color: 'rgba(255,255,255,.75)', fontSize: 9, lineHeight: 14, marginTop: 7 }}>{featuredNovels[0].summary}</Text>
                )}
              </LinearGradient>
            </Pressable>
          ) : null}

          {genresQuery.isLoading ? <NovelLoading label="Loading live genres…" /> : null}
          {genresQuery.data?.length ? (
            <View style={{ marginTop: 22 }}>
              <View style={{ paddingHorizontal: 18, marginBottom: 9 }}>
                <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 16 }}>Browse by genre</Text>
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 18 }}>
                {genresQuery.data.map((genre) => {
                  const selected = genre.genreId === selectedGenreId;
                  const label = genre.title || genre.name || genre.genreId;
                  return (
                    <Pressable
                      key={genre.genreId}
                      onPress={() => setSelectedGenreId(selected ? '' : genre.genreId)}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      testID={`novel-genre-${genre.genreId}`}
                      style={{ paddingHorizontal: 13, paddingVertical: 8, marginRight: 7, borderRadius: 18, borderWidth: 1, borderColor: selected ? colors.primary : colors.border, backgroundColor: selected ? 'rgba(228,17,17,.15)' : colors.card }}
                    >
                      <Text style={{ color: selected ? colors.foreground : colors.mutedForeground, fontFamily: selected ? 'Outfit_600SemiBold' : 'Outfit_500Medium', fontSize: 10 }}>{label}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              {selectedGenreId ? (
                genreQuery.isLoading ? <NovelLoading label={`Loading ${selectedGenre?.title || 'genre'} stories…`} /> : null
              ) : null}
              {selectedGenreId && genreQuery.isError ? (
                <NovelError message="This genre couldn’t be loaded right now." onRetry={() => void genreQuery.refetch()} />
              ) : null}
              {selectedGenreId && (genreQuery.data?.list?.length || 0) > 0 ? (
                <NovelRail title={selectedGenre?.title || selectedGenre?.name || genreQuery.data?.title || 'Genre'} novels={genreQuery.data?.list || []} onOpen={openNovel} />
              ) : null}
            </View>
          ) : null}

          <NovelRail title="Featured stories" subtitle="Fresh picks from the live novel catalog" novels={featuredNovels.slice(1)} onOpen={openNovel} />
          {featuredQuery.hasNextPage ? (
            <Pressable
              onPress={() => void featuredQuery.fetchNextPage()}
              disabled={featuredQuery.isFetchingNextPage}
              accessibilityRole="button"
              style={{ alignSelf: 'center', marginTop: 12, paddingHorizontal: 17, paddingVertical: 9, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}
            >
              {featuredQuery.isFetchingNextPage ? <ActivityIndicator color={colors.primary} /> : <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>More featured</Text>}
            </Pressable>
          ) : null}

          <NovelRail title="Must read" subtitle={mustReadQuery.data?.title || 'Ranked by the source'} novels={mustReadQuery.data?.list || []} onOpen={openNovel} />
          {mustReadQuery.isLoading ? <NovelLoading label="Loading the must-read ranking…" /> : null}
          {mustReadQuery.isError ? <NovelError message="The must-read ranking is unavailable." onRetry={() => void mustReadQuery.refetch()} /> : null}
          <NovelRail title="Trending now" subtitle={trendingQuery.data?.title || 'Popular with readers'} novels={trendingQuery.data?.list || []} onOpen={openNovel} />
          {trendingQuery.isLoading ? <NovelLoading label="Loading trending stories…" /> : null}
          {trendingQuery.isError ? <NovelError message="Trending stories are unavailable." onRetry={() => void trendingQuery.refetch()} /> : null}
          <NovelRail title="Top rated" subtitle={topRatedQuery.data?.title || 'Highest-rated stories'} novels={topRatedQuery.data?.list || []} onOpen={openNovel} />
          {topRatedQuery.isLoading ? <NovelLoading label="Loading top-rated stories…" /> : null}
          {topRatedQuery.isError ? <NovelError message="Top-rated stories are unavailable." onRetry={() => void topRatedQuery.refetch()} /> : null}
          <NovelRail title={curatedQuery.data?.pages[0]?.title || 'Curated for you'} subtitle="A live collection selected by Nabees Reads" novels={curatedNovels} onOpen={openNovel} />
          {curatedQuery.isLoading ? <NovelLoading label="Loading curated stories…" /> : null}
          {curatedQuery.isError ? <NovelError message="The curated collection is unavailable." onRetry={() => void curatedQuery.refetch()} /> : null}
          {curatedQuery.hasNextPage ? (
            <Pressable
              onPress={() => void curatedQuery.fetchNextPage()}
              disabled={curatedQuery.isFetchingNextPage}
              accessibilityRole="button"
              style={{ alignSelf: 'center', marginTop: 12, paddingHorizontal: 17, paddingVertical: 9, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}
            >
              {curatedQuery.isFetchingNextPage ? <ActivityIndicator color={colors.primary} /> : <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>More curated stories</Text>}
            </Pressable>
          ) : null}

          <View style={{ paddingHorizontal: 18, paddingTop: 25, paddingBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <Ionicons name="cloud-done-outline" size={14} color={colors.mutedForeground} />
            <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>
              {healthQuery.data?.status === 'healthy' ? 'Live catalog connected' : 'Catalog results update when you reconnect'}
            </Text>
          </View>
        </ScrollView>
      )}
    </View>
  );
}
