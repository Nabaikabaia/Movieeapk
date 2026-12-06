import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Network from 'expo-network';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import { findMoviesPage, getMovies, isAdultContent, Movie } from '@/lib/providers';
import { useUserPreferences } from '@/lib/UserPreferences';
import { useSearchHistory } from '@/lib/SearchHistory';
import { normalizeSearchQuery, searchQueryKey } from '@/lib/searchHistoryCore';
import { Empty, Poster, Problem } from '@/lib/ui';

export default function Search() {
  const colors = useColors();
  const router = useRouter();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const { preferences } = useUserPreferences();
  const {
    items: searchHistory,
    isReady: searchHistoryReady,
    storageError,
    record,
    remove,
    clear,
  } = useSearchHistory();
  const [text, setText] = useState('');
  const [term, setTerm] = useState('');
  const [contentFilter, setContentFilter] = useState<'all' | 'movies' | 'series'>('all');
  const [internetAvailable, setInternetAvailable] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    const updateNetworkState = (state: Network.NetworkState) => {
      if (!active) return;
      if (state.isConnected === false || state.isInternetReachable === false) {
        setInternetAvailable(false);
      } else if (state.isConnected === true || state.isInternetReachable === true) {
        setInternetAvailable(true);
      } else {
        setInternetAvailable(null);
      }
    };
    const subscription = Network.addNetworkStateListener(updateNetworkState);
    void Network.getNetworkStateAsync().then(updateNetworkState).catch(() => undefined);
    return () => {
      active = false;
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    const timeout = setTimeout(() => setTerm(normalizeSearchQuery(text)), 240);
    return () => clearTimeout(timeout);
  }, [text]);

  const results = useInfiniteQuery({
    queryKey: ['search-results', searchQueryKey(term), contentFilter],
    queryFn: ({ pageParam }) => findMoviesPage(
      term,
      pageParam,
      30,
      contentFilter === 'all' ? 0 : contentFilter === 'movies' ? 1 : 2,
    ),
    initialPageParam: 1,
    getNextPageParam: (lastPage) => lastPage.hasMore ? lastPage.currentPage + 1 : undefined,
    enabled: term.length > 1,
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnReconnect: true,
  });
  const popular = useQuery({
    queryKey: ['moviehub', 'search-popular'],
    queryFn: () => getMovies('popular', 1, 12),
    staleTime: 300_000,
    refetchOnReconnect: true,
    refetchOnMount: 'always',
    retry: 1,
  });

  const searchFor = (value: string) => {
    const query = normalizeSearchQuery(value);
    if (query.length > 1) {
      void queryClient.removeQueries({
        queryKey: ['search-results', searchQueryKey(query), contentFilter],
        exact: true,
      });
    }
    setText(query);
    setTerm(query);
    if (query.length > 1) record(query);
    Keyboard.dismiss();
  };
  const submitSearch = () => {
    const query = normalizeSearchQuery(text);
    if (query.length > 1) {
      record(query);
      setTerm(query);
    }
    Keyboard.dismiss();
  };
  const clearInput = () => {
    setText('');
    setTerm('');
  };
  const openMovie = (movie: Movie, searchedQuery?: string) => {
    if (searchedQuery) record(searchedQuery);
    Keyboard.dismiss();
    router.push({ pathname: '/movie', params: { id: String(movie.subjectId), detailPath: String(movie.detailPath || '') } });
  };

  const typedText = normalizeSearchQuery(text);
  const showSearchSuggestions = typedText.length > 0;
  const showResults = typedText.length > 1;
  const suggestionsAreCurrent = searchQueryKey(term) === searchQueryKey(typedText);
  const offline = internetAvailable === false;
  const allSearchResults = results.data?.pages.flatMap((page) => page.items) || [];
  const seenResultIds = new Set<string>();
  const filteredResults = allSearchResults.filter((movie) => {
    if (preferences.parentalControlsEnabled && isAdultContent(movie)) return false;
    const id = String(movie.subjectId || movie.detailPath || movie.title || '')
      .trim()
      .toLocaleLowerCase();
    if (id && seenResultIds.has(id)) return false;
    if (id) seenResultIds.add(id);
    return true;
  });
  const filteredPopular = (popular.data || []).filter((movie) => (
    !preferences.parentalControlsEnabled || !isAdultContent(movie)
  ));
  const remoteSuggestions = suggestionsAreCurrent ? filteredResults.slice(0, 5) : [];
  const resultItems = suggestionsAreCurrent ? filteredResults : [];
  const waitingForCurrentTerm = showResults && !suggestionsAreCurrent;
  const searchingInitialResults = results.isFetching && !results.isFetchingNextPage;
  const recentSearches = searchHistory.slice(0, 8);
  const filterLabel = contentFilter === 'all' ? 'titles' : contentFilter;
  const filterOptions = [
    { value: 'all' as const, label: 'All' },
    { value: 'movies' as const, label: 'Movies' },
    { value: 'series' as const, label: 'Series' },
  ];

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior="padding"
    >
      <View style={{ paddingTop: insets.top + 12, paddingBottom: 12 }}>
        <View style={{ paddingHorizontal: 20, marginBottom: 17 }}>
          <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 10, letterSpacing: 1.6 }}>DISCOVER SOMETHING NEW</Text>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 4 }}>
            <Text style={{ color: colors.foreground, fontFamily: 'Outfit_800ExtraBold', fontSize: 29 }}>Search</Text>
            <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_500Medium', fontSize: 11, paddingBottom: 5 }}>Movies and series</Text>
          </View>
        </View>
        <View style={{ marginHorizontal: 18, minHeight: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 15, borderRadius: 19, backgroundColor: colors.card, borderWidth: 1, borderColor: text ? colors.primary : colors.border }}>
          <Ionicons name="search" size={19} color={text ? colors.primary : colors.mutedForeground} />
          <TextInput
            value={text}
            onChangeText={setText}
            returnKeyType="search"
            onSubmitEditing={submitSearch}
            placeholder="Search movies, shows, actors…"
            placeholderTextColor={colors.mutedForeground}
            style={{ flex: 1, color: colors.foreground, paddingVertical: 14, paddingHorizontal: 11, fontFamily: 'Outfit_500Medium', fontSize: 14 }}
            testID="movie-search-input"
            accessibilityLabel="Search movies and series"
          />
          {text ? (
            <Pressable
              onPress={clearInput}
              accessibilityLabel="Clear search"
              accessibilityRole="button"
              testID="clear-search-input"
              hitSlop={8}
            >
              <Ionicons name="close-circle" size={19} color={colors.mutedForeground} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 130 }}
      >
        {!showSearchSuggestions ? (
          <>
            <View style={{ marginHorizontal: 18, marginTop: 8, padding: 15, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 11 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View style={{ width: 30, height: 30, borderRadius: 11, backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center' }}>
                    <Ionicons name="time-outline" size={16} color={colors.primary} />
                  </View>
                  <View>
                    <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 14 }}>Recent searches</Text>
                    <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 2 }}>
                      {searchHistoryReady ? `${searchHistory.length} saved on this device` : 'Loading your history…'}
                    </Text>
                  </View>
                </View>
                {searchHistoryReady && searchHistory.length ? (
                  <Pressable
                    onPress={clear}
                    accessibilityRole="button"
                    accessibilityLabel="Clear search history"
                    testID="clear-search-history"
                    hitSlop={8}
                    style={{ paddingVertical: 7, paddingHorizontal: 9 }}
                  >
                    <Text style={{ color: colors.primary, fontFamily: 'Outfit_600SemiBold', fontSize: 11 }}>Clear all</Text>
                  </Pressable>
                ) : null}
              </View>

              {recentSearches.length ? (
                <View style={{ gap: 4 }}>
                  {recentSearches.map((entry, index) => (
                    <View
                      key={`${entry.query.toLocaleLowerCase()}-${entry.searchedAt}`}
                      style={{ minHeight: 43, flexDirection: 'row', alignItems: 'center', borderTopWidth: index === 0 ? 0 : 1, borderTopColor: colors.border }}
                    >
                      <Pressable
                        onPress={() => searchFor(entry.query)}
                        accessibilityRole="button"
                        accessibilityLabel={`Search again for ${entry.query}`}
                        testID={`search-history-entry-${index}`}
                        style={{ flex: 1, minHeight: 43, flexDirection: 'row', alignItems: 'center', gap: 10, paddingRight: 8 }}
                      >
                        <Ionicons name="time-outline" size={15} color={colors.mutedForeground} />
                        <Text numberOfLines={1} style={{ flex: 1, color: colors.foreground, fontFamily: 'Outfit_500Medium', fontSize: 12 }}>{entry.query}</Text>
                        <Ionicons name="arrow-up-outline" size={14} color={colors.mutedForeground} />
                      </Pressable>
                      <Pressable
                        onPress={() => remove(entry.query)}
                        accessibilityRole="button"
                        accessibilityLabel={`Remove ${entry.query} from search history`}
                        testID={`remove-search-history-${index}`}
                        hitSlop={8}
                        style={{ width: 34, height: 36, alignItems: 'center', justifyContent: 'center' }}
                      >
                        <Ionicons name="close" size={16} color={colors.mutedForeground} />
                      </Pressable>
                    </View>
                  ))}
                </View>
              ) : searchHistoryReady ? (
                <View style={{ minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, borderRadius: 13, backgroundColor: colors.background }}>
                  <Ionicons name="search-outline" size={17} color={colors.mutedForeground} />
                  <Text style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 16 }}>
                    Searches you submit will appear here for quick access.
                  </Text>
                </View>
              ) : (
                <View style={{ minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>Loading saved searches…</Text>
                </View>
              )}

              {storageError ? (
                <Text accessibilityRole="alert" style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15, marginTop: 8 }}>
                  {storageError}
                </Text>
              ) : null}
            </View>

            <View style={{ marginTop: 24 }}>
              <View style={{ paddingHorizontal: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 13 }}>
                <View>
                  <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 17 }}>Popular right now</Text>
                  <Text style={{ color: colors.mutedForeground, fontSize: 11, marginTop: 3 }}>Live picks from the catalogue</Text>
                </View>
                {popular.isFetching ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <ActivityIndicator size="small" color={colors.primary} />
                    <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 8, letterSpacing: 1 }}>UPDATING</Text>
                  </View>
                ) : null}
              </View>
              {filteredPopular.length ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}>
                  {filteredPopular.slice(0, 12).map((movie) => (
                    <Poster key={movie.subjectId} movie={movie} width={112} onPress={() => openMovie(movie)} />
                  ))}
                </ScrollView>
              ) : popular.isError || popular.isPaused || offline ? (
                <Problem
                  message={offline
                    ? 'No internet connection. Reconnect to load live catalogue titles.'
                    : 'Popular titles could not be loaded. Try again in a moment.'}
                  retry={() => void popular.refetch()}
                />
              ) : popular.isFetching ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 20, gap: 12 }}>
                  {[0, 1, 2, 3].map((index) => (
                    <View key={index} style={{ width: 112 }}>
                      <View style={{ height: 150, borderRadius: 15, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }} />
                      <View style={{ width: '76%', height: 8, borderRadius: 5, backgroundColor: colors.card, marginTop: 8 }} />
                      <View style={{ width: '48%', height: 6, borderRadius: 4, backgroundColor: colors.card, marginTop: 6 }} />
                    </View>
                  ))}
                </ScrollView>
              ) : null}
              {offline && filteredPopular.length ? (
                <Text style={{ color: colors.mutedForeground, fontSize: 10, marginHorizontal: 20, marginTop: 9 }}>
                  Showing saved titles. Reconnect to refresh.
                </Text>
              ) : null}
              {!popular.isFetching && !popular.isError && !filteredPopular.length ? (
                <Empty icon="film-outline" title="No titles to show yet" subtitle="Live catalogue picks will appear when available." />
              ) : null}
            </View>
          </>
        ) : (
          <View style={{ paddingHorizontal: 20, paddingTop: 4 }}>
            <View style={{ marginBottom: 15 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Ionicons name="sparkles-outline" size={14} color={colors.primary} />
                  <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 13 }}>Live matches</Text>
                </View>
                {searchingInitialResults || waitingForCurrentTerm ? <ActivityIndicator size="small" color={colors.primary} /> : null}
              </View>
              {remoteSuggestions.length ? (
                <View style={{ borderRadius: 14, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, overflow: 'hidden' }}>
                  {remoteSuggestions.map((movie, index) => (
                    <Pressable
                      key={movie.subjectId}
                      onPress={() => openMovie(movie, typedText)}
                      testID={`search-suggestion-${index}`}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${movie.title}`}
                      style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 11, paddingVertical: 7, borderBottomWidth: index < remoteSuggestions.length - 1 ? 1 : 0, borderBottomColor: colors.border }}
                    >
                      {movie.coverUrl || movie.cover?.url ? (
                        <Image source={{ uri: movie.coverUrl || movie.cover?.url }} contentFit="cover" cachePolicy="disk" transition={160} style={{ width: 34, height: 42, borderRadius: 8, backgroundColor: colors.secondary }} />
                      ) : (
                        <View style={{ width: 34, height: 42, borderRadius: 8, backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center' }}>
                          <Ionicons name="search" size={14} color={colors.mutedForeground} />
                        </View>
                      )}
                      <View style={{ flex: 1 }}>
                        <Text numberOfLines={1} style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>{movie.title}</Text>
                        <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 3 }}>
                          {movie.releaseDate?.slice(0, 4) || 'Movie'}{movie.subjectType === 2 ? ' · Series' : ''}
                        </Text>
                      </View>
                      <Ionicons name="arrow-forward" size={15} color={colors.mutedForeground} />
                    </Pressable>
                  ))}
                </View>
              ) : (
                <View style={{ minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 12, borderRadius: 13, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
                  {showResults && (searchingInitialResults || waitingForCurrentTerm) ? (
                    <ActivityIndicator size="small" color={colors.primary} />
                  ) : (
                    <Ionicons name="search-outline" size={15} color={colors.mutedForeground} />
                  )}
                  <Text style={{ flex: 1, color: colors.mutedForeground, fontSize: 11, lineHeight: 16 }}>
                    {typedText.length < 2
                      ? 'Enter at least two characters to search the live catalogue.'
                      : searchingInitialResults || waitingForCurrentTerm
                        ? 'Searching live titles…'
                        : 'No quick matches yet. Check the full results below.'}
                  </Text>
                </View>
              )}
            </View>

            {showResults ? (
              <>
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                  <View>
                    <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 15 }}>Results</Text>
                    <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 2 }}>
                      {searchingInitialResults ? `Searching live ${filterLabel}…` : resultItems.length ? `${resultItems.length} ${filterLabel} found` : `Live ${filterLabel} search`}
                    </Text>
                  </View>
                  {searchingInitialResults ? <ActivityIndicator size="small" color={colors.primary} /> : null}
                </View>
                <View
                  accessibilityRole="radiogroup"
                  accessibilityLabel="Filter search results by content type"
                  style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}
                >
                  {filterOptions.map((option) => {
                    const selected = contentFilter === option.value;
                    return (
                      <Pressable
                        key={option.value}
                        onPress={() => setContentFilter(option.value)}
                        accessibilityRole="radio"
                        accessibilityState={{ selected }}
                        accessibilityLabel={`${option.label}${selected ? ', selected' : ''}`}
                        testID={`search-filter-${option.value}`}
                        style={{
                          minHeight: 36,
                          minWidth: 66,
                          paddingHorizontal: 15,
                          borderRadius: 13,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: selected ? colors.primary : colors.card,
                          borderWidth: 1,
                          borderColor: selected ? colors.primary : colors.border,
                        }}
                      >
                        <Text style={{
                          color: selected ? colors.primaryForeground : colors.mutedForeground,
                          fontFamily: selected ? 'Outfit_700Bold' : 'Outfit_500Medium',
                          fontSize: 11,
                        }}>
                          {option.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                {resultItems.length ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 14 }}>
                    {resultItems.map((movie) => <Poster key={movie.subjectId} movie={movie} width={145} onPress={() => openMovie(movie, typedText)} />)}
                  </View>
                ) : offline || results.isPaused ? (
                  <Problem
                    message={`No internet connection. Reconnect to search live ${filterLabel}.`}
                    retry={() => void results.refetch()}
                  />
                ) : waitingForCurrentTerm || results.isFetching ? (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 12 }}>
                    {[0, 1, 2, 3].map((index) => (
                      <View key={index} style={{ width: '47%', height: 180, borderRadius: 15, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }} />
                    ))}
                  </View>
                ) : results.isError ? (
                  <Problem
                    message={offline
                      ? `No internet connection. Reconnect to search live ${filterLabel}.`
                      : `Live ${filterLabel} search is unavailable right now. Check your connection and try again.`}
                    retry={() => void results.refetch()}
                  />
                ) : (
                  <Empty
                    icon="search-outline"
                    title={`No ${filterLabel} found`}
                    subtitle="Try a different title, actor, or spelling."
                  />
                )}
                {offline && resultItems.length ? (
                  <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 10 }}>
                    Showing previously loaded results. Reconnect to load more live titles.
                  </Text>
                ) : null}
                {resultItems.length && results.isFetchNextPageError ? (
                  <Problem
                    message={offline
                      ? 'No internet connection. Reconnect and retry loading more titles.'
                      : 'More titles could not be loaded. Try again.'}
                    retry={() => void results.fetchNextPage()}
                  />
                ) : null}
                {resultItems.length && results.hasNextPage && !results.isFetchNextPageError ? (
                  <Pressable
                    onPress={() => void results.fetchNextPage()}
                    disabled={results.isFetchingNextPage || offline}
                    accessibilityRole="button"
                    accessibilityLabel={offline ? 'Reconnect to load more titles' : 'Load more titles'}
                    testID="search-load-more"
                    style={{
                      minHeight: 46,
                      marginTop: 18,
                      borderRadius: 14,
                      borderWidth: 1,
                      borderColor: colors.border,
                      backgroundColor: colors.card,
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexDirection: 'row',
                      gap: 8,
                      opacity: results.isFetchingNextPage || offline ? 0.65 : 1,
                    }}
                  >
                    {results.isFetchingNextPage ? <ActivityIndicator size="small" color={colors.primary} /> : null}
                    <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 12 }}>
                      {results.isFetchingNextPage ? 'Loading more titles…' : offline ? 'Reconnect to load more' : 'Load more titles'}
                    </Text>
                  </Pressable>
                ) : null}
                {resultItems.length && !results.hasNextPage && !results.isFetching ? (
                  <Text
                    accessibilityRole="text"
                    testID="search-end-of-results"
                    style={{ color: colors.mutedForeground, fontSize: 11, textAlign: 'center', marginTop: 18 }}
                  >
                    You’ve reached the end of the results.
                  </Text>
                ) : null}
              </>
            ) : (
              <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 2 }}>Keep typing to search the live catalogue.</Text>
            )}
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
