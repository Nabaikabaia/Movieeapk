import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  PanResponder,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import * as Network from 'expo-network';
import Animated, {
  Extrapolation,
  FadeInDown,
  FadeOutUp,
  interpolate,
  runOnJS,
  SharedValue,
  withDecay,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import { GENRES, MOVIE_CATEGORIES } from '@/lib/catalog';
import { findMovies, getMovies, isAdultContent, Movie } from '@/lib/providers';
import {
  filterPersonalizedMovies,
  getMovieGenreSlugs,
  rankRecentSearchMovies,
  selectDailyMovie,
} from '@/lib/personalizedRecommendations';
import { useUserPreferences } from '@/lib/UserPreferences';
import { useWatchHistory } from '@/lib/WatchHistory';
import { useSearchHistory } from '@/lib/SearchHistory';
import { getRecommendationSearchTerms, searchQueryKey } from '@/lib/searchHistoryCore';
import { useHiddenRecommendations } from '@/lib/HiddenRecommendations';
import { syncDailyRecommendationNotification } from '@/lib/dailyRecommendationNotifications';
import { getTourAnchors, subscribeToTourAnchors, type TourAnchorFrame } from '@/lib/FirstRunTourAnchors';
import { PersonalizedRails } from '@/components/PersonalizedRails';
import { NabeesOrbitMark, Problem, Rail, RailSkeleton } from '@/lib/ui';

const CAROUSEL_CARD_BUFFER = 10;
const CAROUSEL_MAX_FLING_CARDS = CAROUSEL_CARD_BUFFER - 2;

function getLocalDayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

type OrbitCardProps = {
  movie: Movie;
  offset: number;
  virtualPosition: number;
  progress: SharedValue<number>;
  screenWidth: number;
  colors: ReturnType<typeof useColors>;
  isActive: boolean;
  onPress: () => void;
  onExplore: () => void;
};

function FeaturedOrbitCard({
  movie,
  offset,
  virtualPosition,
  progress,
  screenWidth,
  colors,
  isActive,
  onPress,
  onExplore,
}: OrbitCardProps) {
  const imageUrl = movie.cover?.url || movie.coverUrl || movie.poster || '';
  const [imageFailed, setImageFailed] = useState(!imageUrl);
  useEffect(() => setImageFailed(!imageUrl), [imageUrl]);
  const orbitStyle = useAnimatedStyle(() => {
    const orbitPosition = virtualPosition - progress.value;
    const angle = orbitPosition * 38;
    const radians = (angle * Math.PI) / 180;
    const distance = Math.abs(orbitPosition);
    return {
      opacity: interpolate(distance, [0, 1, 1.45, 2], [1, 0.76, 0.22, 0], Extrapolation.CLAMP),
      zIndex: Math.round(12 - distance * 4),
      transform: [
        { perspective: 1000 },
        { translateX: Math.sin(radians) * screenWidth * 0.58 },
        { translateY: (1 - Math.cos(radians)) * 54 },
        { rotateY: `${-angle * 0.72}deg` },
        { rotate: `${angle * 0.075}deg` },
        { scale: interpolate(distance, [0, 1, 2], [1, 0.84, 0.62], Extrapolation.CLAMP) },
      ],
    };
  }, [virtualPosition, screenWidth]);

  return (
    <Animated.View
      pointerEvents={Math.abs(offset) > 1 ? 'none' : 'auto'}
      style={[{
        position: 'absolute',
        left: '16%',
        top: 0,
        width: '68%',
        height: 378,
        borderRadius: 25,
        overflow: 'hidden',
        backgroundColor: colors.card,
        borderWidth: 1,
        borderColor: isActive ? 'rgba(255,255,255,.32)' : colors.border,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 15 },
        shadowOpacity: isActive ? 0.42 : 0.18,
        shadowRadius: 20,
        elevation: isActive ? 12 : 4,
      }, orbitStyle]}
    >
      {imageFailed ? (
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: colors.secondary, alignItems: 'center', justifyContent: 'center' }}>
          <Ionicons name="film-outline" size={42} color="rgba(255,255,255,.48)" />
        </View>
      ) : (
        <Image
          source={{ uri: imageUrl }}
          contentFit="cover"
          cachePolicy="disk"
          transition={320}
          onError={() => setImageFailed(true)}
          style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
        />
      )}
      <LinearGradient
        colors={isActive
          ? ['rgba(8,9,11,.06)', 'rgba(8,9,11,.08)', 'rgba(8,9,11,.96)']
          : ['rgba(8,9,11,.04)', 'rgba(8,9,11,.9)']}
        locations={isActive ? [0, 0.38, 1] : undefined}
        style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}
      />
      {isActive ? (
        <>
          <View style={{ position: 'absolute', top: 16, left: 15, flexDirection: 'row', alignItems: 'center', gap: 7 }}>
            <View style={{ backgroundColor: colors.primary, borderRadius: 4, paddingHorizontal: 8, paddingVertical: 5 }}>
              <Text style={{ color: '#fff', fontSize: 9, fontFamily: 'Outfit_700Bold', letterSpacing: 1.2 }}>FEATURED</Text>
            </View>
            <Text style={{ color: '#fff', fontFamily: 'Outfit_600SemiBold', fontSize: 11 }}>
              {movie.imdbRatingValue || movie.rating || 'NEW'}
            </Text>
          </View>
          <View style={{ position: 'absolute', left: 16, right: 15, bottom: 17 }}>
            <Text numberOfLines={2} style={{ fontFamily: 'Outfit_800ExtraBold', fontSize: 27, lineHeight: 31, color: '#fff' }}>
              {movie.title}
            </Text>
            <Text numberOfLines={2} style={{ fontSize: 11, lineHeight: 16, color: 'rgba(255,255,255,.76)', marginTop: 6 }}>
              {movie.description || movie.releaseDate?.slice(0, 4) || 'A story worth staying in for.'}
            </Text>
            <Pressable
              onPress={onExplore}
              testID="hero-details"
              accessibilityRole="button"
              accessibilityLabel={`Open details for ${movie.title}`}
              style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 7, backgroundColor: '#fff', borderRadius: 22, paddingVertical: 10, paddingHorizontal: 15, marginTop: 12 }}
            >
              <Ionicons name="chevron-forward" size={15} color="#101114" />
              <Text style={{ color: '#101114', fontFamily: 'Outfit_700Bold', fontSize: 12 }}>Details</Text>
            </Pressable>
          </View>
        </>
      ) : (
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={`Show ${movie.title}`}
          style={{ flex: 1, justifyContent: 'flex-end', padding: 12 }}
        >
          <Text numberOfLines={1} style={{ color: 'rgba(255,255,255,.72)', fontSize: 9, letterSpacing: 1.7, fontFamily: 'Outfit_700Bold', marginBottom: 5 }}>
            {offset < 0 ? 'PREVIOUS' : 'UP NEXT'}
          </Text>
          <Text numberOfLines={2} style={{ color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 14, lineHeight: 17 }}>
            {movie.title}
          </Text>
        </Pressable>
      )}
    </Animated.View>
  );
}

export default function Home() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { preferences, isReady, setAppTourComplete } = useUserPreferences();
  const { items: watchHistory, isReady: watchHistoryReady } = useWatchHistory();
  const { items: searchHistory, isReady: searchHistoryReady } = useSearchHistory();
  const { items: hiddenRecommendations, isReady: hiddenRecommendationsReady, hide } = useHiddenRecommendations();
  const [tourStep, setTourStep] = useState(0);
  const [tourOpen, setTourOpen] = useState(false);
  const [tourCardLayout, setTourCardLayout] = useState({ width: 0, height: 0 });
  const [tourAnchors, setTourAnchors] = useState<Map<string, TourAnchorFrame>>(() => getTourAnchors());
  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const [activeCategoryCount, setActiveCategoryCount] = useState(3);
  const [refreshingHome, setRefreshingHome] = useState(false);
  const [carouselPosition, setCarouselPosition] = useState(0);
  const [recommendationDay, setRecommendationDay] = useState(() => getLocalDayKey(new Date()));
  const hasFocusedHome = useRef(false);
  const carouselTransitioning = useRef(false);
  const carouselMotionToken = useRef(0);
  const carouselGestureOrigin = useRef(0);
  const carouselProgress = useSharedValue(0);
  const categoryOffsets = useRef<Record<number, number>>({});
  const categoryQueries = useQueries({
    queries: MOVIE_CATEGORIES.map((category, index) => ({
      queryKey: ['moviehub', 'homepage-category', category.slug],
      queryFn: () => getMovies(category.slug, 1, 14),
      enabled: index < activeCategoryCount,
      staleTime: 300_000,
      retry: 1,
    })),
  });
  const recentHistory = useMemo(() => watchHistory.slice(0, 3), [watchHistory]);
  const recentGenreSlugs = useMemo(
    () => recentHistory.map(({ movie }) => getMovieGenreSlugs(movie)),
    [recentHistory],
  );
  const recentSearchTerms = useMemo(
    () => getRecommendationSearchTerms(searchHistory),
    [searchHistory],
  );
  const recommendationGenreSlugs = useMemo(
    () => [...new Set([
      ...preferences.preferredGenres.slice(0, 3),
      ...recentGenreSlugs.map((slugs) => slugs[0]).filter(Boolean),
    ])].filter((slug) => GENRES.some((genre) => genre.slug === slug)),
    [preferences.preferredGenres, recentGenreSlugs],
  );
  const recommendationGenreQueries = useQueries({
    queries: recommendationGenreSlugs.map((slug) => {
      const genre = GENRES.find((item) => item.slug === slug);
      return {
        queryKey: ['moviehub', 'personalized-genre', slug],
        queryFn: () => findMovies(genre?.query || slug, 1, 10),
        enabled: !!genre && isReady && watchHistoryReady && searchHistoryReady,
        staleTime: 300_000,
        refetchOnReconnect: true,
        refetchOnMount: 'always' as const,
        retry: 1,
      };
    }),
  });
  const searchRecommendationQueries = useQueries({
    queries: recentSearchTerms.map((term) => ({
      queryKey: ['moviehub', 'personalized-search', searchQueryKey(term)],
      queryFn: () => findMovies(term, 1, 12),
      enabled: isReady && watchHistoryReady && searchHistoryReady,
      staleTime: 300_000,
      refetchOnReconnect: true,
      refetchOnMount: 'always' as const,
      retry: 1,
    })),
  });
  const searchRecommendedMovies = useMemo(
    () => rankRecentSearchMovies(searchRecommendationQueries.map((query) => query.data || [])),
    [searchRecommendationQueries],
  );

  const heroSlides = useMemo(() => {
    const seen = new Set<string>();
    return categoryQueries.flatMap((query) => query.data || [])
      .filter((movie) => {
        const id = String(movie.subjectId);
        if (preferences.parentalControlsEnabled && isAdultContent(movie)) return false;
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      })
      .slice(0, 8);
  }, [categoryQueries, preferences.parentalControlsEnabled]);
  const carouselIndex = heroSlides.length
    ? ((carouselPosition % heroSlides.length) + heroSlides.length) % heroSlides.length
    : 0;
  const hero = heroSlides.length ? heroSlides[carouselIndex] : undefined;
  const recommendationRowsByGenre = useMemo(() => new Map(
    recommendationGenreSlugs.map((slug, index) => [
      slug,
      recommendationGenreQueries[index]?.data || [],
    ]),
  ), [recommendationGenreQueries, recommendationGenreSlugs]);
  const watchedIds = useMemo(
    () => new Set(watchHistory.map((item) => String(item.movie.subjectId))),
    [watchHistory],
  );
  const hiddenIds = useMemo(
    () => new Set(hiddenRecommendations.map((movie) => String(movie.subjectId))),
    [hiddenRecommendations],
  );
  const becauseYouWatched = useMemo(() => recentHistory.map((item, index) => {
    const genreSlugs = recentGenreSlugs[index] || [];
    const items = filterPersonalizedMovies(
      genreSlugs.flatMap((slug) => recommendationRowsByGenre.get(slug) || []),
      {
        watchedIds,
        hiddenIds,
        parentalControlsEnabled: preferences.parentalControlsEnabled,
        isAdultContent,
      },
    ).slice(0, 10);
    return { title: item.movie.title, items };
  }).filter((row) => row.items.length > 0), [
    preferences.parentalControlsEnabled,
    recentGenreSlugs,
    recentHistory,
    recommendationRowsByGenre,
    hiddenIds,
    watchedIds,
  ]);
  const youMayLike = useMemo(() => {
    return filterPersonalizedMovies([
      ...searchRecommendedMovies,
      ...recommendationGenreQueries.flatMap((query) => query.data || []),
    ], {
      watchedIds,
      hiddenIds,
      parentalControlsEnabled: preferences.parentalControlsEnabled,
      isAdultContent,
    })
      .slice(0, 12);
  }, [hiddenIds, preferences.parentalControlsEnabled, recommendationGenreQueries, searchRecommendedMovies, watchedIds]);
  const dailyCandidates = useMemo(() => filterPersonalizedMovies([
    ...youMayLike,
    ...(categoryQueries[0]?.data || []),
  ], {
    watchedIds,
    hiddenIds,
    parentalControlsEnabled: preferences.parentalControlsEnabled,
    isAdultContent,
  }), [
    categoryQueries,
    hiddenIds,
    preferences.parentalControlsEnabled,
    youMayLike,
    watchedIds,
  ]);
  const dailyPick = useMemo(
    () => selectDailyMovie(dailyCandidates, recommendationDay, new Set([...watchedIds, ...hiddenIds])),
    [dailyCandidates, hiddenIds, recommendationDay, watchedIds],
  );
  const personalizedLoading = !watchHistoryReady || !searchHistoryReady || !hiddenRecommendationsReady || !isReady
    || recommendationGenreQueries.some((query) => query.isFetching)
    || searchRecommendationQueries.some((query) => query.isFetching)
    || !!categoryQueries[0]?.isFetching;
  const personalizedProviderFailed = recommendationGenreQueries.some((query) => query.isError)
    || searchRecommendationQueries.some((query) => query.isError)
    || categoryQueries[0]?.isError === true;

  useEffect(() => {
    if (!isReady || !preferences.dailyRecommendationNotifications || personalizedLoading) return;
    void syncDailyRecommendationNotification(dailyCandidates, true).catch(() => undefined);
  }, [dailyCandidates, isReady, personalizedLoading, preferences.dailyRecommendationNotifications]);

  const refreshPersonalizedData = useCallback(() => {
    setRecommendationDay(getLocalDayKey(new Date()));
    void queryClient.refetchQueries({ queryKey: ['moviehub'], type: 'active' });
  }, [queryClient]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const scheduleNextDayCheck = () => {
      const now = new Date();
      const nextDay = new Date(now);
      nextDay.setHours(24, 0, 0, 250);
      timer = setTimeout(() => {
        refreshPersonalizedData();
        scheduleNextDayCheck();
      }, Math.max(1000, nextDay.getTime() - now.getTime()));
    };
    scheduleNextDayCheck();
    return () => clearTimeout(timer);
  }, [refreshPersonalizedData]);

  useFocusEffect(useCallback(() => {
    if (hasFocusedHome.current) refreshPersonalizedData();
    hasFocusedHome.current = true;

    let wasOnline: boolean | undefined;
    void Network.getNetworkStateAsync().then((state) => {
      wasOnline = state.isConnected === true || state.isInternetReachable === true;
    }).catch(() => undefined);
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refreshPersonalizedData();
    });
    const networkSubscription = Network.addNetworkStateListener((state) => {
      const isOnline = state.isConnected === true || state.isInternetReachable === true;
      if (isOnline && wasOnline === false) refreshPersonalizedData();
      wasOnline = isOnline;
    });

    return () => {
      appStateSubscription.remove();
      networkSubscription.remove();
    };
  }, [refreshPersonalizedData]));

  const unlockCarousel = useCallback((token: number) => {
    if (carouselMotionToken.current === token) carouselTransitioning.current = false;
  }, []);
  const settleCarouselCard = useCallback((nextIndex: number, token: number) => {
    if (carouselMotionToken.current !== token) return;
    setCarouselPosition(nextIndex);
    carouselTransitioning.current = false;
  }, []);
  const swipeStride = Math.max(220, screenWidth * 0.62);
  const animateCarouselTo = useCallback((targetPosition: number, velocity = 0) => {
    const token = ++carouselMotionToken.current;
    carouselTransitioning.current = true;
    carouselProgress.value = withSpring(
      targetPosition,
      { damping: 16, stiffness: 118, mass: 0.68, velocity },
      (finished) => {
        if (finished) runOnJS(settleCarouselCard)(targetPosition, token);
        else runOnJS(unlockCarousel)(token);
      },
    );
  }, [carouselProgress, settleCarouselCard, unlockCarousel]);
  const rollCarouselWithMomentum = useCallback((velocity: number) => {
    const token = ++carouselMotionToken.current;
    const origin = carouselGestureOrigin.current;
    carouselTransitioning.current = true;
    carouselProgress.value = withDecay(
      {
        velocity,
        deceleration: 0.985,
        clamp: [origin - CAROUSEL_MAX_FLING_CARDS, origin + CAROUSEL_MAX_FLING_CARDS],
      },
      (finished) => {
        if (!finished) {
          runOnJS(unlockCarousel)(token);
          return;
        }
        const targetPosition = Math.round(carouselProgress.value);
        carouselProgress.value = withSpring(
          targetPosition,
          { damping: 16, stiffness: 118, mass: 0.68 },
          (settled) => {
            if (settled) runOnJS(settleCarouselCard)(targetPosition, token);
            else runOnJS(unlockCarousel)(token);
          },
        );
      },
    );
  }, [carouselProgress, settleCarouselCard, unlockCarousel]);
  const navigateCarousel = useCallback((direction: number) => {
    const length = heroSlides.length;
    if (length < 2 || carouselTransitioning.current) return;
    const step = direction >= 0 ? 1 : -1;
    const nextPosition = carouselPosition + step;
    animateCarouselTo(nextPosition, step * 1.8);
  }, [animateCarouselTo, carouselPosition, heroSlides.length]);
  const carouselPanResponder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => false,
    onMoveShouldSetPanResponder: (_event, gesture) => (
      Math.abs(gesture.dx) > 18 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2
    ),
    onMoveShouldSetPanResponderCapture: (_event, gesture) => (
      Math.abs(gesture.dx) > 18 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.2
    ),
    onPanResponderGrant: () => {
      carouselMotionToken.current += 1;
      carouselTransitioning.current = true;
      carouselGestureOrigin.current = carouselProgress.value;
    },
    onPanResponderMove: (_event, gesture) => {
      if (!carouselTransitioning.current) return;
      carouselProgress.value = carouselGestureOrigin.current - gesture.dx / swipeStride;
    },
    onPanResponderRelease: (_event, gesture) => {
      if (!carouselTransitioning.current) return;
      rollCarouselWithMomentum(-gesture.vx * 1000 / swipeStride);
    },
    onPanResponderTerminate: () => {
      if (!carouselTransitioning.current) return;
      animateCarouselTo(Math.round(carouselGestureOrigin.current));
    },
    onPanResponderTerminationRequest: () => true,
  }), [animateCarouselTo, carouselProgress, rollCarouselWithMomentum, screenWidth, swipeStride]);

  useEffect(() => {
    if (heroSlides.length < 2) return undefined;
    const timer = setTimeout(() => navigateCarousel(1), 4000);
    return () => clearTimeout(timer);
  }, [carouselIndex, heroSlides.length, navigateCarousel]);

  const loadVisibleCategories = (event: any) => {
    const { contentOffset, layoutMeasurement } = event.nativeEvent;
    const near = contentOffset.y + layoutMeasurement.height * 1.35;
    const nextIndex = Object.entries(categoryOffsets.current)
      .map(([index, top]) => [Number(index), top] as const)
      .filter(([index, top]) => index >= activeCategoryCount && top <= near)
      .map(([index]) => index)
      .sort((a, b) => a - b)[0];
    if (nextIndex !== undefined) {
      setActiveCategoryCount((count) => Math.max(count, Math.min(MOVIE_CATEGORIES.length, nextIndex + 3)));
    }
  };
  const homeCategoryItems = (index: number): Movie[] => {
    return (categoryQueries[index]?.data || []).filter((movie) => (
      !preferences.parentalControlsEnabled || !isAdultContent(movie)
    ));
  };
  const loadingCatalog = categoryQueries.slice(0, activeCategoryCount).some((query) => query.isFetching);
  const activeQueries = categoryQueries.slice(0, activeCategoryCount);
  const catalogRequestFailed = activeQueries.some((query) => query.isError);
  const refreshCatalog = useCallback(async () => {
    setRefreshingHome(true);
    try {
      const visibleQueries = [
        ...categoryQueries.slice(0, activeCategoryCount),
        ...recommendationGenreQueries,
      ];
      setRecommendationDay(getLocalDayKey(new Date()));
      await Promise.all(visibleQueries.map((query) => query.refetch()));
    } finally {
      setRefreshingHome(false);
    }
  }, [activeCategoryCount, categoryQueries, recommendationGenreQueries]);
  const openMovie = (movie: Movie) =>
    router.push({ pathname: '/movie', params: { id: String(movie.subjectId), detailPath: String(movie.detailPath || '') } });
  const openGenre = (slug: string) =>
    router.push({ pathname: '/(tabs)/discover', params: { genre: slug } } as any);
  const openCategory = (slug: string) =>
    router.push({ pathname: '/(tabs)/discover', params: { slug } } as any);
  const tourSteps = [
    {
      target: 'discover',
      icon: 'compass-outline' as const,
      title: 'Explore the catalogue',
      description: 'Browse films and series by genre, collection and mood in Explore.',
    },
    {
      target: 'sports',
      icon: 'trophy-outline' as const,
      title: 'Catch live sports',
      description: 'Find live sports coverage and replays in Sports.',
    },
    {
      target: 'more',
      icon: 'ellipsis-horizontal-circle-outline' as const,
      title: 'More, one tap away',
      description: 'Open More for downloads, search and videos on this device. Pluto TV is your live-channel destination.',
    },
    {
      target: 'me',
      icon: 'person-circle-outline' as const,
      title: 'Make Moviehub yours',
      description: 'Manage preferences, parental controls and download settings in Me.',
    },
  ];
  const tourTarget = tourSteps[tourStep]?.target ?? tourSteps[0].target;
  const targetFrame = tourAnchors.get(tourTarget);
  const showFirstRunTour = tourOpen && !!targetFrame;
  const finishTour = () => {
    setTourOpen(false);
    setAppTourComplete(true);
  };

  useEffect(() => {
    if (isReady && preferences.onboardingComplete && !preferences.appTourComplete) {
      setTourOpen(true);
    }
  }, [isReady, preferences.appTourComplete, preferences.onboardingComplete]);

  useEffect(() => {
    setTourCardLayout({ width: 0, height: 0 });
  }, [tourStep]);

  useEffect(() => {
    setTourAnchors(getTourAnchors());
    return subscribeToTourAnchors((route, frame) => {
      setTourAnchors((current) => {
        const next = new Map(current);
        next.set(route, frame);
        return next;
      });
    });
  }, []);

  const reopenTour = () => {
    setTourStep(0);
    setTourOpen(true);
  };
  const holePadding = 7;
  const holeLeft = Math.max(0, (targetFrame?.x ?? 0) - holePadding);
  const holeTop = Math.max(0, (targetFrame?.y ?? 0) - holePadding);
  const holeWidth = (targetFrame?.width ?? 0) + holePadding * 2;
  const holeHeight = (targetFrame?.height ?? 0) + holePadding * 2;
  const holeRight = Math.min(screenWidth, holeLeft + holeWidth);
  const holeBottom = Math.min(screenHeight, holeTop + holeHeight);
  const tourCardWidth = Math.max(0, Math.min(400, screenWidth - 32));
  const tourCardLeft = Math.max(16, Math.min(
    (targetFrame?.x ?? screenWidth / 2) + (targetFrame?.width ?? 0) / 2 - tourCardLayout.width / 2,
    screenWidth - tourCardWidth - 16,
  ));
  const safeTop = insets.top + 12;
  const safeBottom = screenHeight - insets.bottom - 12;
  const aboveTop = holeTop - tourCardLayout.height - 16;
  const belowTop = holeBottom + 16;
  const cardFitsAbove = aboveTop >= safeTop;
  const cardFitsBelow = belowTop + tourCardLayout.height <= safeBottom;
  const tourCardAbove = cardFitsAbove || !cardFitsBelow;
  const tourCardTop = tourCardAbove
    ? Math.max(safeTop, aboveTop)
    : Math.min(belowTop, safeBottom - tourCardLayout.height);

  return (
    <>
      <ScrollView
        style={{ flex: 1, backgroundColor: colors.background }}
        refreshControl={
          <RefreshControl
            refreshing={refreshingHome}
            onRefresh={() => void refreshCatalog()}
            tintColor={colors.primary}
            title="Checking for fresh picks"
            titleColor={colors.mutedForeground}
            progressBackgroundColor={colors.card}
            colors={[colors.primary, colors.foreground]}
            progressViewOffset={insets.top + 12}
          />
        }
        contentContainerStyle={{ paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
        onScroll={loadVisibleCategories}
        scrollEventThrottle={240}
      >
      <View
        style={{
          paddingTop: insets.top + 10,
          paddingHorizontal: 20,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 16,
        }}
      >
        <View>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_800ExtraBold', fontSize: 24 }}>
            Nãbēēs
          </Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 10, letterSpacing: 2.4, marginTop: -3 }}>
            MOVIEHUB
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {[
            { icon: 'search-outline', label: 'Search', path: '/search' },
            { icon: 'bookmark-outline', label: 'Library', path: '/(tabs)/library' },
          ].map((item) => (
            <Pressable
              key={item.label}
              onPress={() => router.push(item.path as any)}
              accessibilityLabel={item.label}
              style={{
                width: 42,
                height: 42,
                borderRadius: 22,
                backgroundColor: colors.card,
                borderWidth: 1,
                borderColor: colors.border,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name={item.icon as any} color={colors.foreground} size={19} />
            </Pressable>
          ))}
          <Pressable
            onPress={reopenTour}
            accessibilityRole="button"
            accessibilityLabel="Open the quick tour"
            testID="open-quick-tour"
            style={{
              width: 42,
              height: 42,
              borderRadius: 22,
              backgroundColor: colors.card,
              borderWidth: 1,
              borderColor: colors.border,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="help-circle-outline" color={colors.foreground} size={19} />
          </Pressable>
        </View>
      </View>

      {refreshingHome ? (
        <Animated.View
          entering={FadeInDown.duration(240)}
          exiting={FadeOutUp.duration(180)}
          accessibilityLiveRegion="polite"
          style={{
            marginHorizontal: 16,
            marginBottom: 10,
            paddingHorizontal: 13,
            paddingVertical: 11,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: 'rgba(255,255,255,.12)',
            backgroundColor: 'rgba(255,255,255,.045)',
            flexDirection: 'row',
            alignItems: 'center',
            gap: 11,
          }}
        >
          <NabeesOrbitMark size={30} />
          <View style={{ flex: 1 }}>
            <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>
              Refreshing your picks
            </Text>
            <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_400Regular', fontSize: 10, marginTop: 2 }}>
              Checking for new movies and series
            </Text>
          </View>
          <Ionicons name="sparkles-outline" size={17} color={colors.primary} />
        </Animated.View>
      ) : null}

      {!heroSlides.length && loadingCatalog ? (
        <View style={{ height: 185, marginHorizontal: 14, borderRadius: 24, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, padding: 20, justifyContent: 'flex-end', overflow: 'hidden' }}>
          <View style={{ width: 104, height: 8, backgroundColor: colors.secondary, borderRadius: 8, marginBottom: 12 }} />
          <View style={{ width: '76%', height: 22, backgroundColor: colors.secondary, borderRadius: 8, marginBottom: 9 }} />
          <View style={{ width: '58%', height: 11, backgroundColor: colors.secondary, borderRadius: 8 }} />
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_500Medium', marginTop: 13 }}>Finding your next watch…</Text>
          <Pressable
            onPress={() => void refreshCatalog()}
            accessibilityRole="button"
            accessibilityLabel="Retry loading featured titles"
            testID="retry-featured-catalog"
            style={{ alignSelf: 'flex-start', marginTop: 10, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 14, backgroundColor: colors.secondary }}
          >
            <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 11 }}>Try again</Text>
          </Pressable>
        </View>
      ) : null}

      {!heroSlides.length && !loadingCatalog ? (
        <Problem
          message={catalogRequestFailed
            ? 'The movie catalog could not be reached. Check your connection and try again.'
            : 'No featured titles are available right now. Try again shortly.'}
          retry={() => void refreshCatalog()}
        />
      ) : null}

      {hero && (
        <View style={{ marginTop: 2, marginBottom: 5 }}>
          <View
            {...carouselPanResponder.panHandlers}
            accessibilityLabel="Featured titles. Swipe left or right to rotate."
            style={{ height: 390, marginHorizontal: 14, overflow: 'hidden', position: 'relative' }}
          >
            {(heroSlides.length > 1
              ? Array.from({ length: CAROUSEL_CARD_BUFFER * 2 + 1 }, (_, index) => index - CAROUSEL_CARD_BUFFER)
              : [0]
            ).map((offset) => {
              const virtualPosition = carouselPosition + offset;
              const index = ((virtualPosition % heroSlides.length) + heroSlides.length) % heroSlides.length;
              const movie = heroSlides[index];
              return (
                <FeaturedOrbitCard
                  key={virtualPosition}
                  movie={movie}
                  offset={offset}
                  virtualPosition={virtualPosition}
                  progress={carouselProgress}
                  screenWidth={screenWidth}
                  colors={colors}
                  isActive={offset === 0}
                  onPress={() => navigateCarousel(offset < 0 ? -1 : 1)}
                  onExplore={() => openMovie(movie)}
                />
              );
            })}
          </View>

          <View accessibilityRole="progressbar" accessibilityValue={{ now: (carouselIndex % heroSlides.length) + 1, min: 1, max: heroSlides.length }} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 3 }}>
            {heroSlides.map((slide, index) => (
              <View
                key={String(slide.subjectId)}
                style={{
                  width: index === carouselIndex % heroSlides.length ? 22 : 5,
                  height: 5,
                  borderRadius: 4,
                  backgroundColor: index === carouselIndex % heroSlides.length ? colors.primary : colors.mutedForeground,
                }}
              />
            ))}
            <Text style={{ marginLeft: 6, color: colors.mutedForeground, fontSize: 9, letterSpacing: 1.4, fontFamily: 'Outfit_600SemiBold' }}>
              {String((carouselIndex % heroSlides.length) + 1).padStart(2, '0')} / {String(heroSlides.length).padStart(2, '0')}
            </Text>
          </View>
        </View>
      )}

      <Animated.View entering={FadeInDown.delay(100).duration(480)}>
        <View style={{ paddingHorizontal: 20, marginTop: 24, marginBottom: 10 }}>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 19 }}>
            Your channels
          </Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 12, marginTop: 3 }}>
            Jump straight into what you want to watch.
          </Text>
        </View>
        <View style={{ flexDirection: 'row', gap: 9, paddingHorizontal: 16 }}>
          {[
            { icon: 'football-outline', label: 'Sports', path: '/(tabs)/sports' },
            { icon: 'planet-outline', label: 'Pluto TV', path: '/(tabs)/pluto' },
          ].map((item) => (
            <Pressable
              key={item.label}
              onPress={() => router.push(item.path as any)}
              style={{
                flex: 1,
                alignItems: 'center',
                gap: 7,
                borderRadius: 16,
                paddingVertical: 13,
                backgroundColor: colors.card,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <Ionicons name={item.icon as any} size={20} color={colors.primary} />
              <Text style={{ color: colors.foreground, fontSize: 11, fontFamily: 'Outfit_600SemiBold' }}>
                {item.label}
              </Text>
            </Pressable>
          ))}
        </View>
      </Animated.View>

      <PersonalizedRails
        becauseYouWatched={becauseYouWatched}
        youMayLike={youMayLike}
        dailyPick={dailyPick}
        hiddenCount={hiddenRecommendations.length}
        loading={personalizedLoading}
        providerFailed={personalizedProviderFailed}
        hasPersonalSignals={watchHistory.length > 0 || recommendationGenreSlugs.length > 0}
        onMovie={openMovie}
        onHide={hide}
        onChooseGenres={() => router.push('/(tabs)/me' as any)}
        onRetry={() => void refreshCatalog()}
      />

      <View style={{ marginTop: 25 }}>
        <View style={{ paddingHorizontal: 20, marginBottom: 12 }}>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 19 }}>
            Explore by genre
          </Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 18, gap: 9 }}>
          {GENRES.map((genre) => (
            <Pressable
              key={genre.slug}
              onPress={() => openGenre(genre.slug)}
              style={{
                paddingHorizontal: 15,
                paddingVertical: 10,
                borderRadius: 20,
                backgroundColor: colors.card,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <Text style={{ color: colors.foreground, fontSize: 12, fontFamily: 'Outfit_600SemiBold' }}>
                {genre.label}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      <View style={{ marginTop: 23 }}>
        <View style={{ paddingHorizontal: 20, marginBottom: 12, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Ionicons name="sparkles-outline" color={colors.primary} size={18} />
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 19 }}>
            Browse collections
          </Text>
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 18, gap: 8 }}>
          {MOVIE_CATEGORIES.map((category) => (
            <Pressable
              key={category.slug}
              onPress={() => openCategory(category.slug)}
              style={{
                borderRadius: 20,
                paddingHorizontal: 13,
                paddingVertical: 9,
                backgroundColor: 'rgba(255,255,255,.045)',
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <Text style={{ color: colors.mutedForeground, fontSize: 11, fontFamily: 'Outfit_500Medium' }}>
                {category.title}
              </Text>
            </Pressable>
          ))}
        </ScrollView>
      </View>

      {MOVIE_CATEGORIES.map((category, index) => {
        const items = homeCategoryItems(index);
        if (!categoryQueries[index]?.isError && !categoryQueries[index]?.data) {
          return (
            <View key={category.slug} onLayout={(event) => { categoryOffsets.current[index] = event.nativeEvent.layout.y; }}>
              <RailSkeleton title={category.title} />
            </View>
          );
        }
        if (!items.length) return null;
        return (
          <View key={category.slug} onLayout={(event) => { categoryOffsets.current[index] = event.nativeEvent.layout.y; }}>
            <Rail
              title={category.title}
              items={items.slice(0, 10)}
              onMovie={openMovie}
              action={() => openCategory(category.slug)}
              actionAccessibilityLabel={`View more ${category.title} movies`}
              actionTestID={`home-category-view-more-${category.slug}`}
            />
          </View>
        );
      })}
      </ScrollView>
      <Modal
        visible={showFirstRunTour}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={finishTour}
      >
        {targetFrame ? (
          <View style={{ flex: 1 }} accessibilityViewIsModal>
            <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: holeTop, backgroundColor: 'rgba(0,0,0,.78)' }} />
            <View pointerEvents="none" style={{ position: 'absolute', top: holeTop, left: 0, width: holeLeft, height: holeBottom - holeTop, backgroundColor: 'rgba(0,0,0,.78)' }} />
            <View pointerEvents="none" style={{ position: 'absolute', top: holeTop, left: holeRight, right: 0, height: holeBottom - holeTop, backgroundColor: 'rgba(0,0,0,.78)' }} />
            <View pointerEvents="none" style={{ position: 'absolute', top: holeBottom, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,.78)' }} />
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: holeLeft,
                top: holeTop,
                width: holeRight - holeLeft,
                height: holeBottom - holeTop,
                borderRadius: 20,
                borderWidth: 2,
                borderColor: colors.primary,
                backgroundColor: 'rgba(255,255,255,.035)',
              }}
            />
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                top: tourCardAbove ? tourCardTop + tourCardLayout.height + 7 : holeBottom + 7,
                left: (targetFrame.x + targetFrame.width / 2) - 1,
                height: Math.max(0, tourCardAbove
                  ? holeTop - (tourCardTop + tourCardLayout.height + 7)
                  : tourCardTop - (holeBottom + 7)),
                width: 2,
                backgroundColor: 'rgba(255,255,255,.72)',
              }}
            />
            <Animated.View
              key={`tour-${tourStep}`}
              entering={FadeInDown.duration(250)}
              style={{
                position: 'absolute',
                left: tourCardLeft,
                top: tourCardTop,
                width: tourCardWidth,
                opacity: tourCardLayout.height > 0 ? 1 : 0,
                padding: 17,
                borderRadius: 23,
                backgroundColor: 'rgba(24,24,27,.98)',
                borderWidth: 1,
                borderColor: 'rgba(255,255,255,.2)',
                shadowColor: '#000',
                shadowOpacity: 0.32,
                shadowRadius: 18,
                elevation: 15,
              }}
              onLayout={(event) => {
                const { width, height } = event.nativeEvent.layout;
                setTourCardLayout((current) => current.width === width && current.height === height
                  ? current
                  : { width, height });
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <View style={{ width: 6, height: 6, borderRadius: 4, backgroundColor: colors.primary }} />
                  <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 1.3 }}>
                    QUICK TOUR · {tourStep + 1} OF {tourSteps.length}
                  </Text>
                </View>
                <Pressable
                  onPress={finishTour}
                  accessibilityRole="button"
                  accessibilityLabel="Skip the quick tour"
                  testID="tour-skip"
                  hitSlop={8}
                  style={{ minHeight: 36, minWidth: 46, alignItems: 'center', justifyContent: 'center' }}
                >
                  <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>Skip</Text>
                </Pressable>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 11, marginTop: 8 }}>
                <View style={{ width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(228,17,17,.14)' }}>
                  <Ionicons name={tourSteps[tourStep].icon} size={22} color={colors.primary} />
                </View>
                <View style={{ flex: 1, paddingTop: 1 }}>
                  <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 16 }}>
                    {tourSteps[tourStep].title}
                  </Text>
                  <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_400Regular', fontSize: 11, lineHeight: 16, marginTop: 4 }}>
                    {tourSteps[tourStep].description}
                  </Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 13 }}>
                {tourStep > 0 ? (
                  <Pressable
                    onPress={() => setTourStep((current) => Math.max(0, current - 1))}
                    accessibilityRole="button"
                    accessibilityLabel="Go back one quick tour step"
                    testID="tour-back"
                    style={({ pressed }) => ({ minHeight: 44, minWidth: 78, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: 14, borderWidth: 1, borderColor: colors.border, opacity: pressed ? 0.72 : 1 })}
                  >
                    <Ionicons name="arrow-back" size={14} color={colors.foreground} />
                    <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 11 }}>Back</Text>
                  </Pressable>
                ) : <View />}
                <Pressable
                  onPress={() => tourStep < tourSteps.length - 1 ? setTourStep((current) => current + 1) : finishTour()}
                  accessibilityRole="button"
                  accessibilityLabel={tourStep === tourSteps.length - 1 ? 'Finish the quick tour' : 'Show the next quick tour tip'}
                  testID={tourStep === tourSteps.length - 1 ? 'tour-finish' : 'tour-next'}
                  style={({ pressed }) => ({ minHeight: 44, minWidth: 106, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 13, borderRadius: 15, backgroundColor: colors.primary, opacity: pressed ? 0.8 : 1 })}
                >
                  <Text style={{ color: colors.primaryForeground, fontFamily: 'Outfit_700Bold', fontSize: 12 }}>
                    {tourStep === tourSteps.length - 1 ? 'Finish' : 'Next'}
                  </Text>
                  <Ionicons name={tourStep === tourSteps.length - 1 ? 'checkmark' : 'arrow-forward'} size={15} color={colors.primaryForeground} />
                </Pressable>
              </View>
            </Animated.View>
          </View>
        ) : null}
      </Modal>
    </>
  );
}
