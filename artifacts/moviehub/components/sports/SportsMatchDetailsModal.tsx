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
import {
  formatMatchTime,
  getMatchDetail,
  getMatchState,
  Match,
  SportsNewsItem,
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

function DetailRow({ label, value, colors }: { label: string; value: string; colors: ReturnType<typeof useColors> }) {
  if (!value) return null;
  return (
    <View style={[styles.detailRow, { borderTopColor: colors.border }]}>
      <Text style={[styles.smallLabel, { color: colors.mutedForeground }]}>{label}</Text>
      <Text style={[styles.detailRowValue, { color: colors.foreground }]}>{value}</Text>
    </View>
  );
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
  onNewsPress,
}: {
  visible: boolean;
  match: Match | null;
  onClose: () => void;
  onWatch: (stream: SportsStream) => void;
  onNewsPress: (news: SportsNewsItem) => void;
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
    refetchOnMount: 'always',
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
                  Match details are temporarily unavailable.
                </Text>
                <Pressable
                  onPress={() => void detailQuery.refetch()}
                  accessibilityRole="button"
                  style={[styles.retryButton, { backgroundColor: colors.secondary, borderColor: colors.border }]}
                >
                  <Text style={[styles.retryLabel, { color: colors.foreground }]}>Try again</Text>
                </Pressable>
              </View>
            ) : null}

            {details ? (
              <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Match details</Text>
                <DetailRow label="Venue" value={details.venue} colors={colors} />
                {details.stadium && details.stadium !== details.venue ? <DetailRow label="Stadium" value={details.stadium} colors={colors} /> : null}
                <DetailRow label="Competition group" value={details.competitionGroup} colors={colors} />
                <DetailRow label="Group" value={details.groupName} colors={colors} />
                <DetailRow label="Season" value={details.seasonNum} colors={colors} />
                <DetailRow label="Match clock" value={details.preciseGameTime} colors={colors} />
                {details.officials.length ? (
                  <View style={[styles.officialsBlock, { borderTopColor: colors.border }]}>
                    <Text style={[styles.smallLabel, { color: colors.mutedForeground }]}>OFFICIALS</Text>
                    {details.officials.map((official, index) => (
                      <View key={String(official.id || index)} style={styles.officialRow}>
                        <Text style={[styles.rowLabel, { color: colors.foreground }]}>{String(official.name || 'Official')}</Text>
                        <Text style={[styles.smallLabel, { color: colors.mutedForeground }]}>{String(official.role || '')}</Text>
                      </View>
                    ))}
                  </View>
                ) : null}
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
              <View style={styles.sectionTitleRow}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Players & formations</Text>
                {details ? <Text style={[styles.sourceCount, { color: colors.mutedForeground }]}>{details.match.home.lineups.length + details.match.away.lineups.length} players</Text> : null}
              </View>
              {detailQuery.isLoading ? (
                <View style={styles.inlineState}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={[styles.stateText, { color: colors.mutedForeground }]}>Loading team lineups…</Text>
                </View>
              ) : details?.match.home.lineups.length || details?.match.away.lineups.length ? (
                <>
                  <View style={[styles.lineupTabs, { backgroundColor: colors.secondary }]}>
                    {(['home', 'away'] as const).map((side) => {
                      const team = details.match[side];
                      const active = lineupSide === side;
                      return (
                        <Pressable
                          key={side}
                          onPress={() => setLineupSide(side)}
                          accessibilityRole="tab"
                          accessibilityState={{ selected: active }}
                          style={[styles.lineupTab, active ? { backgroundColor: colors.primary } : null]}
                        >
                          <Text style={[styles.lineupTabText, { color: active ? '#fff' : colors.mutedForeground }]} numberOfLines={1}>
                            {team.name}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  <TeamLineup team={selectedLineup} colors={colors} />
                </>
              ) : (
                <Text style={[styles.stateText, { color: colors.mutedForeground }]}>Player lineups and formations have not been published for this match.</Text>
              )}
            </View>

            <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.sectionTitleRow}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Match predictions</Text>
                {details?.predictions.length ? <Text style={[styles.sourceCount, { color: colors.mutedForeground }]}>{details.predictions.length} polls</Text> : null}
              </View>
              {details?.predictions.length ? details.predictions.map((prediction, predictionIndex) => {
                const options = Array.isArray(prediction.options) ? prediction.options : [];
                return (
                  <View key={String(prediction.id || predictionIndex)} style={[styles.predictionBlock, { borderTopColor: colors.border }]}>
                    <View style={styles.predictionHeading}>
                      <Text style={[styles.rowLabel, { color: colors.foreground }]}>{String(prediction.title || 'Prediction')}</Text>
                      {prediction.totalVotes ? <Text style={[styles.smallLabel, { color: colors.mutedForeground }]}>{String(prediction.totalVotes)} votes</Text> : null}
                    </View>
                    {options.map((option: Record<string, any>, optionIndex: number) => {
                      const percent = formatPercent(option.percentage);
                      return (
                        <View key={`${String(option.name || 'option')}-${optionIndex}`} style={styles.predictionOption}>
                          <View style={styles.predictionLabelRow}>
                            <Text style={[styles.rowLabel, { color: colors.foreground }]} numberOfLines={1}>{String(option.name || 'Option')}</Text>
                            <Text style={[styles.rowValue, { color: colors.mutedForeground }]}>{Math.round(percent)}%</Text>
                          </View>
                          <View style={[styles.predictionTrack, { backgroundColor: colors.secondary }]}>
                            <View style={[styles.predictionFill, { width: `${percent}%`, backgroundColor: colors.primary }]} />
                          </View>
                        </View>
                      );
                    })}
                  </View>
                );
              }) : (
                <Text style={[styles.stateText, { color: colors.mutedForeground }]}>Prediction data is not available for this match.</Text>
              )}
            </View>

            <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.sectionTitleRow}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Top performers</Text>
                {details?.topPerformers.length ? <Text style={[styles.sourceCount, { color: colors.mutedForeground }]}>{details.topPerformers.length} categories</Text> : null}
              </View>
              {details?.topPerformers.length ? details.topPerformers.map((performer, index) => (
                <View key={`${String(performer.category || 'performer')}-${index}`} style={[styles.performerBlock, { borderTopColor: colors.border }]}>
                  <Text style={[styles.groupLabel, { color: colors.mutedForeground }]}>{String(performer.category || 'PERFORMANCE')}</Text>
                  <View style={styles.performerSides}>
                    {(['home', 'away'] as const).map((side) => {
                      const person = objectValue(performer[side]);
                      const statsText = playerStats(person);
                      return (
                        <View key={side} style={styles.performerSide}>
                          <Text style={[styles.playerName, { color: colors.foreground }]} numberOfLines={1}>{String(person.name || person.shortName || 'No player listed')}</Text>
                          <Text style={[styles.playerPosition, { color: colors.mutedForeground }]} numberOfLines={1}>{String(person.position || (side === 'home' ? match.home.name : match.away.name))}</Text>
                          {statsText ? <Text style={[styles.playerStats, { color: colors.mutedForeground }]} numberOfLines={2}>{statsText}</Text> : null}
                        </View>
                      );
                    })}
                  </View>
                </View>
              )) : (
                <Text style={[styles.stateText, { color: colors.mutedForeground }]}>Top performer data is not available yet.</Text>
              )}
            </View>

            <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Team trends</Text>
              {details?.trends.length ? details.trends.slice(0, 6).map((trend, index) => {
                const percent = formatPercent(trend.percentage);
                return (
                  <View key={String(trend.id || index)} style={[styles.trendRow, { borderTopColor: colors.border }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.rowLabel, { color: colors.foreground }]}>{String(trend.text || trend.cause || 'Match trend')}</Text>
                      {percent > 0 ? (
                        <View style={[styles.trendTrack, { backgroundColor: colors.secondary }]}>
                          <View style={[styles.predictionFill, { width: `${percent}%`, backgroundColor: colors.primary }]} />
                        </View>
                      ) : null}
                    </View>
                    {percent > 0 ? <Text style={[styles.rowValue, { color: colors.mutedForeground }]}>{Math.round(percent)}%</Text> : null}
                  </View>
                );
              }) : (
                <Text style={[styles.stateText, { color: colors.mutedForeground }]}>Team trend data is not available.</Text>
              )}
            </View>

            <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.sectionTitleRow}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Unavailable players</Text>
                {details ? <Text style={[styles.sourceCount, { color: colors.mutedForeground }]}>{details.missingPlayers.home.length + details.missingPlayers.away.length} players</Text> : null}
              </View>
              {details && (details.missingPlayers.home.length || details.missingPlayers.away.length) ? (
                (['home', 'away'] as const).flatMap((side) =>
                  details.missingPlayers[side].map((player, index) => {
                    const injury = objectValue(player.injury);
                    const teamName = details.match[side].name;
                    return (
                      <View key={String(player.id || player.athleteId || `${side}-${index}`)} style={[styles.missingRow, { borderTopColor: colors.border }]}>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.playerName, { color: colors.foreground }]}>{String(player.name || player.shortName || 'Player')}</Text>
                          <Text style={[styles.playerPosition, { color: colors.mutedForeground }]}>
                            {teamName}{player.position ? ` · ${String(player.position)}` : ''}
                          </Text>
                        </View>
                        <View style={{ alignItems: 'flex-end' }}>
                          <Text style={[styles.rowValue, { color: colors.primary }]}>{String(injury.reason || player.status || 'Unavailable')}</Text>
                          {injury.expectedReturn ? <Text style={[styles.smallLabel, { color: colors.mutedForeground }]}>{String(injury.expectedReturn)}</Text> : null}
                        </View>
                      </View>
                    );
                  }),
                )
              ) : (
                <Text style={[styles.stateText, { color: colors.mutedForeground }]}>No unavailable players have been reported.</Text>
              )}
            </View>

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

            <View style={[styles.infoCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.sectionTitleRow}>
                <Text style={[styles.sectionTitle, { color: colors.foreground }]}>Match news</Text>
                {details?.news.length ? <Text style={[styles.sourceCount, { color: colors.mutedForeground }]}>{details.news.length}</Text> : null}
              </View>
              {details?.news.length ? details.news.map((item) => (
                <Pressable key={item.id} onPress={() => onNewsPress(item)} style={[styles.newsRow, { borderTopColor: colors.border }]}>
                  <Text style={[styles.newsTitle, { color: colors.foreground }]} numberOfLines={2}>{item.title}</Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.mutedForeground} />
                </Pressable>
              )) : (
                <Text style={[styles.stateText, { color: colors.mutedForeground }]}>No match-specific news has been published yet.</Text>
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
  retryButton: { alignSelf: 'flex-start', minHeight: 34, marginTop: 12, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  retryLabel: { fontFamily: 'Outfit_600SemiBold', fontSize: 10 },
  noStream: { marginTop: 12, borderRadius: 12, padding: 12, flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  noStreamText: { flex: 1, fontFamily: 'Outfit_500Medium', fontSize: 10, lineHeight: 16 },
  watchButton: { minHeight: 43, borderRadius: 12, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  watchText: { flex: 1, color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 11 },
  infoCard: { borderRadius: 18, borderWidth: 1, padding: 14 },
  infoValue: { marginTop: 6, fontFamily: 'Outfit_600SemiBold', fontSize: 12 },
  detailRow: { minHeight: 38, marginTop: 7, paddingTop: 7, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  detailRowValue: { flex: 1, fontFamily: 'Outfit_600SemiBold', fontSize: 11, textAlign: 'right' },
  officialsBlock: { marginTop: 9, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  officialRow: { marginTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  stageRow: { minHeight: 40, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,.12)', flexDirection: 'row', alignItems: 'center', marginTop: 8, paddingTop: 8 },
  rowLabel: { fontFamily: 'Outfit_600SemiBold', fontSize: 11 },
  smallLabel: { marginTop: 2, fontFamily: 'Outfit_400Regular', fontSize: 9 },
  rowValue: { fontFamily: 'Outfit_700Bold', fontSize: 11 },
  statRow: { minHeight: 36, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  statValue: { width: 42, fontFamily: 'Outfit_700Bold', fontSize: 11, textAlign: 'center' },
  statName: { flex: 1, fontFamily: 'Outfit_500Medium', fontSize: 10, textAlign: 'center' },
  lineupTabs: { marginTop: 12, borderRadius: 12, padding: 3, flexDirection: 'row', gap: 4 },
  lineupTab: { flex: 1, minHeight: 34, borderRadius: 9, paddingHorizontal: 7, alignItems: 'center', justifyContent: 'center' },
  lineupTabText: { fontFamily: 'Outfit_600SemiBold', fontSize: 9 },
  lineupTeamHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  lineupTeamName: { fontFamily: 'Outfit_700Bold', fontSize: 12 },
  groupLabel: { marginBottom: 5, fontFamily: 'Outfit_700Bold', fontSize: 8, letterSpacing: 1 },
  playerRow: { minHeight: 51, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 7, flexDirection: 'row', alignItems: 'center', gap: 9 },
  jersey: { width: 34, height: 34, borderRadius: 11, borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  playerImage: { width: 34, height: 34 },
  jerseyText: { fontFamily: 'Outfit_700Bold', fontSize: 9 },
  jerseyNumber: { fontFamily: 'Outfit_600SemiBold', fontSize: 9 },
  playerName: { fontFamily: 'Outfit_600SemiBold', fontSize: 10 },
  playerPosition: { marginTop: 2, fontFamily: 'Outfit_400Regular', fontSize: 9 },
  playerStats: { marginTop: 2, fontFamily: 'Outfit_400Regular', fontSize: 8 },
  predictionBlock: { marginTop: 11, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  predictionHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  predictionOption: { marginTop: 10 },
  predictionLabelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  predictionTrack: { height: 5, marginTop: 5, borderRadius: 3, overflow: 'hidden' },
  predictionFill: { height: '100%', borderRadius: 3 },
  performerBlock: { marginTop: 10, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth },
  performerSides: { marginTop: 6, flexDirection: 'row', gap: 12 },
  performerSide: { flex: 1, minWidth: 0 },
  trendRow: { minHeight: 44, marginTop: 7, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', gap: 12 },
  trendTrack: { width: '100%', height: 4, marginTop: 6, borderRadius: 2, overflow: 'hidden' },
  missingRow: { minHeight: 45, marginTop: 8, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  historyRow: { minHeight: 38, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 6, paddingTop: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  historyTeams: { flex: 1, fontFamily: 'Outfit_500Medium', fontSize: 10 },
  newsRow: { minHeight: 46, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 8, paddingTop: 8, flexDirection: 'row', alignItems: 'center', gap: 8 },
  newsTitle: { flex: 1, fontFamily: 'Outfit_600SemiBold', fontSize: 11, lineHeight: 16 },
});
