import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect, useRouter } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import { userSafeErrorMessage } from '@/lib/userErrors';
import { useSportsMatchAlerts } from '@/lib/SportsMatchAlerts';
import {
  formatMatchTime,
  formatLocalDate,
  getMatchState,
  getMatches,
  getLiveMatches,
  getLocalDateKey,
  addLocalDateDays,
  getSportsHighlights,
  Match,
  MatchState,
  SportsHighlight,
  SportsLeague,
  SportCategory,
  SportsStream,
} from '@/lib/sports';
import SportsMatchDetailsModal from '@/components/sports/SportsMatchDetailsModal';
import MatchAlertButton from '@/components/sports/MatchAlertButton';

type MatchFilter = 'all' | MatchState;

function sportLabel(sport: string, categories: SportCategory[]): string {
  return categories.find((category) => category.slug === sport)?.name
    || (sport === 'football' ? 'Football' : sport.replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()));
}

function matchClock(match: Match): string {
  const state = getMatchState(match);
  if (state === 'live') return match.gameTime || match.shortStatus || 'Live';
  if (state === 'upcoming') return formatMatchTime(match.startTime);
  return match.shortStatus || match.status || 'Final';
}

function initials(value: string): string {
  return value.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

function formatDuration(value: number): string {
  if (!value) return 'Replay';
  const minutes = Math.floor(value / 60);
  const seconds = value % 60;
  return minutes ? `${minutes}m ${seconds ? `${seconds}s` : ''}`.trim() : `${seconds}s`;
}

function TeamMark({
  team,
  size = 38,
}: {
  team: Match['home'];
  size?: number;
}) {
  const colors = useColors();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: Math.max(10, size * 0.3),
        backgroundColor: team.color || colors.secondary,
        borderWidth: 1,
        borderColor: colors.border,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {team.logo ? (
        <Image source={{ uri: team.logo }} contentFit="contain" cachePolicy="disk" transition={160} style={{ width: size * 0.76, height: size * 0.76 }} />
      ) : (
        <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: size * 0.28 }}>{initials(team.name)}</Text>
      )}
    </View>
  );
}

function MatchRow({
  match,
  index,
  categories,
  apiAvailable,
  onPress,
}: {
  match: Match;
  index: number;
  categories: SportCategory[];
  apiAvailable: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  const state = getMatchState(match);
  const isLive = state === 'live';
  const isUpcoming = state === 'upcoming';
  return (
    <Animated.View entering={FadeInDown.delay(Math.min(index, 6) * 35).duration(300)}>
      <View style={[styles.matchCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <Pressable
          onPress={onPress}
          accessibilityRole="button"
          accessibilityLabel={`Open ${match.home.name} versus ${match.away.name} match details`}
          style={({ pressed }) => [styles.matchCardBody, { opacity: pressed ? 0.82 : 1 }]}
        >
          <View style={styles.matchCardTop}>
            <View style={styles.leagueBlock}>
              <Text style={[styles.sportEyebrow, { color: colors.mutedForeground }]} numberOfLines={1}>
                {sportLabel(match.type, categories)}
              </Text>
              <Text style={[styles.leagueName, { color: colors.foreground }]} numberOfLines={1}>
                {match.competition}
              </Text>
            </View>
            <View style={[styles.statePill, { backgroundColor: isLive ? 'rgba(228,17,17,.13)' : colors.secondary }]}>
              {isLive ? <View style={[styles.liveDot, { backgroundColor: colors.primary }]} /> : null}
              <Text style={[styles.stateLabel, { color: isLive ? colors.primary : colors.mutedForeground }]}>
                {isLive ? 'LIVE' : isUpcoming ? 'UPCOMING' : 'RESULT'}
              </Text>
            </View>
          </View>

          <View style={styles.teamsRow}>
            <View style={styles.team}>
              <TeamMark team={match.home} />
              <Text style={[styles.teamName, { color: colors.foreground }]} numberOfLines={2}>{match.home.name}</Text>
            </View>
            <View style={styles.centerScore}>
              {isUpcoming ? (
                <Text style={[styles.vsText, { color: colors.mutedForeground }]}>VS</Text>
              ) : (
                <Text style={[styles.scoreText, { color: colors.foreground }]}>{match.score?.display || `${match.score?.home ?? '—'} — ${match.score?.away ?? '—'}`}</Text>
              )}
              <Text style={[styles.clockText, { color: isLive ? colors.primary : colors.mutedForeground }]} numberOfLines={1}>
                {matchClock(match)}
              </Text>
            </View>
            <View style={styles.team}>
              <TeamMark team={match.away} />
              <Text style={[styles.teamName, { color: colors.foreground }]} numberOfLines={2}>{match.away.name}</Text>
            </View>
          </View>
        </Pressable>

        <View style={[styles.matchCardFooter, { borderTopColor: colors.border }]}>
          <Text style={[styles.roundText, { color: colors.mutedForeground }]} numberOfLines={1}>
            {match.roundName || sportLabel(match.type, categories)}
          </Text>
          <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Open match center" style={styles.detailsAction}>
            <Text style={[styles.detailsLabel, { color: colors.foreground }]}>Match center</Text>
            <Ionicons name="chevron-forward" size={14} color={colors.mutedForeground} />
          </Pressable>
          {isUpcoming ? <MatchAlertButton match={match} apiAvailable={apiAvailable} compact /> : null}
        </View>
      </View>
    </Animated.View>
  );
}

function HighlightCard({ item, onPress }: { item: SportsHighlight; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`Play highlight ${item.title}`}
      style={({ pressed }) => [
        styles.highlightCard,
        { backgroundColor: colors.card, borderColor: colors.border, opacity: pressed ? 0.86 : 1 },
      ]}
    >
      {item.imageUrl ? (
        <Image source={{ uri: item.imageUrl }} contentFit="cover" cachePolicy="disk" transition={160} style={styles.highlightImage} />
      ) : (
        <View style={[styles.highlightImage, styles.highlightImageFallback, { backgroundColor: colors.secondary }]}>
          <Ionicons name="play-circle-outline" size={22} color={colors.mutedForeground} />
        </View>
      )}
      <View style={styles.highlightText}>
        <Text style={[styles.highlightDuration, { color: colors.primary }]}>{formatDuration(item.duration)}</Text>
        <Text style={[styles.highlightTitle, { color: colors.foreground }]} numberOfLines={3}>{item.title}</Text>
        <Text style={[styles.highlightPlay, { color: colors.mutedForeground }]}>Play replay</Text>
      </View>
      <Ionicons name="play" size={14} color={colors.primary} />
    </Pressable>
  );
}

function SectionHeading({ eyebrow, title, trailing }: { eyebrow?: string; title: string; trailing?: string }) {
  const colors = useColors();
  return (
    <View style={styles.sectionHeading}>
      <View style={{ flex: 1 }}>
        {eyebrow ? <Text style={[styles.sectionEyebrow, { color: colors.mutedForeground }]}>{eyebrow}</Text> : null}
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{title}</Text>
      </View>
      {trailing ? <Text style={[styles.sectionTrailing, { color: colors.mutedForeground }]}>{trailing}</Text> : null}
    </View>
  );
}

export default function Sports() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [sportFilter, setSportFilter] = useState<string>('all');
  const [leagueFilter, setLeagueFilter] = useState<string>('all');
  const [matchFilter, setMatchFilter] = useState<MatchFilter>('all');
  const [selectedDate, setSelectedDate] = useState(() => getLocalDateKey());
  const [selectedMatch, setSelectedMatch] = useState<Match | null>(null);
  const { reconcileMatches } = useSportsMatchAlerts();
  const todayDate = getLocalDateKey();

  const matchesQuery = useQuery({
    queryKey: ['sports', 'matches', selectedDate],
    queryFn: ({ signal }) => getMatches(undefined, selectedDate, signal),
    staleTime: 20_000,
    refetchInterval: selectedDate === todayDate ? 30_000 : false,
    refetchOnMount: 'always',
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
  });
  const liveFeedEnabled = selectedDate === todayDate;
  const liveMatchesQuery = useQuery({
    queryKey: ['sports', 'live', todayDate],
    queryFn: ({ signal }) => getLiveMatches(signal),
    enabled: liveFeedEnabled,
    staleTime: 20_000,
    refetchInterval: liveFeedEnabled ? 30_000 : false,
    refetchOnMount: 'always',
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
  });
  const highlightsQuery = useQuery({
    queryKey: ['sports', 'highlights'],
    queryFn: ({ signal }) => getSportsHighlights(signal),
    staleTime: 5 * 60_000,
    refetchOnMount: 'always',
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
  });

  const allMatches = useMemo(() => {
    const unique = new Map<string, Match>();
    (matchesQuery.data || []).forEach((match) => unique.set(match.id, match));
    (liveMatchesQuery.data || []).forEach((match) => unique.set(match.id, match));
    return [...unique.values()];
  }, [matchesQuery.data, liveMatchesQuery.data]);
  const matchesLoading = allMatches.length === 0
    && (matchesQuery.isLoading || (liveFeedEnabled && liveMatchesQuery.isLoading));
  const matchesError = allMatches.length === 0
    && matchesQuery.isError
    && (!liveFeedEnabled || liveMatchesQuery.isError);
  const matchesErrorMessage = matchesQuery.error || liveMatchesQuery.error;
  const leagues: SportsLeague[] = useMemo(() => {
    const unique = new Map<string, SportsLeague>();
    allMatches.forEach((match) => {
      if (match.competitionId && match.competition && !unique.has(match.competitionId)) {
        unique.set(match.competitionId, { id: match.competitionId, name: match.competition });
      }
    });
    return [...unique.values()].sort((left, right) => left.name.localeCompare(right.name));
  }, [allMatches]);
  const categories: SportCategory[] = useMemo(() => {
    const uniqueSports = [...new Set(allMatches.map((match) => match.type).filter(Boolean))];
    return uniqueSports.map((slug) => ({
      id: slug,
      slug,
      name: slug.replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
    }));
  }, [allMatches]);
  const highlights = highlightsQuery.data || [];
  const hasLiveMatches = matchesQuery.isSuccess
    && !matchesQuery.isError
    && matchesQuery.fetchStatus === 'idle'
    && (!liveFeedEnabled || liveMatchesQuery.fetchStatus === 'idle');
  const matchesForSport = useMemo(
    () => allMatches.filter((match) =>
      (sportFilter === 'all' || match.type === sportFilter)
      && (leagueFilter === 'all' || match.competitionId === leagueFilter)),
    [allMatches, sportFilter, leagueFilter],
  );
  const counts = useMemo(() => ({
    live: matchesForSport.filter((match) => getMatchState(match) === 'live').length,
    upcoming: matchesForSport.filter((match) => getMatchState(match) === 'upcoming').length,
    completed: matchesForSport.filter((match) => getMatchState(match) === 'completed').length,
  }), [matchesForSport]);
  const sortedMatches = useMemo(() => [...matchesForSport].sort((left, right) => {
    const stateOrder: Record<MatchState, number> = { live: 0, upcoming: 1, completed: 2 };
    const stateDifference = stateOrder[getMatchState(left)] - stateOrder[getMatchState(right)];
    if (stateDifference) return stateDifference;
    const leftTime = Date.parse(left.startTime) || Number(left.startTime) || 0;
    const rightTime = Date.parse(right.startTime) || Number(right.startTime) || 0;
    return getMatchState(left) === 'completed' ? rightTime - leftTime : leftTime - rightTime;
  }), [matchesForSport]);
  const visibleMatches = useMemo(
    () => sortedMatches.filter((match) => matchFilter === 'all' || getMatchState(match) === matchFilter),
    [sortedMatches, matchFilter],
  );
  const featuredMatch = matchFilter === 'all' || matchFilter === 'live'
    ? sortedMatches.find((match) => getMatchState(match) === 'live') || null
    : null;

  const refresh = useCallback(() => {
    void Promise.all([
      matchesQuery.refetch(),
      ...(liveFeedEnabled ? [liveMatchesQuery.refetch()] : []),
      highlightsQuery.refetch(),
    ]);
  }, [highlightsQuery.refetch, liveFeedEnabled, liveMatchesQuery.refetch, matchesQuery.refetch]);
  const refreshing = matchesQuery.isRefetching || liveMatchesQuery.isRefetching || highlightsQuery.isRefetching;
  const hasFocusedOnce = useRef(false);

  useEffect(() => {
    if (hasLiveMatches && matchesQuery.data && !matchesQuery.isError) {
      void reconcileMatches(matchesQuery.data);
    }
  }, [hasLiveMatches, matchesQuery.data, matchesQuery.dataUpdatedAt, matchesQuery.isError, reconcileMatches]);

  const changeDate = (nextDate: string) => {
    setSelectedDate(nextDate);
    setSportFilter('all');
    setLeagueFilter('all');
    setMatchFilter('all');
  };

  useFocusEffect(useCallback(() => {
    if (hasFocusedOnce.current) refresh();
    hasFocusedOnce.current = true;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => subscription.remove();
  }, [refresh]));

  const openStream = (stream: SportsStream) => {
    if (!selectedMatch || !/^https?:\/\//i.test(stream.url)) return;
    const sourceList = selectedMatch ? [stream] : [];
    router.push({
      pathname: '/player',
      params: {
        title: `${selectedMatch.home.name} vs ${selectedMatch.away.name}`,
        url: stream.url,
        sources: JSON.stringify(sourceList.map((source) => ({
          id: source.id,
          title: source.title,
          url: source.url,
          playback: source.playback,
        }))),
        kind: stream.playback === 'embed' ? 'sports-embed' : 'sports',
        live: '1',
        sport: selectedMatch.type,
      },
    });
    setSelectedMatch(null);
  };

  const openHighlight = (item: SportsHighlight) => {
    router.push({
      pathname: '/player',
      params: {
        title: item.title,
        url: item.videoUrl,
        sources: JSON.stringify([{ id: item.id, title: item.title, url: item.videoUrl }]),
        kind: 'sports-replay',
        live: '0',
      },
    });
  };

  const listHeader = (
    <View>
      <View style={[styles.header, { paddingTop: insets.top + 14 }]}>
        <View style={styles.headerTop}>
          <View style={styles.brandMark}>
            <Ionicons name="radio-outline" size={16} color="#fff" />
          </View>
          <Text style={[styles.brandName, { color: colors.foreground }]}>MOVIEHUB</Text>
          <View style={[styles.headerDivider, { backgroundColor: colors.border }]} />
          <Text style={[styles.headerSection, { color: colors.mutedForeground }]}>SPORTS</Text>
        </View>
        <View style={styles.titleRow}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.headerEyebrow, { color: colors.primary }]}>LIVE SPORTS</Text>
            <Text style={[styles.title, { color: colors.foreground }]}>Matchday</Text>
            <Text style={[styles.subtitle, { color: colors.mutedForeground }]}>Follow every moment, across every sport.</Text>
          </View>
        </View>
        <View style={styles.dateNavigator}>
          <Pressable
            onPress={() => changeDate(addLocalDateDays(selectedDate, -1))}
            accessibilityRole="button"
            accessibilityLabel="Show previous date"
            style={[styles.dateArrow, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <Ionicons name="chevron-back" size={16} color={colors.foreground} />
          </Pressable>
          <View style={styles.dateLabelBlock}>
            <Text style={[styles.dateEyebrow, { color: colors.mutedForeground }]}>
              {selectedDate === todayDate ? 'TODAY · LOCAL DATE' : 'LOCAL DATE'}
            </Text>
            <Text style={[styles.dateLabel, { color: colors.foreground }]} numberOfLines={1}>
              {formatLocalDate(selectedDate)}
            </Text>
          </View>
          <Pressable
            onPress={() => changeDate(addLocalDateDays(selectedDate, 1))}
            accessibilityRole="button"
            accessibilityLabel="Show next date"
            style={[styles.dateArrow, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            <Ionicons name="chevron-forward" size={16} color={colors.foreground} />
          </Pressable>
          {selectedDate !== todayDate ? (
            <Pressable
              onPress={() => changeDate(todayDate)}
              accessibilityRole="button"
              style={[styles.todayButton, { backgroundColor: colors.secondary, borderColor: colors.border }]}
            >
              <Text style={[styles.todayText, { color: colors.foreground }]}>Today</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {featuredMatch ? (
        <Pressable
          onPress={() => setSelectedMatch(featuredMatch)}
          accessibilityRole="button"
          accessibilityLabel={`Open live match center for ${featuredMatch.home.name} versus ${featuredMatch.away.name}`}
          style={({ pressed }) => [styles.featuredCard, { opacity: pressed ? 0.9 : 1 }]}
        >
          <View style={styles.featuredGlow} />
          <View style={styles.featuredTop}>
            <View style={styles.liveBadge}>
              <View style={styles.liveDot} />
              <Text style={styles.liveBadgeText}>LIVE NOW</Text>
            </View>
            <Text style={styles.featuredSport} numberOfLines={1}>
              {sportLabel(featuredMatch.type, categories)} · {featuredMatch.competition}
            </Text>
          </View>
          <View style={styles.featuredTeams}>
            <View style={styles.featuredTeam}>
              <TeamMark team={featuredMatch.home} size={44} />
              <Text style={styles.featuredTeamName} numberOfLines={2}>{featuredMatch.home.name}</Text>
            </View>
            <View style={styles.featuredScoreBlock}>
              <Text style={styles.featuredScore}>
                {featuredMatch.score?.display || `${featuredMatch.score?.home ?? '—'} — ${featuredMatch.score?.away ?? '—'}`}
              </Text>
              <Text style={styles.featuredClock}>{featuredMatch.gameTime || featuredMatch.shortStatus || 'In progress'}</Text>
            </View>
            <View style={[styles.featuredTeam, { alignItems: 'flex-end' }]}>
              <TeamMark team={featuredMatch.away} size={44} />
              <Text style={[styles.featuredTeamName, { textAlign: 'right' }]} numberOfLines={2}>{featuredMatch.away.name}</Text>
            </View>
          </View>
          <View style={styles.featuredFooter}>
            <Text style={styles.featuredFooterText}>{featuredMatch.roundName || 'Live fixture'}</Text>
            <View style={styles.matchCenterButton}>
              <Text style={styles.matchCenterLabel}>Match center</Text>
              <Ionicons name="arrow-forward" size={14} color="#fff" />
            </View>
          </View>
        </Pressable>
      ) : null}

      <View style={styles.categoriesSection}>
        <SectionHeading eyebrow="PICK A SPORT" title="Sports" trailing={categories.length ? `${String(categories.length).padStart(2, '0')} categories` : undefined} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
          <Pressable
            onPress={() => { setSportFilter('all'); setLeagueFilter('all'); setMatchFilter('all'); }}
            style={[styles.categoryChip, { backgroundColor: sportFilter === 'all' ? colors.primary : colors.card, borderColor: sportFilter === 'all' ? colors.primary : colors.border }]}
          >
            <Text style={[styles.categoryLabel, { color: colors.foreground }]}>All sports</Text>
          </Pressable>
          {categories.map((category) => {
            const selected = sportFilter === category.slug;
            return (
              <Pressable
                key={category.slug}
                onPress={() => { setSportFilter(category.slug); setLeagueFilter('all'); setMatchFilter('all'); }}
                style={[styles.categoryChip, { backgroundColor: selected ? colors.primary : colors.card, borderColor: selected ? colors.primary : colors.border }]}
              >
                <Text style={[styles.categoryLabel, { color: colors.foreground }]}>{category.name}</Text>
              </Pressable>
            );
          })}
          {matchesLoading ? <ActivityIndicator size="small" color={colors.primary} /> : null}
        </ScrollView>
        {matchesError ? (
          <Text style={[styles.inlineError, { color: colors.mutedForeground }]}>Sport categories are unavailable until fixtures load.</Text>
        ) : null}
      </View>

      {leagues.length ? (
        <View style={styles.leaguesSection}>
          <SectionHeading eyebrow="COMPETITIONS" title="Leagues" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoryRow}>
            <Pressable
              onPress={() => setLeagueFilter('all')}
              style={[styles.categoryChip, { backgroundColor: leagueFilter === 'all' ? colors.primary : colors.card, borderColor: leagueFilter === 'all' ? colors.primary : colors.border }]}
            >
              <Text style={[styles.categoryLabel, { color: colors.foreground }]}>All leagues</Text>
            </Pressable>
            {leagues.map((league) => {
              const selected = leagueFilter === league.id;
              return (
                <Pressable
                  key={league.id}
                  onPress={() => setLeagueFilter(league.id)}
                  style={[styles.categoryChip, { backgroundColor: selected ? colors.primary : colors.card, borderColor: selected ? colors.primary : colors.border }]}
                >
                  <Text style={[styles.categoryLabel, { color: colors.foreground }]}>{league.name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      <View style={styles.filterSection}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterRow}>
          {([
            ['all', 'All', matchesForSport.length],
            ['live', 'Live', counts.live],
            ['upcoming', 'Upcoming', counts.upcoming],
            ['completed', 'Results', counts.completed],
          ] as [MatchFilter, string, number][]).map(([value, label, count]) => {
            const selected = matchFilter === value;
            return (
              <Pressable
                key={value}
                onPress={() => setMatchFilter(value)}
                style={[styles.filterChip, { backgroundColor: selected ? colors.secondary : 'transparent', borderColor: selected ? colors.border : 'transparent' }]}
              >
                {value === 'live' ? <View style={[styles.liveDot, { backgroundColor: colors.primary }]} /> : null}
                <Text style={[styles.filterLabel, { color: selected ? colors.foreground : colors.mutedForeground }]}>{label}</Text>
                <Text style={[styles.filterCount, { color: selected ? colors.foreground : colors.mutedForeground }]}>{count}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </View>

      {highlights.length ? (
        <View style={styles.highlightsSection}>
          <SectionHeading eyebrow="FROM THE API" title="Highlights & replays" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.highlightsList}>
            {highlights.slice(0, 8).map((item) => (
              <HighlightCard key={item.id} item={item} onPress={() => openHighlight(item)} />
            ))}
          </ScrollView>
        </View>
      ) : highlightsQuery.isLoading ? (
        <View style={styles.highlightsLoading}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={[styles.inlineError, { color: colors.mutedForeground }]}>Loading highlights…</Text>
        </View>
      ) : highlightsQuery.isError ? (
        <Text style={[styles.inlineError, { color: colors.mutedForeground, marginHorizontal: 20, marginTop: 14 }]}>
          {userSafeErrorMessage(highlightsQuery.error, 'Highlights are temporarily unavailable.')}
        </Text>
      ) : null}

      <View style={styles.fixturesHeading}>
        <SectionHeading eyebrow="ON THE FIELD" title={matchFilter === 'all' ? 'Fixtures' : matchFilter === 'completed' ? 'Results' : `${matchFilter[0].toUpperCase()}${matchFilter.slice(1)} matches`} trailing={`${visibleMatches.length} matches`} />
      </View>
    </View>
  );

  const listEmpty = () => {
    if (matchesLoading) {
      return (
        <View style={styles.emptyState}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Loading fixtures</Text>
          <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>Getting the latest match updates.</Text>
        </View>
      );
    }
    if (matchesError) {
      return (
        <View style={[styles.emptyState, { borderColor: colors.border }]}>
          <Ionicons name="cloud-offline-outline" size={24} color={colors.mutedForeground} />
          <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Date unavailable</Text>
          <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>
            {`Fixtures for ${formatLocalDate(selectedDate)} could not be loaded. ${userSafeErrorMessage(matchesErrorMessage, 'Sports data is temporarily unavailable. Check your connection and retry.')}`}
          </Text>
          <Pressable onPress={() => void refresh()} style={[styles.retryButton, { backgroundColor: colors.primary }]}>
            <Text style={styles.retryLabel}>Try again</Text>
          </Pressable>
        </View>
      );
    }
    return (
      <View style={[styles.emptyState, { borderColor: colors.border }]}>
        <Ionicons name="trophy-outline" size={24} color={colors.mutedForeground} />
        <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No fixtures in this view</Text>
        <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>Try another sport or match status.</Text>
        <Pressable onPress={() => { setSportFilter('all'); setLeagueFilter('all'); setMatchFilter('all'); }} style={[styles.retryButton, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
          <Text style={[styles.retryLabel, { color: colors.foreground }]}>Reset filters</Text>
        </Pressable>
      </View>
    );
  };

  const onWatch = (stream: SportsStream) => openStream(stream);

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <FlatList
        style={styles.matchesList}
        data={visibleMatches}
        keyExtractor={(item) => item.id}
        renderItem={({ item, index }) => (
          <MatchRow
            match={item}
            index={index}
            categories={categories}
            apiAvailable={hasLiveMatches}
            onPress={() => setSelectedMatch(item)}
          />
        )}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={listEmpty}
        contentContainerStyle={styles.matchesContent}
        showsVerticalScrollIndicator={false}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={7}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refresh}
            tintColor={colors.primary}
            colors={[colors.primary]}
            progressBackgroundColor={colors.card}
          />
        }
      />

      <SportsMatchDetailsModal
        visible={!!selectedMatch}
        match={selectedMatch}
        apiAvailable={hasLiveMatches}
        onClose={() => setSelectedMatch(null)}
        onWatch={onWatch}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  matchesList: { flex: 1 },
  matchesContent: { flexGrow: 1, paddingBottom: 135 },
  header: { paddingHorizontal: 20, paddingBottom: 8 },
  headerTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandMark: { width: 27, height: 27, borderRadius: 9, backgroundColor: '#E41111', alignItems: 'center', justifyContent: 'center' },
  brandName: { fontFamily: 'Outfit_800ExtraBold', fontSize: 11, letterSpacing: 0.8 },
  headerDivider: { width: 1, height: 15, marginHorizontal: 2 },
  headerSection: { fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 1.2 },
  titleRow: { marginTop: 22, flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
  headerEyebrow: { fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 1.6 },
  title: { marginTop: 3, fontFamily: 'Outfit_800ExtraBold', fontSize: 32, lineHeight: 38 },
  subtitle: { marginTop: 2, fontFamily: 'Outfit_400Regular', fontSize: 11 },
  dateNavigator: { marginTop: 14, marginBottom: 3, flexDirection: 'row', alignItems: 'center', gap: 6 },
  dateArrow: { width: 32, height: 34, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  dateLabelBlock: { minWidth: 112, maxWidth: 150, alignItems: 'center' },
  dateEyebrow: { fontFamily: 'Outfit_700Bold', fontSize: 7, letterSpacing: 0.8 },
  dateLabel: { marginTop: 2, fontFamily: 'Outfit_700Bold', fontSize: 10, textAlign: 'center' },
  todayButton: { height: 32, borderRadius: 12, borderWidth: 1, paddingHorizontal: 9, alignItems: 'center', justifyContent: 'center' },
  todayText: { fontFamily: 'Outfit_600SemiBold', fontSize: 10 },
  featuredCard: { marginHorizontal: 16, marginTop: 17, padding: 15, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,.1)', backgroundColor: '#181f1e', overflow: 'hidden' },
  featuredGlow: { position: 'absolute', top: -75, right: -42, width: 190, height: 170, borderRadius: 100, backgroundColor: 'rgba(228,17,17,.13)' },
  featuredTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  liveBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(228,17,17,.18)', borderRadius: 20, paddingHorizontal: 9, paddingVertical: 6 },
  liveDot: { width: 6, height: 6, borderRadius: 4 },
  liveBadgeText: { color: '#FF7777', fontFamily: 'Outfit_700Bold', fontSize: 8, letterSpacing: 0.9 },
  featuredSport: { flex: 1, color: 'rgba(255,255,255,.6)', fontFamily: 'Outfit_600SemiBold', fontSize: 9, textAlign: 'right' },
  featuredTeams: { marginTop: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  featuredTeam: { width: '30%', gap: 7 },
  featuredTeamName: { color: '#F8F5EE', fontFamily: 'Outfit_700Bold', fontSize: 10, lineHeight: 14 },
  featuredScoreBlock: { flex: 1, alignItems: 'center' },
  featuredScore: { color: '#FFF', fontFamily: 'Outfit_800ExtraBold', fontSize: 25, letterSpacing: -0.7 },
  featuredClock: { marginTop: 4, color: '#FF8585', fontFamily: 'Outfit_600SemiBold', fontSize: 9 },
  featuredFooter: { marginTop: 15, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,.14)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  featuredFooterText: { flex: 1, color: 'rgba(255,255,255,.52)', fontFamily: 'Outfit_500Medium', fontSize: 9 },
  matchCenterButton: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  matchCenterLabel: { color: '#FFF', fontFamily: 'Outfit_700Bold', fontSize: 10 },
  categoriesSection: { marginTop: 22 },
  sectionHeading: { minHeight: 42, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 },
  sectionEyebrow: { fontFamily: 'Outfit_700Bold', fontSize: 8, letterSpacing: 1.3 },
  sectionTitle: { marginTop: 3, fontFamily: 'Outfit_800ExtraBold', fontSize: 16 },
  sectionTrailing: { paddingBottom: 2, fontFamily: 'Outfit_500Medium', fontSize: 9 },
  categoryRow: { paddingHorizontal: 18, paddingTop: 11, paddingBottom: 2, gap: 7, alignItems: 'center' },
  leaguesSection: { marginTop: 15 },
  categoryChip: { minHeight: 34, borderRadius: 18, borderWidth: 1, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  categoryLabel: { fontFamily: 'Outfit_600SemiBold', fontSize: 10 },
  inlineError: { marginTop: 8, marginHorizontal: 20, fontFamily: 'Outfit_400Regular', fontSize: 10 },
  filterSection: { marginTop: 12 },
  filterRow: { paddingHorizontal: 17, gap: 5 },
  filterChip: { minHeight: 32, borderWidth: 1, borderRadius: 11, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 6 },
  filterLabel: { fontFamily: 'Outfit_600SemiBold', fontSize: 10 },
  filterCount: { fontFamily: 'Outfit_500Medium', fontSize: 9 },
  fixturesHeading: { marginTop: 17, marginBottom: 10 },
  matchCard: { marginHorizontal: 15, marginBottom: 9, borderRadius: 18, borderWidth: 1, paddingBottom: 0, overflow: 'hidden' },
  matchCardBody: { paddingHorizontal: 13, paddingTop: 12 },
  matchCardTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 9 },
  leagueBlock: { flex: 1 },
  sportEyebrow: { fontFamily: 'Outfit_700Bold', fontSize: 8, letterSpacing: 0.8 },
  leagueName: { marginTop: 3, fontFamily: 'Outfit_600SemiBold', fontSize: 10 },
  statePill: { minHeight: 23, borderRadius: 12, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 5 },
  stateLabel: { fontFamily: 'Outfit_700Bold', fontSize: 8, letterSpacing: 0.65 },
  teamsRow: { paddingVertical: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 7 },
  team: { width: '31%', alignItems: 'center', gap: 6 },
  teamName: { minHeight: 28, fontFamily: 'Outfit_600SemiBold', fontSize: 10, lineHeight: 14, textAlign: 'center' },
  centerScore: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  scoreText: { fontFamily: 'Outfit_800ExtraBold', fontSize: 17, textAlign: 'center' },
  vsText: { fontFamily: 'Outfit_700Bold', fontSize: 13 },
  clockText: { maxWidth: 110, marginTop: 4, fontFamily: 'Outfit_600SemiBold', fontSize: 8, textAlign: 'center' },
  matchCardFooter: { minHeight: 42, marginHorizontal: 13, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 7 },
  roundText: { flex: 1, fontFamily: 'Outfit_500Medium', fontSize: 9 },
  detailsAction: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  detailsLabel: { fontFamily: 'Outfit_600SemiBold', fontSize: 9 },
  highlightsSection: { marginTop: 22 },
  highlightsList: { paddingHorizontal: 16, paddingTop: 10, gap: 9 },
  highlightCard: { width: 280, minHeight: 96, borderRadius: 15, borderWidth: 1, padding: 9, flexDirection: 'row', alignItems: 'center', gap: 9 },
  highlightImage: { width: 76, height: 76, borderRadius: 11 },
  highlightImageFallback: { alignItems: 'center', justifyContent: 'center' },
  highlightText: { flex: 1 },
  highlightDuration: { fontFamily: 'Outfit_700Bold', fontSize: 8, letterSpacing: 0.5 },
  highlightTitle: { marginTop: 4, fontFamily: 'Outfit_700Bold', fontSize: 10, lineHeight: 14 },
  highlightPlay: { marginTop: 5, fontFamily: 'Outfit_500Medium', fontSize: 8 },
  highlightsLoading: { minHeight: 48, marginTop: 16, flexDirection: 'row', alignItems: 'center', gap: 7 },
  emptyState: { marginHorizontal: 16, marginTop: 8, borderWidth: 1, borderStyle: 'dashed', borderRadius: 18, paddingHorizontal: 20, paddingVertical: 24, alignItems: 'center' },
  emptyTitle: { marginTop: 9, fontFamily: 'Outfit_700Bold', fontSize: 13, textAlign: 'center' },
  emptyBody: { marginTop: 5, maxWidth: 270, fontFamily: 'Outfit_400Regular', fontSize: 10, lineHeight: 16, textAlign: 'center' },
  retryButton: { minHeight: 34, marginTop: 13, borderRadius: 12, borderWidth: 1, borderColor: 'transparent', paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  retryLabel: { color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 10 },
});
