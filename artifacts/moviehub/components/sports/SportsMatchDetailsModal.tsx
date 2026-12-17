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

type Side = 'home' | 'away';
type Team = Match['home'];

const hasValue = (value: unknown) => value !== null && value !== undefined && String(value).trim() !== '';
const initials = (value: string) => value.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
const record = (value: unknown): Record<string, any> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, any> : {};

function playerStatus(player: Record<string, any>) {
  return String(player.status || (Number(player.statusCode) === 1 ? 'Starting' : '')).trim();
}

function playerImage(player: Record<string, any>) {
  const raw = typeof player.image === 'string' ? player.image : record(player.image).url;
  return typeof raw === 'string' && /^https?:\/\//i.test(raw) ? raw : '';
}

function TeamBadge({ team, size = 54 }: { team: Team; size?: number }) {
  const colors = useColors();
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [team.logo]);
  const hasLogo = !!team.logo && !imageFailed;
  return (
    <View style={[styles.crest, { width: size, height: size, borderRadius: size * 0.31, backgroundColor: team.color || colors.secondary, borderColor: colors.border }]}>
      {hasLogo ? <Image source={{ uri: team.logo }} onError={() => setImageFailed(true)} contentFit="contain" cachePolicy="disk" style={{ width: size * 0.76, height: size * 0.76 }} /> :
        <Text style={[styles.crestInitials, { color: colors.foreground }]}>{initials(team.name)}</Text>}
    </View>
  );
}

function SectionHeading({ icon, title, detail }: { icon: keyof typeof Ionicons.glyphMap; title: string; detail?: string }) {
  const colors = useColors();
  return (
    <View style={styles.sectionHeading}>
      <View style={[styles.sectionIcon, { backgroundColor: colors.secondary }]}>
        <Ionicons name={icon} size={15} color={colors.primary} />
      </View>
      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{title}</Text>
      {detail ? <Text style={[styles.sectionMeta, { color: colors.mutedForeground }]}>{detail}</Text> : null}
    </View>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  const colors = useColors();
  return <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>{children}</View>;
}

function TeamLineup({ team }: { team: Team }) {
  const colors = useColors();
  const players = team.lineups || [];
  const groups = [
    { title: 'Starting', items: players.filter((p) => /starting/i.test(playerStatus(p))) },
    { title: 'Substitutes', items: players.filter((p) => /substitute|bench/i.test(playerStatus(p))) },
    { title: 'Other listed', items: players.filter((p) => !/starting|substitute|bench|management|coach|staff|missing/i.test(playerStatus(p))) },
    { title: 'Staff', items: players.filter((p) => /management|coach|staff/i.test(playerStatus(p))) },
  ].filter((group) => group.items.length);

  return (
    <View style={{ marginTop: 16 }}>
      <View style={styles.lineupTeamHeader}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.lineupTeam, { color: colors.foreground }]}>{team.name}</Text>
          {[team.formation, team.lineupStatus].filter(Boolean).length > 0 ? (
            <Text style={[styles.micro, { color: colors.mutedForeground }]}>{[team.formation, team.lineupStatus].filter(Boolean).join(' · ')}</Text>
          ) : null}
        </View>
        <Text style={[styles.micro, { color: colors.mutedForeground }]}>{players.length} listed</Text>
      </View>
      {groups.length ? groups.map((group) => (
        <View key={group.title} style={{ marginTop: 16 }}>
          <Text style={[styles.overline, { color: colors.mutedForeground }]}>{group.title}</Text>
          {group.items.map((player, index) => {
            const image = playerImage(player);
            const number = hasValue(player.jerseyNumber) ? String(player.jerseyNumber) : '';
            const stats = Array.isArray(player.stats) ? player.stats.slice(0, 2).map((stat: Record<string, any>) => {
              const name = String(stat.name || '').trim();
              const value = String(stat.value ?? '').trim();
              return name && value ? `${name} ${value}` : '';
            }).filter(Boolean).join(' · ') : '';
            return (
              <View key={String(player.id || player.athleteId || `${group.title}-${index}`)} style={[styles.playerRow, { borderTopColor: colors.border }]}>
                <View style={[styles.playerPortrait, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
                  {image ? <Image source={{ uri: image }} contentFit="cover" cachePolicy="disk" style={styles.playerPhoto} /> :
                    <Text style={[styles.micro, { color: colors.mutedForeground }]}>{number || initials(String(player.name || ''))}</Text>}
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.playerName, { color: colors.foreground }]} numberOfLines={1}>{String(player.name || player.shortName || 'Player')}</Text>
                  <Text style={[styles.micro, { color: colors.mutedForeground }]} numberOfLines={1}>{String(player.formationSlot || player.position || playerStatus(player) || 'Position not listed')}</Text>
                  {stats ? <Text style={[styles.micro, { color: colors.mutedForeground }]} numberOfLines={1}>{stats}</Text> : null}
                </View>
                {number && image ? <Text style={[styles.micro, { color: colors.mutedForeground }]}>#{number}</Text> : null}
              </View>
            );
          })}
        </View>
      )) : <Text style={[styles.bodyCopy, { color: colors.mutedForeground }]}>Player lineups have not been published.</Text>}
    </View>
  );
}

function cleanSummary(item: Record<string, any>) {
  return Object.entries(item)
    .filter(([, value]) => ['string', 'number'].includes(typeof value) && String(value).trim())
    .slice(0, 4)
    .map(([key, value]) => `${key.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ')}: ${String(value)}`)
    .join(' · ');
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
  const [lineupSide, setLineupSide] = useState<Side>('home');
  const [selectedStream, setSelectedStream] = useState<string | null>(null);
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
    setSelectedStream(null);
  }, [match?.id]);

  if (!match) return null;

  const details = detailQuery.data;
  const currentMatch = details?.match || match;
  const state = getMatchState(currentMatch);
  const score = currentMatch.score || match.score;
  const stateLabel = state === 'live' ? currentMatch.gameTime || details?.preciseGameTime || currentMatch.shortStatus :
    state === 'upcoming' ? formatMatchTime(currentMatch.startTime) : currentMatch.shortStatus || currentMatch.status;
  const streams = details?.streams || [];
  const stats = (details?.stats || []).filter((item) => hasValue(item.home) || hasValue(item.away));
  const homePlayers = currentMatch.home.lineups || [];
  const awayPlayers = currentMatch.away.lineups || [];
  const lineupAvailable = homePlayers.length > 0 || awayPlayers.length > 0;
  const selectedLineup = currentMatch[lineupSide];
  const missingPlayers = details?.missingPlayers?.[lineupSide] || [];
  const events = [...(details?.events || [])].sort((a, b) => Number(a.sort || 0) - Number(b.sort || 0));
  const standings = details?.standings || [];
  const eventSide = (event: Record<string, any>) => {
    const side = String(event.teamSide || '').toUpperCase();
    return /HOME|SIDE_A/.test(side) ? currentMatch.home.name : /AWAY|SIDE_B/.test(side) ? currentMatch.away.name : '';
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
        <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close match details" hitSlop={10} style={({ pressed }) => [styles.closeButton, { backgroundColor: colors.secondary, opacity: pressed ? 0.65 : 1 }]}>
            <Ionicons name="chevron-back" size={20} color={colors.foreground} />
          </Pressable>
          <View style={styles.topTitle}>
            <Text style={[styles.topHeading, { color: colors.foreground }]}>Match center</Text>
            <Text style={[styles.topCaption, { color: colors.mutedForeground }]}>LIVE DATA FEED</Text>
          </View>
          <View style={styles.closeButton}><View style={[styles.feedMark, { backgroundColor: colors.primary }]} /></View>
        </View>

        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 28 }}
        >
          <View style={styles.hero}>
            <Text style={[styles.competition, { color: colors.mutedForeground }]} numberOfLines={1}>{currentMatch.competition}</Text>
            <View style={styles.statusLine}>
              {state === 'live' ? <View style={[styles.liveDot, { backgroundColor: colors.primary }]} /> : null}
              <Text style={[styles.statusText, { color: state === 'live' ? colors.primary : colors.mutedForeground }]}>
                {state === 'live' ? 'LIVE NOW' : state === 'upcoming' ? 'UPCOMING' : 'FULL TIME'}
              </Text>
              {hasValue(stateLabel) ? <Text style={[styles.timeLabel, { color: colors.mutedForeground }]}>{stateLabel}</Text> : null}
            </View>
          </View>

          <View style={[styles.scoreboard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <View style={styles.teamColumn}>
              <TeamBadge team={currentMatch.home} />
              <Text style={[styles.teamName, { color: colors.foreground }]} numberOfLines={2}>{currentMatch.home.name}</Text>
            </View>
            <View style={styles.scoreColumn}>
              {state === 'upcoming' ? (
                <Text style={[styles.versus, { color: colors.mutedForeground }]}>VS</Text>
              ) : (
                <Text style={[styles.scoreText, { color: colors.foreground }]} numberOfLines={1}>
                  {score?.display || (hasValue(score?.home) || hasValue(score?.away) ? `${score?.home ?? '–'}  —  ${score?.away ?? '–'}` : '—')}
                </Text>
              )}
              {hasValue(currentMatch.roundName) || hasValue(currentMatch.sport) ? (
                <Text style={[styles.roundText, { color: colors.mutedForeground }]} numberOfLines={1}>{currentMatch.roundName || currentMatch.sport}</Text>
              ) : null}
            </View>
            <View style={styles.teamColumn}>
              <TeamBadge team={currentMatch.away} />
              <Text style={[styles.teamName, { color: colors.foreground }]} numberOfLines={2}>{currentMatch.away.name}</Text>
            </View>
          </View>

          {state === 'upcoming' ? (
            <View style={[styles.alertControl, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.alertGlyph, { backgroundColor: colors.secondary }]}>
                <Ionicons name="notifications-outline" size={18} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.alertTitle, { color: colors.foreground }]}>Kickoff reminder</Text>
                <Text style={[styles.micro, { color: colors.mutedForeground }]}>Get a nudge when this fixture is near.</Text>
              </View>
              <MatchAlertButton match={match} apiAvailable={apiAvailable} />
            </View>
          ) : null}

          <View style={styles.sections}>
            <Card>
              <SectionHeading icon="radio-outline" title="Watch" detail={streams.length ? `${streams.length} ${streams.length === 1 ? 'feed' : 'feeds'}` : undefined} />
              {detailQuery.isLoading ? (
                <View style={[styles.loadingBlock, { backgroundColor: colors.secondary }]}>
                  <ActivityIndicator size="small" color={colors.primary} />
                  <Text style={[styles.bodyCopy, { color: colors.mutedForeground }]}>Checking this fixture’s available coverage</Text>
                </View>
              ) : streams.length ? (
                <View style={{ marginTop: 14, gap: 8 }}>
                  {streams.map((stream, index) => {
                    const active = selectedStream === stream.id;
                    return (
                      <Pressable
                        key={stream.id || `${stream.title}-${index}`}
                        onPress={() => {
                          setSelectedStream(stream.id);
                          onWatch(stream);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel={`Watch ${stream.title}${stream.quality ? `, ${stream.quality}` : ''}`}
                        style={({ pressed }) => [
                          styles.watchButton,
                          { backgroundColor: colors.primary, opacity: pressed ? 0.82 : 1 },
                          active ? { transform: [{ scale: 0.99 }] } : null,
                        ]}
                      >
                        <View style={[styles.playIcon, { backgroundColor: colors.primaryForeground }]}>
                          <Ionicons name="play" size={13} color={colors.primary} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.watchTitle, { color: colors.primaryForeground }]} numberOfLines={1}>{stream.title}</Text>
                          {[stream.quality, stream.language].filter(Boolean).length ? (
                            <Text style={[styles.watchMeta, { color: colors.primaryForeground }]} numberOfLines={1}>{[stream.quality, stream.language].filter(Boolean).join(' · ')}</Text>
                          ) : null}
                        </View>
                        <Ionicons name="chevron-forward" size={17} color={colors.primaryForeground} />
                      </Pressable>
                    );
                  })}
                </View>
              ) : (
                <View style={[styles.coverageEmpty, { backgroundColor: colors.secondary }]}>
                  <Ionicons name={detailQuery.isError ? 'cloud-offline-outline' : 'information-circle-outline'} size={18} color={colors.mutedForeground} />
                  <Text style={[styles.bodyCopy, { flex: 1, color: colors.mutedForeground }]}>
                    {detailQuery.isError ? 'Coverage could not be checked right now.' : 'No playable broadcast feed is listed for this fixture.'}
                  </Text>
                </View>
              )}
              {detailQuery.isError ? (
                <Pressable onPress={() => detailQuery.refetch()} accessibilityRole="button" style={styles.retry}>
                  <Ionicons name="refresh" size={14} color={colors.primary} />
                  <Text style={[styles.retryText, { color: colors.primary }]}>Try again</Text>
                </Pressable>
              ) : null}
            </Card>

            {detailQuery.isError ? (
              <View style={[styles.feedNotice, { borderColor: colors.border }]}>
                <Ionicons name="cloud-offline-outline" size={15} color={colors.mutedForeground} />
                <Text style={[styles.micro, { flex: 1, color: colors.mutedForeground }]}>Some match context could not be refreshed. The score above is from the fixture feed.</Text>
              </View>
            ) : null}

            {details?.venue || details?.stadium ? (
              <Card>
                <SectionHeading icon="location-outline" title="At the ground" />
                <Text style={[styles.venueName, { color: colors.foreground }]}>{details.venue || details.stadium}</Text>
                {details.venue && details.stadium && details.venue !== details.stadium ? (
                  <Text style={[styles.bodyCopy, { color: colors.mutedForeground }]}>{details.stadium}</Text>
                ) : null}
              </Card>
            ) : null}

            {details?.stages?.length ? (
              <Card>
                <SectionHeading icon="layers-outline" title="Match stages" />
                {details.stages.map((stage, index) => {
                  const label = String(stage.name || stage.shortName || '').trim();
                  const stageScore = hasValue(stage.homeScore) && hasValue(stage.awayScore) ? `${stage.homeScore} — ${stage.awayScore}` : '';
                  if (!label && !stageScore) return null;
                  return (
                    <View key={`${label || 'stage'}-${index}`} style={[styles.dataRow, { borderTopColor: colors.border }]}>
                      <Text style={[styles.rowLabel, { color: colors.foreground }]}>{label || 'Stage'}</Text>
                      <Text style={[styles.rowValue, { color: stage.isCurrent ? colors.primary : colors.foreground }]}>{stageScore || (stage.isEnded ? 'Complete' : '')}</Text>
                    </View>
                  );
                })}
              </Card>
            ) : null}

            {(events.length > 0 || detailQuery.isLoading) ? (
              <Card>
                <SectionHeading icon="pulse-outline" title="Match timeline" detail={events.length ? `${events.length} updates` : undefined} />
                {detailQuery.isLoading ? <View style={styles.inlineLoading}><ActivityIndicator size="small" color={colors.primary} /><Text style={[styles.bodyCopy, { color: colors.mutedForeground }]}>Syncing updates</Text></View> :
                  events.map((event, index) => {
                    const type = String(event.eventType || event.type || 'Match event').replace(/^(MATCH_EVENT_TYPE_|MATCH_PERIOD_|TEAM_SIDE_|STAT_TYPE_)/, '').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (x) => x.toUpperCase());
                    const description = [String(event.playerName || '').trim(), type, event.relatedPlayerName ? `for ${event.relatedPlayerName}` : '', eventSide(event)].filter(Boolean).join(' · ');
                    const time = hasValue(event.eventTime) ? `${event.eventTime}′` : '';
                    return (
                      <View key={`${String(event.sort || index)}-${String(event.eventType || 'event')}`} style={[styles.timelineRow, { borderTopColor: colors.border }]}>
                        <View style={[styles.timelineNode, { backgroundColor: colors.primary }]} />
                        <Text style={[styles.eventTime, { color: colors.primary }]}>{time}</Text>
                        <Text style={[styles.eventCopy, { color: colors.foreground }]} numberOfLines={2}>{description}</Text>
                      </View>
                    );
                  })}
              </Card>
            ) : null}

            {stats.length ? (
              <Card>
                <SectionHeading icon="stats-chart-outline" title="Match stats" detail={String(stats.length)} />
                {stats.map((stat, index) => (
                  <View key={`${stat.name}-${index}`} style={[styles.statRow, { borderTopColor: colors.border }]}>
                    <Text style={[styles.statValue, { color: colors.foreground }]}>{hasValue(stat.home) ? String(stat.home) : '–'}</Text>
                    <Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{stat.name}</Text>
                    <Text style={[styles.statValue, { color: colors.foreground }]}>{hasValue(stat.away) ? String(stat.away) : '–'}</Text>
                  </View>
                ))}
              </Card>
            ) : null}

            {lineupAvailable ? (
              <Card>
                <SectionHeading icon="people-outline" title="Team sheets" detail="From match feed" />
                <View style={[styles.lineupTabs, { backgroundColor: colors.secondary }]}>
                  {(['home', 'away'] as const).map((side) => {
                    const active = lineupSide === side;
                    return (
                      <Pressable key={side} onPress={() => setLineupSide(side)} accessibilityRole="button" accessibilityState={{ selected: active }}
                        style={[styles.lineupTab, active ? { backgroundColor: colors.card } : null]}>
                        <Text style={[styles.lineupTabText, { color: active ? colors.foreground : colors.mutedForeground }]} numberOfLines={1}>
                          {side === 'home' ? currentMatch.home.name : currentMatch.away.name}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                <TeamLineup team={selectedLineup} />
                {missingPlayers.length ? (
                  <View style={{ marginTop: 18 }}>
                    <Text style={[styles.overline, { color: colors.mutedForeground }]}>UNAVAILABLE</Text>
                    {missingPlayers.map((player, index) => {
                      const name = String(player.name || player.playerName || player.reason || '').trim();
                      return name ? <Text key={String(player.id || player.playerId || index)} style={[styles.bodyCopy, { color: colors.foreground, marginTop: 7 }]}>{name}</Text> : null;
                    })}
                  </View>
                ) : null}
              </Card>
            ) : null}

            {standings.length ? (
              <Card>
                <SectionHeading icon="podium-outline" title="Standings" detail={`${standings.length} listed`} />
                {standings.map((row, index) => {
                  const name = String(row.localTeamName || row.teamName || row.name || '').trim();
                  if (!name) return null;
                  return (
                    <View key={String(row.teamId || name || index)} style={[styles.dataRow, { borderTopColor: colors.border }]}>
                      <Text style={[styles.rank, { color: colors.mutedForeground }]}>{String(row.rank || index + 1)}</Text>
                      <Text style={[styles.rowLabel, { flex: 1, color: colors.foreground }]} numberOfLines={1}>{name}</Text>
                      <Text style={[styles.rowValue, { color: colors.foreground }]}>{hasValue(row.points) ? `${row.points} pts` : hasValue(row.played) ? String(row.played) : ''}</Text>
                    </View>
                  );
                })}
              </Card>
            ) : null}

            {details?.officials?.length ? (
              <Card>
                <SectionHeading icon="clipboard-outline" title="Officials" />
                {details.officials.map((official, index) => {
                  const name = String(official.name || official.officialName || official.personName || '').trim();
                  const role = String(official.role || official.position || official.type || '').trim();
                  if (!name && !role) return null;
                  return <View key={String(official.id || `${name}-${index}`)} style={[styles.dataRow, { borderTopColor: colors.border }]}><Text style={[styles.rowLabel, { color: colors.foreground }]}>{name || role}</Text>{name && role ? <Text style={[styles.rowValue, { color: colors.mutedForeground }]}>{role}</Text> : null}</View>;
                })}
              </Card>
            ) : null}

            {details?.headToHead?.length ? (
              <Card>
                <SectionHeading icon="git-compare-outline" title="Previous meetings" />
                {details.headToHead.slice(0, 4).map((item, index) => {
                  const home = String(item.home?.name || '').trim();
                  const away = String(item.away?.name || '').trim();
                  const result = String(item.score?.display || item.status || '').trim();
                  if (!home && !away && !result) return null;
                  return <View key={String(item.id || index)} style={[styles.dataRow, { borderTopColor: colors.border }]}><Text style={[styles.rowLabel, { color: colors.foreground, flex: 1 }]} numberOfLines={1}>{[home, away].filter(Boolean).join(' · ')}</Text><Text style={[styles.rowValue, { color: colors.mutedForeground }]}>{result}</Text></View>;
                })}
              </Card>
            ) : null}

            {details?.trends?.length ? (
              <Card>
                <SectionHeading icon="trending-up-outline" title="Feed notes" />
                {details.trends.slice(0, 5).map((item, index) => {
                  const summary = cleanSummary(record(item));
                  return summary ? <Text key={String(item.id || index)} style={[styles.bodyCopy, { color: colors.mutedForeground, marginTop: 9 }]}>{summary}</Text> : null;
                })}
              </Card>
            ) : null}

            {details?.topPerformers?.length ? (
              <Card>
                <SectionHeading icon="ribbon-outline" title="Top performers" />
                {details.topPerformers.slice(0, 4).map((item, index) => {
                  const summary = cleanSummary(record(item));
                  return summary ? <Text key={String(item.id || index)} style={[styles.bodyCopy, { color: colors.foreground, marginTop: 10 }]}>{summary}</Text> : null;
                })}
              </Card>
            ) : null}

            {details?.predictions?.length ? (
              <Card>
                <SectionHeading icon="analytics-outline" title="Feed predictions" />
                {details.predictions.slice(0, 4).map((item, index) => {
                  const summary = cleanSummary(record(item));
                  return summary ? <Text key={String(item.id || index)} style={[styles.bodyCopy, { color: colors.mutedForeground, marginTop: 9 }]}>{summary}</Text> : null;
                })}
              </Card>
            ) : null}

            {details?.odds?.length ? (
              <Card>
                <SectionHeading icon="swap-horizontal-outline" title="Market data" />
                {details.odds.slice(0, 5).map((item, index) => {
                  const summary = cleanSummary(record(item));
                  return summary ? <Text key={String(item.id || item.marketId || index)} style={[styles.bodyCopy, { color: colors.mutedForeground, marginTop: 9 }]}>{summary}</Text> : null;
                })}
              </Card>
            ) : null}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: { minHeight: 60, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 18 },
  closeButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19 },
  topTitle: { alignItems: 'center' },
  topHeading: { fontFamily: 'Outfit_700Bold', fontSize: 15, letterSpacing: 0.1 },
  topCaption: { marginTop: 2, fontFamily: 'Outfit_700Bold', fontSize: 8, letterSpacing: 1.25 },
  feedMark: { width: 7, height: 7, borderRadius: 4 },
  hero: { paddingHorizontal: 21, paddingTop: 22, paddingBottom: 13 },
  competition: { fontFamily: 'Outfit_600SemiBold', fontSize: 12 },
  statusLine: { marginTop: 9, minHeight: 15, flexDirection: 'row', alignItems: 'center', gap: 7 },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 1.1 },
  timeLabel: { marginLeft: 4, fontFamily: 'Outfit_500Medium', fontSize: 11 },
  scoreboard: { marginHorizontal: 16, paddingHorizontal: 12, paddingVertical: 19, borderRadius: 22, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  teamColumn: { width: '29%', alignItems: 'center' },
  crest: { borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  crestInitials: { fontFamily: 'Outfit_700Bold', fontSize: 11 },
  teamName: { marginTop: 9, minHeight: 34, fontFamily: 'Outfit_600SemiBold', fontSize: 11, lineHeight: 15, textAlign: 'center' },
  scoreColumn: { flex: 1, alignItems: 'center', paddingHorizontal: 3 },
  scoreText: { fontFamily: 'Outfit_800ExtraBold', fontSize: 26, letterSpacing: -0.8, textAlign: 'center' },
  versus: { fontFamily: 'Outfit_700Bold', fontSize: 17, letterSpacing: 1 },
  roundText: { marginTop: 6, fontFamily: 'Outfit_500Medium', fontSize: 9, textAlign: 'center' },
  alertControl: { marginHorizontal: 16, marginTop: 11, padding: 11, borderRadius: 17, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 11 },
  alertGlyph: { width: 37, height: 37, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  alertTitle: { fontFamily: 'Outfit_700Bold', fontSize: 12 },
  micro: { marginTop: 3, fontFamily: 'Outfit_400Regular', fontSize: 10, lineHeight: 15 },
  sections: { paddingHorizontal: 16, paddingTop: 16, gap: 11 },
  card: { borderRadius: 19, borderWidth: 1, padding: 14 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 28 },
  sectionIcon: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { flex: 1, fontFamily: 'Outfit_700Bold', fontSize: 14 },
  sectionMeta: { fontFamily: 'Outfit_500Medium', fontSize: 10 },
  loadingBlock: { minHeight: 56, marginTop: 14, borderRadius: 13, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 13 },
  bodyCopy: { fontFamily: 'Outfit_400Regular', fontSize: 11, lineHeight: 17 },
  coverageEmpty: { marginTop: 14, borderRadius: 13, minHeight: 55, flexDirection: 'row', alignItems: 'center', padding: 12, gap: 9 },
  watchButton: { minHeight: 54, borderRadius: 13, paddingHorizontal: 11, flexDirection: 'row', alignItems: 'center', gap: 10 },
  playIcon: { width: 30, height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  watchTitle: { fontFamily: 'Outfit_700Bold', fontSize: 12 },
  watchMeta: { marginTop: 2, opacity: 0.82, fontFamily: 'Outfit_500Medium', fontSize: 9 },
  retry: { marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', paddingVertical: 3 },
  retryText: { fontFamily: 'Outfit_700Bold', fontSize: 11 },
  feedNotice: { borderRadius: 12, borderWidth: 1, padding: 11, flexDirection: 'row', alignItems: 'center', gap: 9 },
  venueName: { marginTop: 12, fontFamily: 'Outfit_700Bold', fontSize: 15 },
  dataRow: { minHeight: 42, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 9, paddingTop: 10, flexDirection: 'row', alignItems: 'center', gap: 9 },
  rowLabel: { fontFamily: 'Outfit_600SemiBold', fontSize: 11 },
  rowValue: { fontFamily: 'Outfit_700Bold', fontSize: 11 },
  inlineLoading: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingTop: 14 },
  timelineRow: { minHeight: 47, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 9, paddingTop: 11, flexDirection: 'row', alignItems: 'center', gap: 9 },
  timelineNode: { width: 6, height: 6, borderRadius: 3 },
  eventTime: { width: 31, fontFamily: 'Outfit_700Bold', fontSize: 10 },
  eventCopy: { flex: 1, fontFamily: 'Outfit_500Medium', fontSize: 11, lineHeight: 16 },
  statRow: { minHeight: 40, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 8, paddingTop: 9, flexDirection: 'row', alignItems: 'center' },
  statValue: { width: 42, fontFamily: 'Outfit_700Bold', fontSize: 12, textAlign: 'center' },
  statLabel: { flex: 1, fontFamily: 'Outfit_500Medium', fontSize: 10, textAlign: 'center' },
  lineupTabs: { marginTop: 13, padding: 3, borderRadius: 13, flexDirection: 'row', gap: 4 },
  lineupTab: { flex: 1, minHeight: 35, paddingHorizontal: 8, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  lineupTabText: { fontFamily: 'Outfit_600SemiBold', fontSize: 10 },
  lineupTeamHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  lineupTeam: { fontFamily: 'Outfit_700Bold', fontSize: 13 },
  overline: { fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 0.85 },
  playerRow: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 8 },
  playerPortrait: { width: 34, height: 34, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  playerPhoto: { width: '100%', height: '100%' },
  playerName: { fontFamily: 'Outfit_600SemiBold', fontSize: 11 },
  rank: { width: 23, fontFamily: 'Outfit_600SemiBold', fontSize: 10 },
});
