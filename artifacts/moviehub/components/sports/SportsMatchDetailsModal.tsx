import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import MatchAlertButton from '@/components/sports/MatchAlertButton';
import {
  formatMatchTime,
  getMatchDetail,
  getMatchState,
  Match,
  SportsStream,
} from '@/lib/sports';

function initials(value: string): string {
  return value.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

function displayStat(value: string | number | null): string {
  if (value === null || value === undefined || value === '') return '—';
  return String(value);
}

function objectValue(value: unknown): Record<string, any> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};
}

function playerImage(player: Record<string, any>): string {
  const image = typeof player.image === 'string' ? player.image : objectValue(player.image).url;
  return typeof image === 'string' && /^https?:\/\//i.test(image) ? image : '';
}

function playerStats(player: Record<string, any>): string {
  if (!Array.isArray(player.stats)) return '';
  return player.stats
    .slice(0, 2)
    .map((stat: Record<string, any>) => {
      const name = String(stat.name || '').trim();
      const value = String(stat.value ?? '').trim();
      return name && value ? `${name} ${value}` : '';
    })
    .filter(Boolean)
    .join(' · ');
}

function playerStatus(player: Record<string, any>): string {
  return String(player.status || (Number(player.statusCode) === 1 ? 'Starting' : '')).trim();
}

function formatPercent(value: unknown): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  const percent = numeric <= 1 ? numeric * 100 : numeric;
  return Math.max(0, Math.min(100, percent));
}

function humanizeCode(value: unknown): string {
  return String(value || 'Match event')
    .replace(/^(?:MATCH_EVENT_TYPE_|MATCH_PERIOD_|TEAM_SIDE_|STAT_TYPE_)/, '')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function eventDescription(event: Record<string, any>, match: Match): string {
  const eventType = humanizeCode(event.eventType || event.type);
  const side = String(event.teamSide || '').toUpperCase();
  const team = /HOME|SIDE_A$/.test(side) ? match.home.name : /AWAY|SIDE_B$/.test(side) ? match.away.name : '';
  const player = String(event.playerName || '').trim();
  const related = String(event.relatedPlayerName || '').trim();
  return [player, eventType, related ? `for ${related}` : '', team].filter(Boolean).join(' · ');
}

function primitiveSummary(item: Record<string, any>): string {
  return Object.entries(item)
    .filter(([, value]) => ['string', 'number'].includes(typeof value) && String(value).trim())
    .slice(0, 4)
    .map(([key, value]) => `${humanizeCode(key)}: ${String(value)}`)
    .join(' · ');
}

function TeamLineup({
  team,
  colors,
}: {
  team: Match['home'];
  colors: ReturnType<typeof useColors>;
}) {
  const players = team.lineups || [];
  const starters = players.filter((player) => /starting/i.test(playerStatus(player)));
  const substitutes = players.filter((player) => /substitute|bench/i.test(playerStatus(player)));
  const staff = players.filter((player) => /management|coach|staff/i.test(playerStatus(player)));
  const other = players.filter((player) =>
    !/starting|substitute|bench|management|coach|staff|missing/i.test(playerStatus(player)),
  );
  const groups = [
    { title: 'Starting', items: starters },
    { title: 'Substitutes', items: substitutes },
    { title: 'Other listed', items: other },
    { title: 'Staff', items: staff },
  ].filter((group) => group.items.length);

  return (
    <View style={{ marginTop: 12 }}>
      <View style={styles.lineupTeamHeader}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.lineupTeamName, { color: colors.foreground }]}>{team.name}</Text>
          <Text style={[styles.smallLabel, { color: colors.mutedForeground }]}>
            {team.formation || 'Formation not supplied'}
            {team.lineupStatus ? ` · ${team.lineupStatus}` : ''}
          </Text>
        </View>
        <Text style={[styles.sourceCount, { color: colors.mutedForeground }]}>{players.length} listed</Text>
      </View>
      {groups.length ? groups.map((group) => (
        <View key={group.title} style={{ marginTop: 12 }}>
          <Text style={[styles.groupLabel, { color: colors.mutedForeground }]}>{group.title.toUpperCase()}</Text>
          {group.items.map((player, index) => {
            const image = playerImage(player);
            const stats = playerStats(player);
            return (
              <View key={String(player.id || player.athleteId || `${group.title}-${index}`)} style={[styles.playerRow, { borderTopColor: colors.border }]}>
                <View style={[styles.jersey, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                  {image ? (
                    <Image source={{ uri: image }} contentFit="cover" cachePolicy="disk" style={styles.playerImage} />
                  ) : (
                    <Text style={[styles.jerseyText, { color: colors.mutedForeground }]}>
                      {player.jerseyNumber !== undefined ? String(player.jerseyNumber) : initials(String(player.name || 'P'))}
                    </Text>
                  )}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.playerName, { color: colors.foreground }]} numberOfLines={1}>{String(player.name || player.shortName || 'Player')}</Text>
                  <Text style={[styles.playerPosition, { color: colors.mutedForeground }]} numberOfLines={1}>
                    {String(player.formationSlot || player.position || playerStatus(player) || 'Position not listed')}
                  </Text>
                  {stats ? <Text style={[styles.playerStats, { color: colors.mutedForeground }]} numberOfLines={1}>{stats}</Text> : null}
                </View>
                {player.jerseyNumber !== undefined && image ? (
                  <Text style={[styles.jerseyNumber, { color: colors.mutedForeground }]}>#{String(player.jerseyNumber)}</Text>
                ) : null}
              </View>
            );
          })}
        </View>
      )) : (
        <Text style={[styles.stateText, { color: colors.mutedForeground }]}>Player lineups have not been published.</Text>
      )}
    </View>
  );
}

function TeamBadge({ name, logo, color }: { name: string; logo: string; color: string }) {
  const colors = useColors();
  return (
    <View style={[styles.teamBadge, { backgroundColor: color || colors.secondary, borderColor: colors.border }]}>
      {logo ? (
        <Image source={{ uri: logo }} contentFit="contain" cachePolicy="disk" style={styles.teamLogo} />
      ) : (
        <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 11 }}>{initials(name)}</Text>
      )}
    </View>
  );
}

export default function SportsMatchDetailsModal({
  visible,
  match,
  onClose,
  onWatch,
  apiAvailable,
}: {
  visible: boolean;
  match: Match | null;
  onClose: () => void;
  onWatch: (stream: SportsStream) => void;
  apiAvailable: boolean;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [lineupSide, setLineupSide] = useState<'home' | 'away'>('home');
  const detailQuery = useQuery({
    queryKey: ['sports', 'match-detail', match?.id],
    queryFn: ({ signal }) => {
      if (!match) throw new Error('Match not selected.');
      return getMatchDetail(match.id, signal, match);
    },
    enabled: visible && !!match,
    staleTime: 15_000,
    refetchInterval: visible && match && getMatchState(match) === 'live' ? 30_000 : false,
    refetchOnReconnect: true,
    retry: 1,
  });

  useEffect(() => {
    setLineupSide('home');
  }, [match?.id]);

  if (!match) return null;

  const details = detailQuery.data;
  const state = getMatchState(match);
  const score = details?.match.score || match.score;
  const label = state === 'live'
    ? match.gameTime || match.shortStatus || 'Live'
    : state === 'upcoming'
      ? formatMatchTime(match.startTime)
      : match.shortStatus || match.status || 'Final';
  const streams = details?.streams || [];
  const stats = (details?.stats || []).filter((item) => item.home !== null || item.away !== null).slice(0, 12);
  const selectedLineup = details?.match[lineupSide] || match[lineupSide];
  const missingPlayers = details?.missingPlayers[lineupSide] || [];
  const events = [...(details?.events || [])].sort((a, b) => Number(a.sort || 0) - Number(b.sort || 0)).slice(0, 12);
  const standings = (details?.standings || []).slice(0, 8);
  const odds = details?.odds || [];

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
        <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close match details" hitSlop={8} style={styles.iconButton}>
            <Ionicons name="chevron-back" size={22} color={colors.foreground} />
          </Pressable>
          <View style={styles.topTitle}>
            <Text style={[styles.eyebrow, { color: colors.primary }]}>SPORTS</Text>
            <Text style={[styles.topHeading, { color: colors.foreground }]}>Match center</Text>
          </View>
          <View style={styles.iconButton} />
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 22 }}
        >
          <View style={styles.matchHeader}>
            <Text style={[styles.competition, { color: colors.mutedForeground }]} numberOfLines={1}>
              {match.competition}
            </Text>
            <View style={styles.statusRow}>
              {state === 'live' ? <View style={[styles.liveDot, { backgroundColor: colors.primary }]} /> : null}
              <Text style={[styles.matchStatus, { color: state === 'live' ? colors.primary : colors.mutedForeground }]}>
                {state === 'live' ? 'LIVE' : state === 'upcoming' ? 'UPCOMING' : 'RESULT'}
              </Text>
              <Text style={[styles.statusDivider, { color: colors.border }]}>·</Text>
              <Text style={[styles.matchTime, { color: colors.mutedForeground }]}>{label}</Text>
            </View>
          </View>

          <View style={[styles.scoreboard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.teamColumn}>
              <TeamBadge name={match.home.name} logo={match.home.logo} color={match.home.color} />
              <Text style={[styles.teamName, { color: colors.foreground }]} numberOfLines={2}>{match.home.name}</Text>
            </View>
            <View style={styles.scoreColumn}>
              {state === 'upcoming' ? (
                <Text style={[styles.versus, { color: colors.mutedForeground }]}>VS</Text>
              ) : (
                <Text style={[styles.scoreText, { color: colors.foreground }]}>
                  {score?.display || `${score?.home ?? '—'}  —  ${score?.away ?? '—'}`}
                </Text>
              )}
              <Text style={[styles.roundText, { color: colors.mutedForeground }]} numberOfLines={1}>
                {match.roundName || match.sport}
              </Text>
            </View>
            <View style={styles.teamColumn}>
              <TeamBadge name={match.away.name} logo={match.away.logo} color={match.away.color} />
              <Text style={[styles.teamName, { color: colors.foreground }]} numberOfLines={2}>{match.away.name}</Text>
            </View>
          </View>

          {state === 'upcoming' ? (
            <View style={styles.alertControl}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Match start alert</Text>
                <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
                  Uses the live start time and stays on this device.
                </Text>
              </View>
              <MatchAlertButton match={match} apiAvailable={apiAvailable} />
            </View>
          ) : null}

          <View style={styles.sections}>
            <View style={[styles.streamPanel, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.sectionTitleRow}>
                <Ionicons name="radio-outline" size={17} color={colors.primary} />
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Live coverage</Text>
                <Text style={[styles.sourceCount, { color: colors.mutedForeground }]}>{streams.length} feeds</Text>
              </View>
              {detailQuery.isLoading ? (
                <View style={styles.inlineState}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={[styles.stateText, { color: colors.mutedForeground }]}>Checking available coverage…</Text>
                </View>
              ) : streams.length ? (
                <View style={{ gap: 8, marginTop: 12 }}>
                  {streams.map((stream) => (
                    <Pressable
                      key={stream.id}
                      onPress={() => onWatch(stream)}
                      accessibilityRole="button"
                      style={({ pressed }) => [
                        styles.watchButton,
                        { backgroundColor: colors.primary, opacity: pressed ? 0.8 : 1 },
                      ]}
                    >
                      <Ionicons name="play" size={15} color="#fff" />
                      <Text style={styles.watchText}>{stream.title}{stream.quality ? ` · ${stream.quality}` : ''}</Text>
                      <Ionicons name="chevron-forward" size={16} color="#fff" />
                    </Pressable>
                  ))}
                </View>
              ) : (
                <View style={[styles.noStream, { backgroundColor: colors.secondary }]}>
                  <Ionicons name="information-circle-outline" size={18} color={colors.mutedForeground} />
                  <Text style={[styles.noStreamText, { color: colors.mutedForeground }]}>
                    {detailQuery.isError
                      ? 'Coverage details could not be loaded. Try again in a moment.'
                      : 'No playable feed was returned for this fixture. Scores and match details are still available.'}
                  </Text>
                </View>
              )}
            </View>

            {detailQuery.isError ? (
              <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.stateText, { color: colors.mutedForeground }]}>
                  Match details are temporarily unavailable. Pull down to retry later.
                </Text>
              </View>
            ) : null}

            {details?.venue ? (
              <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.eyebrow, { color: colors.mutedForeground }]}>VENUE</Text>
                <Text style={[styles.infoValue, { color: colors.foreground }]}>{details.venue}</Text>
              </View>
            ) : null}

            {details?.stages.length ? (
              <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Match stages</Text>
                {details.stages.map((stage, index) => (
                  <View key={`${String(stage.name || 'stage')}-${index}`} style={styles.stageRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.rowLabel, { color: colors.foreground }]}>{String(stage.name || stage.shortName || 'Stage')}</Text>
                      {stage.shortName ? <Text style={[styles.smallLabel, { color: colors.mutedForeground }]}>{String(stage.shortName)}</Text> : null}
                    </View>
                    <Text style={[styles.rowValue, { color: stage.isCurrent ? colors.primary : colors.foreground }]}>
                      {stage.homeScore !== undefined && stage.awayScore !== undefined
                        ? `${String(stage.homeScore)} — ${String(stage.awayScore)}`
                        : stage.isEnded ? 'Complete' : '—'}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.sectionTitleRow}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Match events</Text>
                {events.length ? <Text style={[styles.sourceCount, { color: colors.mutedForeground }]}>{events.length} updates</Text> : null}
              </View>
              {detailQuery.isLoading ? (
                <View style={styles.inlineState}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={[styles.stateText, { color: colors.mutedForeground }]}>Loading match events…</Text>
                </View>
              ) : events.length ? events.map((event, index) => (
                <View key={`${String(event.sort || index)}-${String(event.eventType || 'event')}`} style={[styles.historyRow, { borderTopColor: colors.border }]}>
                  <Text style={[styles.eventMinute, { color: colors.primary }]}>
                    {event.eventTime ? `${String(event.eventTime)}′` : '—'}
                  </Text>
                  <Text style={[styles.eventDescription, { color: colors.foreground }]} numberOfLines={2}>
                    {eventDescription(event, details?.match || match)}
                  </Text>
                </View>
              )) : (
                <Text style={[styles.stateText, { color: colors.mutedForeground }]}>No match events have been published.</Text>
              )}
            </View>

            <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.sectionTitleRow}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Match statistics</Text>
                {details?.stats.length ? <Text style={[styles.sourceCount, { color: colors.mutedForeground }]}>{details.stats.length} stats</Text> : null}
              </View>
              {detailQuery.isLoading ? (
                <View style={styles.inlineState}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={[styles.stateText, { color: colors.mutedForeground }]}>Loading match data…</Text>
                </View>
              ) : stats.length ? (
                <View style={{ marginTop: 8 }}>
                  {stats.map((stat, index) => (
                    <View key={`${stat.name}-${index}`} style={[styles.statRow, { borderTopColor: colors.border }]}>
                      <Text style={[styles.statValue, { color: colors.foreground }]}>{displayStat(stat.home)}</Text>
                      <Text style={[styles.statName, { color: colors.mutedForeground }]}>{stat.name}</Text>
                      <Text style={[styles.statValue, { color: colors.foreground }]}>{displayStat(stat.away)}</Text>
                    </View>
                  ))}
                </View>
              ) : (
                <Text style={[styles.stateText, { color: colors.mutedForeground }]}>Statistics have not been published for this match.</Text>
              )}
            </View>

            <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Team lineups</Text>
              {details?.match.home.lineups.length || details?.match.away.lineups.length ? (
                <>
                  <View style={[styles.lineupTabs, { backgroundColor: colors.secondary }]}>
                    {(['home', 'away'] as const).map((side) => {
                      const selected = lineupSide === side;
                      return (
                        <Pressable
                          key={side}
                          onPress={() => setLineupSide(side)}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          style={[styles.lineupTab, selected ? { backgroundColor: colors.card } : null]}
                        >
                          <Text style={[styles.lineupTabText, { color: selected ? colors.foreground : colors.mutedForeground }]}>
                            {side === 'home' ? match.home.name : match.away.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <TeamLineup team={selectedLineup} colors={colors} />
                  {missingPlayers.length ? (
                    <View style={{ marginTop: 14 }}>
                      <Text style={[styles.groupLabel, { color: colors.mutedForeground }]}>UNAVAILABLE</Text>
                      {missingPlayers.map((player, index) => (
                        <Text key={String(player.id || player.playerId || index)} style={[styles.stateText, { color: colors.foreground }]}>
                          {String(player.name || player.playerName || player.reason || 'Unavailable player')}
                        </Text>
                      ))}
                    </View>
                  ) : null}
                </>
              ) : (
                <Text style={[styles.stateText, { color: colors.mutedForeground }]}>Lineups have not been published for this match.</Text>
              )}
            </View>

            {standings.length ? (
              <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={styles.sectionTitleRow}>
                  <Text style={[styles.sectionTitle, { color: colors.foreground }]}>League table</Text>
                  <Text style={[styles.sourceCount, { color: colors.mutedForeground }]}>{standings.length} teams</Text>
                </View>
                {standings.map((row, index) => (
                  <View key={String(row.teamId || row.teamName || index)} style={[styles.historyRow, { borderTopColor: colors.border }]}>
                    <Text style={[styles.standingRank, { color: colors.mutedForeground }]}>{String(row.rank || index + 1)}</Text>
                    <Text style={[styles.historyTeams, { color: colors.foreground }]} numberOfLines={1}>
                      {String(row.localTeamName || row.teamName || row.name || 'Team')}
                    </Text>
                    <Text style={[styles.rowValue, { color: colors.foreground }]}>
                      {row.points !== undefined ? `${String(row.points)} pts` : String(row.played ?? '')}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            {odds.length ? (
              <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Market data</Text>
                {odds.slice(0, 6).map((item, index) => (
                  <Text key={String(item.id || item.marketId || index)} style={[styles.stateText, { color: colors.mutedForeground }]}>
                    {primitiveSummary(item) || 'Market information provided'}
                  </Text>
                ))}
              </View>
            ) : null}

            <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Head to head</Text>
              {details?.headToHead.length ? details.headToHead.slice(0, 4).map((item, index) => (
                <View key={String(item.id || index)} style={[styles.historyRow, { borderTopColor: colors.border }]}>
                  <Text style={[styles.historyTeams, { color: colors.foreground }]} numberOfLines={1}>
                    {String(item.home?.name || 'Home')} · {String(item.away?.name || 'Away')}
                  </Text>
                  <Text style={[styles.rowValue, { color: colors.mutedForeground }]}>
                    {String(item.score?.display || item.status || '—')}
                  </Text>
                </View>
              )) : (
                <Text style={[styles.stateText, { color: colors.mutedForeground }]}>Previous meetings are not available.</Text>
              )}
            </View>
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16 },
  iconButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  topTitle: { alignItems: 'center' },
  eyebrow: { fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 1.3 },
  topHeading: { marginTop: 1, fontFamily: 'Outfit_700Bold', fontSize: 15 },
  matchHeader: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 12 },
  competition: { fontFamily: 'Outfit_600SemiBold', fontSize: 12 },
  statusRow: { marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  matchStatus: { fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 1 },
  statusDivider: { fontSize: 12 },
  matchTime: { fontFamily: 'Outfit_500Medium', fontSize: 11 },
  scoreboard: { marginHorizontal: 16, paddingHorizontal: 12, paddingVertical: 20, borderRadius: 22, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  alertControl: { marginHorizontal: 16, marginTop: 12, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(228,17,17,.22)', backgroundColor: 'rgba(228,17,17,.06)', flexDirection: 'row', alignItems: 'center', gap: 10 },
  teamColumn: { width: '30%', alignItems: 'center' },
  teamBadge: { width: 48, height: 48, borderRadius: 15, borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  teamLogo: { width: 38, height: 38 },
  teamName: { marginTop: 8, minHeight: 34, fontFamily: 'Outfit_600SemiBold', fontSize: 11, lineHeight: 16, textAlign: 'center' },
  scoreColumn: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  scoreText: { fontFamily: 'Outfit_800ExtraBold', fontSize: 25, textAlign: 'center' },
  versus: { fontFamily: 'Outfit_700Bold', fontSize: 17 },
  roundText: { marginTop: 6, fontFamily: 'Outfit_500Medium', fontSize: 9, textAlign: 'center' },
  sections: { paddingHorizontal: 16, paddingTop: 16, gap: 12 },
  streamPanel: { borderRadius: 18, borderWidth: 1, padding: 14 },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  sectionTitle: { flex: 1, fontFamily: 'Outfit_700Bold', fontSize: 14 },
  sourceCount: { fontFamily: 'Outfit_500Medium', fontSize: 10 },
  inlineState: { marginTop: 12, minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 9 },
  stateText: { marginTop: 8, fontFamily: 'Outfit_400Regular', fontSize: 11, lineHeight: 17 },
  noStream: { marginTop: 12, borderRadius: 12, padding: 12, flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  noStreamText: { flex: 1, fontFamily: 'Outfit_500Medium', fontSize: 10, lineHeight: 16 },
  watchButton: { minHeight: 43, borderRadius: 12, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  watchText: { flex: 1, color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 11 },
  infoCard: { borderRadius: 18, borderWidth: 1, padding: 14 },
  infoValue: { marginTop: 6, fontFamily: 'Outfit_600SemiBold', fontSize: 12 },
  stageRow: { minHeight: 40, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,.12)', flexDirection: 'row', alignItems: 'center', marginTop: 8, paddingTop: 8 },
  rowLabel: { fontFamily: 'Outfit_600SemiBold', fontSize: 11 },
  smallLabel: { marginTop: 2, fontFamily: 'Outfit_400Regular', fontSize: 9 },
  rowValue: { fontFamily: 'Outfit_700Bold', fontSize: 11 },
  lineupTeamHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingBottom: 6 },
  lineupTeamName: { fontFamily: 'Outfit_700Bold', fontSize: 13 },
  lineupTabs: { marginTop: 12, padding: 3, borderRadius: 13, flexDirection: 'row', gap: 4 },
  lineupTab: { flex: 1, minHeight: 34, paddingHorizontal: 8, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  lineupTabText: { fontFamily: 'Outfit_600SemiBold', fontSize: 9 },
  groupLabel: { fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 0.8 },
  playerRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 7 },
  jersey: { width: 36, height: 36, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  playerImage: { width: '100%', height: '100%' },
  jerseyText: { fontFamily: 'Outfit_700Bold', fontSize: 10 },
  playerName: { fontFamily: 'Outfit_600SemiBold', fontSize: 11 },
  playerPosition: { marginTop: 2, fontFamily: 'Outfit_400Regular', fontSize: 9 },
  playerStats: { marginTop: 2, fontFamily: 'Outfit_400Regular', fontSize: 9 },
  jerseyNumber: { fontFamily: 'Outfit_600SemiBold', fontSize: 10 },
  statRow: { minHeight: 36, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  statValue: { width: 42, fontFamily: 'Outfit_700Bold', fontSize: 11, textAlign: 'center' },
  statName: { flex: 1, fontFamily: 'Outfit_500Medium', fontSize: 10, textAlign: 'center' },
  historyRow: { minHeight: 38, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 6, paddingTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  historyTeams: { flex: 1, fontFamily: 'Outfit_500Medium', fontSize: 10 },
  eventMinute: { width: 38, fontFamily: 'Outfit_700Bold', fontSize: 10 },
  eventDescription: { flex: 1, fontFamily: 'Outfit_500Medium', fontSize: 10, lineHeight: 15 },
  standingRank: { width: 24, fontFamily: 'Outfit_700Bold', fontSize: 10 },
});
