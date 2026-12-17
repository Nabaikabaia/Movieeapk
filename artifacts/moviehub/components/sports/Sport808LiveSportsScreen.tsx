import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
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
import { useSportsMatchAlerts } from '@/lib/SportsMatchAlerts';
import {
  formatMatchTime,
  getLiveMatches,
  getLocalDateKey,
  getMatchState,
  Match,
  SportCategory,
  SportsLeague,
  SportsStream,
} from '@/lib/sports';
import SportsMatchDetailsModal from '@/components/sports/SportsMatchDetailsModal';

function initials(value: string): string {
  return value.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

function sportLabel(sport: string, categories: SportCategory[]): string {
  return categories.find((category) => category.slug === sport)?.name
    || sport.replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function matchStatus(match: Match): string {
  const state = getMatchState(match);
  if (state === 'live') return match.gameTime || match.shortStatus || 'Live';
  if (state === 'upcoming') return formatMatchTime(match.startTime);
  return match.shortStatus || match.status || 'Finished';
}

function TeamMark({ team, size = 42 }: { team: Match['home']; size?: number }) {
  const colors = useColors();
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [team.logo]);
  return (
    <View
      style={[
        styles.teamMark,
        {
          width: size,
          height: size,
          borderRadius: size * 0.32,
          backgroundColor: team.color || colors.secondary,
          borderColor: colors.border,
        },
      ]}
    >
      {team.logo && !imageFailed ? (
        <Image source={{ uri: team.logo }} onError={() => setImageFailed(true)} contentFit="contain" cachePolicy="disk" transition={160} style={{ width: size * 0.75, height: size * 0.75 }} />
      ) : (
        <Text style={[styles.teamInitials, { color: colors.foreground, fontSize: size * 0.27 }]}>{initials(team.name)}</Text>
      )}
    </View>
  );
}

function MatchCard({
  match,
  index,
  categories,
  onPress,
}: {
  match: Match;
  index: number;
  categories: SportCategory[];
  onPress: () => void;
}) {
  const colors = useColors();
  const live = getMatchState(match) === 'live';
  return (
    <Animated.View entering={FadeInDown.delay(Math.min(index, 6) * 35).duration(280)}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`Open ${match.home.name} versus ${match.away.name} match center`}
        style={({ pressed }) => [
          styles.matchCard,
          {
            backgroundColor: colors.card,
            borderColor: colors.border,
            opacity: pressed ? 0.84 : 1,
          },
        ]}
      >
        <View style={styles.cardTop}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.sportLabel, { color: colors.mutedForeground }]} numberOfLines={1}>
              {sportLabel(match.type, categories)}
            </Text>
            <Text style={[styles.leagueName, { color: colors.foreground }]} numberOfLines={1}>
              {match.competition}
            </Text>
          </View>
          <View style={[styles.statusPill, { backgroundColor: live ? 'rgba(228,17,17,.14)' : colors.secondary }]}>
            {live ? <View style={[styles.liveDot, { backgroundColor: colors.primary }]} /> : null}
            <Text style={[styles.statusText, { color: live ? colors.primary : colors.mutedForeground }]}>
              {match.status || (live ? 'LIVE' : getMatchState(match).toUpperCase())}
            </Text>
          </View>
        </View>

        <View style={styles.teamsRow}>
          <View style={styles.team}>
            <TeamMark team={match.home} />
            <Text style={[styles.teamName, { color: colors.foreground }]} numberOfLines={2}>{match.home.name}</Text>
          </View>
          <View style={styles.scoreBlock}>
            <Text style={[styles.score, { color: colors.foreground }]}>
              {match.score?.display || `${match.score?.home ?? '—'}  –  ${match.score?.away ?? '—'}`}
            </Text>
            <Text style={[styles.matchClock, { color: live ? colors.primary : colors.mutedForeground }]} numberOfLines={1}>
              {matchStatus(match)}
            </Text>
          </View>
          <View style={styles.team}>
            <TeamMark team={match.away} />
            <Text style={[styles.teamName, { color: colors.foreground }]} numberOfLines={2}>{match.away.name}</Text>
          </View>
        </View>

        <View style={[styles.cardFooter, { borderTopColor: colors.border }]}>
          <Text style={[styles.roundName, { color: colors.mutedForeground }]} numberOfLines={1}>
            {match.roundName || sportLabel(match.type, categories)}
          </Text>
          <View style={styles.matchCenterLink}>
            <Text style={[styles.matchCenterText, { color: colors.foreground }]}>Match center</Text>
            <Ionicons name="chevron-forward" size={14} color={colors.mutedForeground} />
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

function SectionTitle({ eyebrow, title, trailing }: { eyebrow: string; title: string; trailing?: string }) {
  const colors = useColors();
  return (
    <View style={styles.sectionTitleRow}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.sectionEyebrow, { color: colors.mutedForeground }]}>{eyebrow}</Text>
        <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{title}</Text>
      </View>
      {trailing ? <Text style={[styles.sectionTrailing, { color: colors.mutedForeground }]}>{trailing}</Text> : null}
    </View>
  );
}

export default function Sport808LiveSportsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [sportFilter, setSportFilter] = useState('all');
  const [leagueFilter, setLeagueFilter] = useState('all');
  const [selectedMatch, setSelectedMatch] = useState<Match | null>(null);
  const { reconcileMatches } = useSportsMatchAlerts();
  const todayDate = getLocalDateKey();

  const matchesQuery = useQuery({
    queryKey: ['sports', 'live', todayDate],
    queryFn: ({ signal }) => getLiveMatches(signal),
    staleTime: 20_000,
    refetchInterval: 30_000,
    refetchOnMount: 'always',
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
  });

  const matches = matchesQuery.data || [];
  const categories: SportCategory[] = useMemo(() => {
    const types = [...new Set(matches.map((match) => match.type).filter(Boolean))];
    return types.map((slug) => ({
      id: slug,
      slug,
      name: sportLabel(slug, []),
    }));
  }, [matches]);
  const leagues: SportsLeague[] = useMemo(() => {
    const unique = new Map<string, SportsLeague>();
    matches.forEach((match) => {
      if (match.competitionId && match.competition && !unique.has(match.competitionId)) {
        unique.set(match.competitionId, { id: match.competitionId, name: match.competition });
      }
    });
    return [...unique.values()].sort((left, right) => left.name.localeCompare(right.name));
  }, [matches]);
  const visibleMatches = useMemo(
    () => matches.filter((match) =>
      (sportFilter === 'all' || match.type === sportFilter)
      && (leagueFilter === 'all' || match.competitionId === leagueFilter)),
    [matches, sportFilter, leagueFilter],
  );
  const featuredMatch = visibleMatches.find((match) => getMatchState(match) === 'live') || null;
  const refresh = useCallback(() => {
    void matchesQuery.refetch();
  }, [matchesQuery.refetch]);
  const hasFocusedOnce = useRef(false);

  useEffect(() => {
    if (matchesQuery.isSuccess && matchesQuery.data) {
      void reconcileMatches(matchesQuery.data);
    }
  }, [matchesQuery.data, matchesQuery.dataUpdatedAt, matchesQuery.isSuccess, reconcileMatches]);

  useFocusEffect(useCallback(() => {
    if (hasFocusedOnce.current) refresh();
    hasFocusedOnce.current = true;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') refresh();
    });
    return () => subscription.remove();
  }, [refresh]));

  const openStream = (stream: SportsStream) => {
    if (!selectedMatch || !stream.channelId) return;
    router.push({
      pathname: '/player',
      params: {
        title: `${selectedMatch.home.name} vs ${selectedMatch.away.name}`,
        kind: 'sports',
        live: '1',
        sport: selectedMatch.type,
        sportMatchId: selectedMatch.id,
        sportChannelId: stream.channelId,
        sportLeagueId: selectedMatch.competitionId,
        sportMatchTime: String(selectedMatch.matchTime),
        sportMatchType: String(selectedMatch.matchType),
        sportStreamLabel: stream.title,
        sportStreamQuality: stream.quality,
      },
    });
    setSelectedMatch(null);
  };

  const listHeader = (
    <View>
      <View style={[styles.header, { paddingTop: insets.top + 14 }]}>
        <View style={styles.brandRow}>
          <View style={styles.brandIcon}>
            <Ionicons name="radio-outline" size={16} color="#fff" />
          </View>
          <Text style={[styles.brandName, { color: colors.foreground }]}>MOVIEHUB</Text>
          <View style={[styles.brandDivider, { backgroundColor: colors.border }]} />
          <Text style={[styles.brandSection, { color: colors.mutedForeground }]}>SPORTS</Text>
          <View style={{ flex: 1 }} />
          <Pressable
            onPress={() => void refresh()}
            accessibilityRole="button"
            accessibilityLabel="Refresh live matches"
            style={[styles.refreshButton, { backgroundColor: colors.card, borderColor: colors.border }]}
          >
            {matchesQuery.isRefetching
              ? <ActivityIndicator size="small" color={colors.primary} />
              : <Ionicons name="refresh" size={16} color={colors.foreground} />}
          </Pressable>
        </View>
        <Text style={[styles.headerEyebrow, { color: colors.primary }]}>SPORT808 LIVE DATA</Text>
        <Text style={[styles.headerTitle, { color: colors.foreground }]}>Live Sports</Text>
        <Text style={[styles.headerSubtitle, { color: colors.mutedForeground }]}>
          Current matches, scores and available live coverage.
        </Text>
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
            <Text style={styles.featuredLeague} numberOfLines={1}>
              {sportLabel(featuredMatch.type, categories)} · {featuredMatch.competition}
            </Text>
          </View>
          <View style={styles.featuredTeams}>
            <View style={styles.featuredTeam}>
              <TeamMark team={featuredMatch.home} size={46} />
              <Text style={styles.featuredTeamName} numberOfLines={2}>{featuredMatch.home.name}</Text>
            </View>
            <View style={styles.featuredScoreBlock}>
              <Text style={styles.featuredScore}>
                {featuredMatch.score?.display || `${featuredMatch.score?.home ?? '—'} – ${featuredMatch.score?.away ?? '—'}`}
              </Text>
              <Text style={styles.featuredClock}>{matchStatus(featuredMatch)}</Text>
            </View>
            <View style={[styles.featuredTeam, { alignItems: 'flex-end' }]}>
              <TeamMark team={featuredMatch.away} size={46} />
              <Text style={[styles.featuredTeamName, { textAlign: 'right' }]} numberOfLines={2}>{featuredMatch.away.name}</Text>
            </View>
          </View>
          <View style={styles.featuredFooter}>
            <Text style={styles.featuredFooterText}>{featuredMatch.roundName || 'Match center'}</Text>
            <View style={styles.featuredAction}>
              <Text style={styles.featuredActionText}>View match</Text>
              <Ionicons name="arrow-forward" size={14} color="#fff" />
            </View>
          </View>
        </Pressable>
      ) : null}

      <View style={styles.categoriesSection}>
        <SectionTitle eyebrow="FILTER BY SPORT" title="Sports" trailing={`${matches.length} matches`} />
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
          <Pressable
            onPress={() => { setSportFilter('all'); setLeagueFilter('all'); }}
            style={[styles.chip, { backgroundColor: sportFilter === 'all' ? colors.primary : colors.card, borderColor: sportFilter === 'all' ? colors.primary : colors.border }]}
          >
            <Text style={[styles.chipText, { color: colors.foreground }]}>All sports</Text>
          </Pressable>
          {categories.map((category) => {
            const selected = sportFilter === category.slug;
            return (
              <Pressable
                key={category.id}
                onPress={() => { setSportFilter(category.slug); setLeagueFilter('all'); }}
                style={[styles.chip, { backgroundColor: selected ? colors.primary : colors.card, borderColor: selected ? colors.primary : colors.border }]}
              >
                <Text style={[styles.chipText, { color: colors.foreground }]}>{category.name}</Text>
              </Pressable>
            );
          })}
          {matchesQuery.isLoading ? <ActivityIndicator size="small" color={colors.primary} /> : null}
        </ScrollView>
      </View>

      {leagues.length > 1 ? (
        <View style={styles.leaguesSection}>
          <SectionTitle eyebrow="LIVE COMPETITIONS" title="Leagues" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
            <Pressable
              onPress={() => setLeagueFilter('all')}
              style={[styles.chip, { backgroundColor: leagueFilter === 'all' ? colors.primary : colors.card, borderColor: leagueFilter === 'all' ? colors.primary : colors.border }]}
            >
              <Text style={[styles.chipText, { color: colors.foreground }]}>All leagues</Text>
            </Pressable>
            {leagues.map((league) => {
              const selected = leagueFilter === league.id;
              return (
                <Pressable
                  key={league.id}
                  onPress={() => setLeagueFilter(league.id)}
                  style={[styles.chip, { backgroundColor: selected ? colors.primary : colors.card, borderColor: selected ? colors.primary : colors.border }]}
                >
                  <Text style={[styles.chipText, { color: colors.foreground }]}>{league.name}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}

      {matchesQuery.isError && matches.length > 0 ? (
        <Text style={[styles.staleNotice, { color: colors.mutedForeground }]}>
          Showing the last loaded live feed. Refresh when your connection is back.
        </Text>
      ) : null}

      <View style={styles.fixtureHeading}>
        <SectionTitle
          eyebrow="FROM THE LIVE FEED"
          title={sportFilter === 'all' ? 'Matches' : `${sportLabel(sportFilter, categories)} matches`}
          trailing={`${visibleMatches.length}`}
        />
      </View>
    </View>
  );

  const listEmpty = () => {
    if (matchesQuery.isLoading) {
      return (
        <View style={styles.emptyState}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Loading live matches</Text>
          <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>Getting the latest match list.</Text>
        </View>
      );
    }
    if (matchesQuery.isError) {
      return (
        <View style={[styles.emptyState, { borderColor: colors.border }]}>
          <Ionicons name="cloud-offline-outline" size={26} color={colors.mutedForeground} />
          <Text style={[styles.emptyTitle, { color: colors.foreground }]}>Live sports are unavailable</Text>
          <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>
            Check your connection and try again. The live service did not return match data.
          </Text>
          <Pressable onPress={() => void refresh()} style={[styles.retryButton, { backgroundColor: colors.primary }]}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      );
    }
    return (
      <View style={[styles.emptyState, { borderColor: colors.border }]}>
        <Ionicons name="radio-outline" size={26} color={colors.mutedForeground} />
        <Text style={[styles.emptyTitle, { color: colors.foreground }]}>No live matches right now</Text>
        <Text style={[styles.emptyBody, { color: colors.mutedForeground }]}>
          New matches will appear here when the live feed updates.
        </Text>
        <Pressable onPress={() => void refresh()} style={[styles.retryButton, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
          <Text style={[styles.retryText, { color: colors.foreground }]}>Refresh live feed</Text>
        </Pressable>
      </View>
    );
  };

  return (
    <View style={[styles.screen, { backgroundColor: colors.background }]}>
      <FlatList
        data={visibleMatches}
        keyExtractor={(item) => item.id}
        renderItem={({ item, index }) => (
          <MatchCard
            match={item}
            index={index}
            categories={categories}
            onPress={() => setSelectedMatch(item)}
          />
        )}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={listEmpty}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={7}
        refreshControl={
          <RefreshControl
            refreshing={matchesQuery.isRefetching}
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
        apiAvailable={matchesQuery.isSuccess}
        onClose={() => setSelectedMatch(null)}
        onWatch={openStream}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  listContent: { flexGrow: 1, paddingBottom: 135 },
  header: { paddingHorizontal: 20, paddingBottom: 10 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  brandIcon: { width: 28, height: 28, borderRadius: 9, backgroundColor: '#E41111', alignItems: 'center', justifyContent: 'center' },
  brandName: { fontFamily: 'Outfit_800ExtraBold', fontSize: 11, letterSpacing: 0.8 },
  brandDivider: { width: 1, height: 15, marginHorizontal: 2 },
  brandSection: { fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 1.2 },
  refreshButton: { width: 34, height: 34, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  headerEyebrow: { marginTop: 25, fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 1.6 },
  headerTitle: { marginTop: 3, fontFamily: 'Outfit_800ExtraBold', fontSize: 32, lineHeight: 38 },
  headerSubtitle: { marginTop: 3, fontFamily: 'Outfit_400Regular', fontSize: 11, lineHeight: 16 },
  teamMark: { borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  teamInitials: { fontFamily: 'Outfit_700Bold' },
  featuredCard: { marginHorizontal: 16, marginTop: 12, padding: 15, borderRadius: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,.1)', backgroundColor: '#181f1e', overflow: 'hidden' },
  featuredGlow: { position: 'absolute', top: -75, right: -42, width: 190, height: 170, borderRadius: 100, backgroundColor: 'rgba(228,17,17,.13)' },
  featuredTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  liveBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: 'rgba(228,17,17,.18)', borderRadius: 20, paddingHorizontal: 9, paddingVertical: 6 },
  liveDot: { width: 6, height: 6, borderRadius: 4 },
  liveBadgeText: { color: '#FF7777', fontFamily: 'Outfit_700Bold', fontSize: 8, letterSpacing: 0.9 },
  featuredLeague: { flex: 1, color: 'rgba(255,255,255,.6)', fontFamily: 'Outfit_600SemiBold', fontSize: 9, textAlign: 'right' },
  featuredTeams: { marginTop: 17, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  featuredTeam: { width: '30%', gap: 7 },
  featuredTeamName: { color: '#F8F5EE', fontFamily: 'Outfit_700Bold', fontSize: 10, lineHeight: 14 },
  featuredScoreBlock: { flex: 1, alignItems: 'center' },
  featuredScore: { color: '#FFF', fontFamily: 'Outfit_800ExtraBold', fontSize: 24, letterSpacing: -0.7 },
  featuredClock: { marginTop: 4, color: '#FF8585', fontFamily: 'Outfit_600SemiBold', fontSize: 9 },
  featuredFooter: { marginTop: 15, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,.14)', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  featuredFooterText: { flex: 1, color: 'rgba(255,255,255,.52)', fontFamily: 'Outfit_500Medium', fontSize: 9 },
  featuredAction: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  featuredActionText: { color: '#FFF', fontFamily: 'Outfit_700Bold', fontSize: 10 },
  categoriesSection: { marginTop: 22 },
  sectionTitleRow: { minHeight: 42, paddingHorizontal: 20, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 10 },
  sectionEyebrow: { fontFamily: 'Outfit_700Bold', fontSize: 8, letterSpacing: 1.3 },
  sectionTitle: { marginTop: 3, fontFamily: 'Outfit_800ExtraBold', fontSize: 16 },
  sectionTrailing: { paddingBottom: 2, fontFamily: 'Outfit_500Medium', fontSize: 9 },
  chipsRow: { paddingHorizontal: 18, paddingTop: 11, paddingBottom: 2, gap: 7, alignItems: 'center' },
  chip: { minHeight: 34, borderRadius: 18, borderWidth: 1, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontFamily: 'Outfit_600SemiBold', fontSize: 10 },
  leaguesSection: { marginTop: 14 },
  staleNotice: { marginHorizontal: 20, marginTop: 11, fontFamily: 'Outfit_500Medium', fontSize: 9, lineHeight: 14 },
  fixtureHeading: { marginTop: 18, marginBottom: 10 },
  matchCard: { marginHorizontal: 15, marginBottom: 9, borderRadius: 18, borderWidth: 1, overflow: 'hidden' },
  cardTop: { paddingHorizontal: 13, paddingTop: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 9 },
  sportLabel: { fontFamily: 'Outfit_700Bold', fontSize: 8, letterSpacing: 0.8 },
  leagueName: { marginTop: 3, fontFamily: 'Outfit_600SemiBold', fontSize: 10 },
  statusPill: { minHeight: 23, borderRadius: 12, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 5 },
  statusText: { fontFamily: 'Outfit_700Bold', fontSize: 8, letterSpacing: 0.55 },
  teamsRow: { paddingHorizontal: 13, paddingVertical: 13, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 7 },
  team: { width: '31%', alignItems: 'center', gap: 6 },
  teamName: { minHeight: 28, fontFamily: 'Outfit_600SemiBold', fontSize: 10, lineHeight: 14, textAlign: 'center' },
  scoreBlock: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  score: { fontFamily: 'Outfit_800ExtraBold', fontSize: 17, textAlign: 'center' },
  matchClock: { maxWidth: 120, marginTop: 4, fontFamily: 'Outfit_600SemiBold', fontSize: 8, textAlign: 'center' },
  cardFooter: { minHeight: 42, marginHorizontal: 13, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 7 },
  roundName: { flex: 1, fontFamily: 'Outfit_500Medium', fontSize: 9 },
  matchCenterLink: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  matchCenterText: { fontFamily: 'Outfit_600SemiBold', fontSize: 9 },
  emptyState: { marginHorizontal: 16, marginTop: 8, borderWidth: 1, borderStyle: 'dashed', borderRadius: 18, paddingHorizontal: 20, paddingVertical: 24, alignItems: 'center' },
  emptyTitle: { marginTop: 9, fontFamily: 'Outfit_700Bold', fontSize: 13, textAlign: 'center' },
  emptyBody: { marginTop: 5, maxWidth: 280, fontFamily: 'Outfit_400Regular', fontSize: 10, lineHeight: 16, textAlign: 'center' },
  retryButton: { minHeight: 34, marginTop: 13, borderRadius: 12, borderWidth: 1, borderColor: 'transparent', paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  retryText: { color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 10 },
});
