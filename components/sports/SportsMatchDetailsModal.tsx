import React, { useEffect, useState } from 'react';
import {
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
import SportsMatchMiniPlayer from '@/components/sports/SportsMatchMiniPlayer';
import {
  formatMatchTime,
  getMatchDetail,
  getMatchState,
  Match,
  SportsStream,
} from '@/lib/sports';

type TabKey = 'overview' | 'stats' | 'lineups' | 'h2h' | 'table';
type Side = 'home' | 'away';
type Team = Match['home'];
type AnyRecord = Record<string, any>;

const tabs: { key: TabKey; label: string }[] = [
  { key: 'overview', label: 'Overview' },
  { key: 'stats', label: 'Stats' },
  { key: 'lineups', label: 'Lineups' },
  { key: 'h2h', label: 'H2H' },
  { key: 'table', label: 'Table' },
];
const hasValue = (value: unknown) => value !== null && value !== undefined && String(value).trim() !== '';
const initials = (value: string) => value.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
const record = (value: unknown): AnyRecord => value && typeof value === 'object' && !Array.isArray(value) ? value as AnyRecord : {};
const displayValue = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : '';

function playerStatus(player: AnyRecord) {
  return String(player.status || (Number(player.statusCode) === 1 ? 'Starting' : '')).trim();
}

function playerImage(player: AnyRecord) {
  const raw = typeof player.image === 'string' ? player.image : record(player.image).url;
  const photo = typeof player.photo === 'string' ? player.photo : record(player.photo).url;
  const uri = raw || photo;
  return typeof uri === 'string' && /^https?:\/\//i.test(uri) ? uri : '';
}

function TeamBadge({ team, size = 50 }: { team: Team; size?: number }) {
  const colors = useColors();
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [team.logo]);
  return (
    <View style={[styles.crest, { width: size, height: size, borderRadius: size * 0.31, backgroundColor: team.color || colors.secondary, borderColor: colors.border }]}>
      {team.logo && !imageFailed
        ? <Image source={{ uri: team.logo }} onError={() => setImageFailed(true)} contentFit="contain" cachePolicy="disk" style={{ width: size * 0.76, height: size * 0.76 }} />
        : <Text style={[styles.crestInitials, { color: colors.foreground }]}>{initials(team.name)}</Text>}
    </View>
  );
}

function Card({ children }: { children: React.ReactNode }) {
  const colors = useColors();
  return <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>{children}</View>;
}

function SectionHeading({ icon, title, detail }: { icon: keyof typeof Ionicons.glyphMap; title: string; detail?: string }) {
  const colors = useColors();
  return (
    <View style={styles.sectionHeading}>
      <View style={[styles.sectionIcon, { backgroundColor: colors.secondary }]}><Ionicons name={icon} size={15} color={colors.primary} /></View>
      <Text style={[styles.sectionTitle, { color: colors.foreground }]}>{title}</Text>
      {detail ? <Text style={[styles.sectionMeta, { color: colors.mutedForeground }]}>{detail}</Text> : null}
    </View>
  );
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  const colors = useColors();
  return (
    <View style={[styles.emptyState, { backgroundColor: colors.secondary }]}>
      <View style={[styles.emptyIcon, { backgroundColor: colors.card }]}><Ionicons name="radio-outline" size={17} color={colors.mutedForeground} /></View>
      <View style={{ flex: 1 }}>
        <Text style={[styles.emptyTitle, { color: colors.foreground }]}>{title}</Text>
        <Text style={[styles.body, { color: colors.mutedForeground }]}>{detail}</Text>
      </View>
    </View>
  );
}

function InfoRows({ items }: { items: { label: string; value: string }[] }) {
  const colors = useColors();
  return <View>{items.map((item, index) => (
    <View key={`${item.label}-${index}`} style={[styles.dataRow, { borderTopColor: colors.border }]}>
      <Text style={[styles.rowLabel, { color: colors.foreground, flex: 1 }]}>{item.label}</Text>
      <Text style={[styles.rowValue, { color: colors.mutedForeground, flexShrink: 1, textAlign: 'right' }]}>{item.value}</Text>
    </View>
  ))}</View>;
}

function summarize(item: AnyRecord) {
  return Object.entries(item)
    .filter(([, value]) => ['string', 'number'].includes(typeof value) && String(value).trim())
    .slice(0, 5)
    .map(([key, value]) => `${key.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ')}: ${String(value)}`)
    .join(' · ');
}

function positionGroup(player: AnyRecord) {
  const raw = `${player.position || ''} ${player.positionName || ''} ${player.formationSlot || ''}`.toLowerCase();
  if (/\b(gk|goalkeeper|keeper)\b/.test(raw) || /^1(?:$|[.:])/i.test(String(player.formationSlot || ''))) return 'keeper';
  if (/\b(cb|lb|rb|defen[cs]e|defender|back)\b/.test(raw)) return 'defence';
  if (/\b(dm|cm|am|midfielder|midfield)\b/.test(raw)) return 'midfield';
  if (/\b(st|cf|fw|forward|striker|winger|attack)\b/.test(raw)) return 'attack';
  return '';
}

function formationRows(team: Team, starters: AnyRecord[]): AnyRecord[][] {
  const formationParts = String(team.formation || '').match(/\d+/g) || [];
  const compactFormation = formationParts.length === 1 && formationParts[0].length > 1 && formationParts[0].length <= 5;
  const formation = (compactFormation ? formationParts[0].split('') : formationParts)
    .map(Number)
    .filter((part) => part > 0);
  const positionedPlayers = starters.map((player) => ({ player, group: positionGroup(player) }));
  if (positionedPlayers.length && positionedPlayers.every((item) => item.group)) {
    const ordered = ['attack', 'midfield', 'defence', 'keeper'];
    return ordered
      .map((group) => positionedPlayers.filter((item) => item.group === group).map((item) => item.player))
      .filter((row) => row.length);
  }
  if (formation.length && starters.length >= formation.reduce((sum, count) => sum + count, 0)) {
    const defensiveToAttackingRows: AnyRecord[][] = [];
    const keeper = starters.slice(0, 1);
    let offset = keeper.length;
    formation.forEach((count) => {
      defensiveToAttackingRows.push(starters.slice(offset, offset + count));
      offset += count;
    });
    return [
      ...defensiveToAttackingRows.reverse(),
      ...keeper.map((player) => [player]),
    ].filter((row) => row.length);
  }
  return [];
}

function FieldPlayer({ player }: { player: AnyRecord }) {
  const colors = useColors();
  const image = playerImage(player);
  const number = hasValue(player.jerseyNumber) ? String(player.jerseyNumber) : '';
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [image]);
  return (
    <View style={styles.fieldPlayer}>
      <View style={[styles.fieldPortrait, { backgroundColor: colors.card, borderColor: colors.sportsPitchLine }]}>
        {image && !imageFailed
          ? <Image source={{ uri: image }} onError={() => setImageFailed(true)} contentFit="cover" cachePolicy="disk" style={styles.fieldPhoto} />
          :
          <Text style={[styles.fieldNumber, { color: colors.foreground }]}>{number || initials(String(player.name || player.shortName || ''))}</Text>}
      </View>
      <Text
        style={[styles.fieldName, { color: colors.foreground, textShadowColor: colors.sportsPitchShadow }]}
        numberOfLines={1}
      >
        {String(player.shortName || player.name || '')}
      </Text>
    </View>
  );
}

function FootballPitch({ team }: { team: Team }) {
  const colors = useColors();
  const players = (team.lineups || []) as AnyRecord[];
  const starters = players.filter((player) => /starting|starter|lineup/i.test(playerStatus(player)));
  const rows = formationRows(team, starters);
  if (!rows.length) return <EmptyState title="Pitch positions unavailable" detail="The provider has not supplied a usable formation or player position order for this team." />;
  return (
    <View style={[styles.pitch, { backgroundColor: colors.sportsPitch, borderColor: colors.sportsPitchLine }]}>
      <View style={[styles.pitchHalf, { borderColor: colors.sportsPitchLine }]} />
      <View style={[styles.pitchCenterCircle, { borderColor: colors.sportsPitchLine }]} />
      <View style={[styles.pitchBoxTop, { borderColor: colors.sportsPitchLine }]} />
      <View style={[styles.pitchBoxBottom, { borderColor: colors.sportsPitchLine }]} />
      <View style={[styles.pitchGoalTop, { borderColor: colors.sportsPitchLine }]} />
      <View style={[styles.pitchGoalBottom, { borderColor: colors.sportsPitchLine }]} />
      <View style={styles.pitchRows}>
        {rows.map((row, index) => (
          <View key={`pitch-row-${index}`} style={styles.pitchRow}>
            {row.map((player, playerIndex) => <FieldPlayer key={String(player.id || player.athleteId || `${index}-${playerIndex}`)} player={player} />)}
          </View>
        ))}
      </View>
    </View>
  );
}

function PlayerList({ team }: { team: Team }) {
  const colors = useColors();
  const players = (team.lineups || []) as AnyRecord[];
  const groups = [
    { title: 'Starting XI', items: players.filter((player) => /starting|starter|lineup/i.test(playerStatus(player))) },
    { title: 'Substitutes', items: players.filter((player) => /substitute|bench/i.test(playerStatus(player))) },
    { title: 'Other listed', items: players.filter((player) => !/starting|starter|lineup|substitute|bench|management|coach|staff|missing/i.test(playerStatus(player))) },
    { title: 'Staff', items: players.filter((player) => /management|coach|staff/i.test(playerStatus(player))) },
  ].filter((group) => group.items.length);
  if (!players.length) return <EmptyState title="Lineups not published" detail="The provider has not listed players for this fixture." />;
  return <View style={{ marginTop: 14 }}>
    {groups.map((group) => <View key={group.title} style={{ marginTop: 12 }}>
      <Text style={[styles.overline, { color: colors.mutedForeground }]}>{group.title}</Text>
      {group.items.map((player, index) => {
        const image = playerImage(player);
        const number = hasValue(player.jerseyNumber) ? String(player.jerseyNumber) : '';
        const subline = [displayValue(player.formationSlot), displayValue(player.position), playerStatus(player)].filter(Boolean).join(' · ');
        return <View key={String(player.id || player.athleteId || `${group.title}-${index}`)} style={[styles.playerRow, { borderTopColor: colors.border }]}>
          <View style={[styles.listPortrait, { backgroundColor: colors.secondary, borderColor: colors.border }]}>
            {image ? <Image source={{ uri: image }} contentFit="cover" cachePolicy="disk" style={styles.listPhoto} /> :
              <Text style={[styles.micro, { color: colors.mutedForeground }]}>{number || initials(String(player.name || player.shortName || ''))}</Text>}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.playerName, { color: colors.foreground }]} numberOfLines={1}>{String(player.name || player.shortName || 'Player')}</Text>
            {subline ? <Text style={[styles.micro, { color: colors.mutedForeground }]} numberOfLines={1}>{subline}</Text> : null}
          </View>
          {number ? <Text style={[styles.micro, { color: colors.mutedForeground }]}>#{number}</Text> : null}
        </View>;
      })}
    </View>)}
  </View>;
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
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [lineupSide, setLineupSide] = useState<Side>('home');
  const detailQuery = useQuery({
    queryKey: ['sports', 'match-detail', match?.id],
    queryFn: ({ signal }) => {
      if (!match) throw new Error('Match not selected.');
      return getMatchDetail(match.id, signal, match);
    },
    enabled: visible && !!match,
    staleTime: 15_000,
    refetchInterval: visible && match
      ? (query) => getMatchState(query.state.data?.match || match) === 'completed' ? false : 30_000
      : false,
    refetchOnReconnect: true,
    retry: 1,
  });
  useEffect(() => {
    setActiveTab('overview');
    setLineupSide('home');
  }, [match?.id]);
  if (!match) return null;

  const details = detailQuery.data;
  const currentMatch = details?.match || match;
  const state = getMatchState(currentMatch);
  const score = currentMatch.score || match.score;
  const streams = details?.streams || [];
  const events = [...(details?.events || [])].sort((a, b) => Number(a.sort || 0) - Number(b.sort || 0));
  const stats = (details?.stats || []).filter((item) => hasValue(item.home) || hasValue(item.away));
  const selectedTeam = currentMatch[lineupSide];
  const missingPlayers = details?.missingPlayers?.[lineupSide] || [];
  const live = state === 'live';
  const football = Number(currentMatch.matchType) === 1;
  const goals = events.flatMap((event) => {
    const type = String(event.eventType || event.type || '');
    if (!/\b(goal|own goal|penalty scored)\b/i.test(type)) return [];
    const side = String(event.teamSide || '').toUpperCase();
    const teamSide = /HOME|SIDE_A/.test(side) ? 'home' : /AWAY|SIDE_B/.test(side) ? 'away' : '';
    const name = String(event.playerName || '').trim();
    if (!teamSide || !name) return [];
    const time = hasValue(event.eventTime) ? `${event.eventTime}′` : '';
    const ownGoal = /own goal/i.test(type) ? 'OG' : '';
    return [{ teamSide, text: [name, ownGoal, time].filter(Boolean).join(' ') }];
  });
  const eventSide = (event: AnyRecord) => {
    const side = String(event.teamSide || '').toUpperCase();
    return /HOME|SIDE_A/.test(side) ? currentMatch.home.name : /AWAY|SIDE_B/.test(side) ? currentMatch.away.name : '';
  };
  const eventLabel = (event: AnyRecord) => {
    const type = String(event.eventType || event.type || 'Match update').replace(/^(MATCH_EVENT_TYPE_|MATCH_PERIOD_|TEAM_SIDE_|STAT_TYPE_)/, '').replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
    return [String(event.playerName || '').trim(), type, event.relatedPlayerName ? `for ${event.relatedPlayerName}` : '', eventSide(event)].filter(Boolean).join(' · ');
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
        <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close match details" testID="match-details-close" hitSlop={10} style={({ pressed }) => [styles.iconButton, { backgroundColor: colors.secondary, opacity: pressed ? 0.65 : 1 }]}>
            <Ionicons name="chevron-back" size={21} color={colors.foreground} />
          </Pressable>
          <View style={styles.topTitle}>
            <Text style={[styles.topHeading, { color: colors.foreground }]}>MATCH CENTRE</Text>
            <Text style={[styles.topCaption, { color: colors.mutedForeground }]}>{live ? 'LIVE BROADCAST COMPANION' : 'FIXTURE CENTRE'}</Text>
          </View>
          <Pressable onPress={() => detailQuery.refetch()} accessibilityRole="button" accessibilityLabel="Refresh match details" testID="match-details-refresh" hitSlop={8} style={({ pressed }) => [styles.refreshButton, { backgroundColor: colors.secondary, opacity: pressed ? 0.6 : 1 }]}>
            <Ionicons name="refresh" size={17} color={colors.foreground} />
          </Pressable>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) + 24 }}>
          <View style={styles.hero}>
            <Text style={[styles.competition, { color: colors.mutedForeground }]} numberOfLines={1}>{[currentMatch.competition, currentMatch.roundName].filter(Boolean).join('  ·  ')}</Text>
          <View style={[styles.scoreboard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.teamColumn}>
                <TeamBadge team={currentMatch.home} />
                <Text style={[styles.teamName, { color: colors.foreground }]} numberOfLines={2}>{currentMatch.home.name}</Text>
              </View>
              <View style={styles.scoreColumn}>
                <Text style={[styles.scoreText, { color: colors.foreground }]} numberOfLines={1}>
                  {state === 'upcoming' ? 'VS' : score?.display || (hasValue(score?.home) || hasValue(score?.away) ? `${score?.home ?? '–'}  —  ${score?.away ?? '–'}` : '—')}
                </Text>
                <View style={styles.liveStatus}>
                  {live ? <View style={[styles.liveDot, { backgroundColor: colors.primary }]} /> : null}
                  <Text style={[styles.statusText, { color: live ? colors.primary : colors.mutedForeground }]}>{live ? currentMatch.gameTime || details?.preciseGameTime || currentMatch.shortStatus || 'LIVE' : state === 'upcoming' ? formatMatchTime(currentMatch.startTime) : currentMatch.shortStatus || currentMatch.status}</Text>
                </View>
              </View>
              <View style={styles.teamColumn}>
                <TeamBadge team={currentMatch.away} />
                <Text style={[styles.teamName, { color: colors.foreground }]} numberOfLines={2}>{currentMatch.away.name}</Text>
              </View>
            </View>
            {goals.length ? <View style={[styles.scoringSummary, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={styles.scorerColumn}>
                {goals.filter((goal) => goal.teamSide === 'home').map((goal, index) => <Text key={`home-goal-${index}`} style={[styles.scorerText, { color: colors.foreground }]} numberOfLines={1}>{goal.text}</Text>)}
              </View>
              <Ionicons name="football-outline" size={17} color={colors.mutedForeground} />
              <View style={[styles.scorerColumn, { alignItems: 'flex-end' }]}>
                {goals.filter((goal) => goal.teamSide === 'away').map((goal, index) => <Text key={`away-goal-${index}`} style={[styles.scorerText, { color: colors.foreground, textAlign: 'right' }]} numberOfLines={1}>{goal.text}</Text>)}
              </View>
            </View> : null}
            {details?.seasonNum ? <Text style={[styles.seasonLabel, { color: colors.mutedForeground }]}>Season {details.seasonNum}</Text> : null}
          </View>

          <View style={styles.miniPlayerContainer}>
            <SportsMatchMiniPlayer
              match={currentMatch}
              streams={streams}
              live={live}
              upcoming={state === 'upcoming'}
              loading={detailQuery.isLoading}
              onWatch={onWatch}
            />
          </View>

          <View style={[styles.tabBar, { borderBottomColor: colors.border }]}>
            {tabs.map((tab) => {
              const active = activeTab === tab.key;
              return <Pressable key={tab.key} onPress={() => setActiveTab(tab.key)} accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={`${tab.label} tab`} testID={`match-tab-${tab.key}`} style={styles.tabButton}>
                <Text style={[styles.tabLabel, { color: active ? colors.foreground : colors.mutedForeground }]}>{tab.label}</Text>
                {active ? <View style={[styles.tabIndicator, { backgroundColor: colors.sportsAccent }]} /> : null}
              </Pressable>;
            })}
          </View>

          <View style={styles.tabContent} accessibilityRole="tabpanel" testID={`match-panel-${activeTab}`}>
            {activeTab === 'overview' ? <View style={styles.stack}>
              {state === 'upcoming' ? <View style={[styles.alertControl, { backgroundColor: colors.card, borderColor: colors.border }]}>
                <View style={[styles.alertGlyph, { backgroundColor: colors.secondary }]}><Ionicons name="notifications-outline" size={17} color={colors.primary} /></View>
                <View style={{ flex: 1 }}><Text style={[styles.alertTitle, { color: colors.foreground }]}>Kickoff reminder</Text><Text style={[styles.micro, { color: colors.mutedForeground }]}>Get a nudge before the match.</Text></View>
                <MatchAlertButton match={match} apiAvailable={apiAvailable} />
              </View> : null}
              {events.length ? <Card><SectionHeading icon="pulse-outline" title="Match timeline" detail={`${events.length} updates`} />
                {events.map((event, index) => <View key={`${String(event.id || event.sort || index)}`} style={[styles.timelineRow, { borderTopColor: colors.border }]}>
                  <View style={[styles.timelineNode, { backgroundColor: colors.primary }]} />
                  <Text style={[styles.eventTime, { color: colors.primary }]}>{hasValue(event.eventTime) ? `${event.eventTime}′` : '—'}</Text>
                  <Text style={[styles.eventCopy, { color: colors.foreground }]} numberOfLines={3}>{eventLabel(event)}</Text>
                </View>)}
              </Card> : <Card><SectionHeading icon="pulse-outline" title="Match timeline" /><EmptyState title="No match events yet" detail="Scoring and match updates will appear here when supplied by the feed." /></Card>}
              {details?.venue || details?.stadium ? <Card><SectionHeading icon="location-outline" title="At the ground" />
                <Text style={[styles.venueName, { color: colors.foreground }]}>{details.venue || details.stadium}</Text>
                {details.venue && details.stadium && details.venue !== details.stadium ? <Text style={[styles.body, { color: colors.mutedForeground, marginTop: 4 }]}>{details.stadium}</Text> : null}
              </Card> : null}
              {details?.stages?.length ? <Card><SectionHeading icon="layers-outline" title="Match stages" />
                <InfoRows items={details.stages.map((stage) => ({ label: String(stage.name || stage.shortName || 'Stage'), value: hasValue(stage.homeScore) && hasValue(stage.awayScore) ? `${stage.homeScore} — ${stage.awayScore}` : stage.isEnded ? 'Complete' : '' })).filter((row) => row.value || row.label !== 'Stage')} />
              </Card> : null}
              {details?.officials?.length ? <Card><SectionHeading icon="clipboard-outline" title="Officials" />
                <InfoRows items={details.officials.map((official) => ({ label: String(official.name || official.officialName || official.personName || official.role || 'Official'), value: String(official.role || official.position || official.type || '') })).filter((row) => row.label !== 'Official')} />
              </Card> : null}
              {details?.trends?.length ? <Card><SectionHeading icon="trending-up-outline" title="Feed notes" />
                {details.trends.map((item, index) => summarize(record(item)) ? <Text key={String(item.id || index)} style={[styles.body, { color: colors.mutedForeground, marginTop: 10 }]}>{summarize(record(item))}</Text> : null)}
              </Card> : null}
              {details?.topPerformers?.length ? <Card><SectionHeading icon="ribbon-outline" title="Top performers" />
                {details.topPerformers.map((item, index) => summarize(record(item)) ? <Text key={String(item.id || index)} style={[styles.body, { color: colors.foreground, marginTop: 10 }]}>{summarize(record(item))}</Text> : null)}
              </Card> : null}
              {details?.predictions?.length ? <Card><SectionHeading icon="analytics-outline" title="Predictions" />
                {details.predictions.map((item, index) => summarize(record(item)) ? <Text key={String(item.id || index)} style={[styles.body, { color: colors.mutedForeground, marginTop: 10 }]}>{summarize(record(item))}</Text> : null)}
              </Card> : null}
              {details?.odds?.length ? <Card><SectionHeading icon="swap-horizontal-outline" title="Odds" />
                {details.odds.map((item, index) => summarize(record(item)) ? <Text key={String(item.id || item.marketId || index)} style={[styles.body, { color: colors.mutedForeground, marginTop: 10 }]}>{summarize(record(item))}</Text> : null)}
              </Card> : null}
            </View> : null}

            {activeTab === 'stats' ? <View style={styles.stack}>
              <Card><SectionHeading icon="stats-chart-outline" title="Match stats" detail={stats.length ? `${stats.length} metrics` : undefined} />
                {stats.length ? stats.map((stat, index) => <View key={`${stat.name}-${index}`} style={[styles.statRow, { borderTopColor: colors.border }]}>
                  <Text style={[styles.statValue, { color: colors.foreground }]}>{hasValue(stat.home) ? String(stat.home) : '–'}</Text>
                  <View style={{ flex: 1, alignItems: 'center' }}><Text style={[styles.statLabel, { color: colors.mutedForeground }]}>{stat.name}</Text>{stat.category ? <Text style={[styles.statCategory, { color: colors.mutedForeground }]}>{stat.category}</Text> : null}</View>
                  <Text style={[styles.statValue, { color: colors.foreground }]}>{hasValue(stat.away) ? String(stat.away) : '–'}</Text>
                </View>) : <EmptyState title="Stats not available" detail="No match statistics have been provided for this fixture." />}
              </Card>
            </View> : null}

            {activeTab === 'lineups' ? <View style={styles.stack}>
              <Card>
                <SectionHeading icon="people-outline" title="Team lineups" detail={selectedTeam.formation || 'From match feed'} />
                <View style={[styles.teamSwitch, { backgroundColor: colors.secondary }]}>
                  {(['home', 'away'] as const).map((side) => {
                    const selected = lineupSide === side;
                    const team = side === 'home' ? currentMatch.home : currentMatch.away;
                    return <Pressable key={side} onPress={() => setLineupSide(side)} accessibilityRole="tab" accessibilityState={{ selected }} accessibilityLabel={`${team.name} lineup`} testID={`match-lineup-${side}`} style={[styles.teamSwitchButton, selected ? { backgroundColor: colors.card } : null]}>
                      <Text style={[styles.teamSwitchLabel, { color: selected ? colors.foreground : colors.mutedForeground }]} numberOfLines={1}>{team.name}</Text>
                    </Pressable>;
                  })}
                </View>
                <View style={styles.lineupTeamTitle}>
                  <View style={{ flex: 1 }}><Text style={[styles.lineupTeam, { color: colors.foreground }]}>{selectedTeam.name}</Text>
                    <Text style={[styles.micro, { color: colors.mutedForeground }]}>{[selectedTeam.formation, selectedTeam.lineupStatus].filter(Boolean).join('  ·  ') || 'Team sheet'}</Text>
                  </View>
                  <Text style={[styles.micro, { color: colors.mutedForeground }]}>{selectedTeam.lineups?.length || 0} listed</Text>
                </View>
                {selectedTeam.lineups?.length ? (
                  <>
                    {football
                      ? <FootballPitch team={selectedTeam} />
                      : <Text style={[styles.body, { color: colors.mutedForeground, marginTop: 14 }]}>Lineup view follows the provider’s listing for this sport.</Text>}
                    <PlayerList team={selectedTeam} />
                  </>
                ) : <EmptyState title="Lineups not published" detail="The provider has not listed players for this fixture." />}
                {missingPlayers.length ? <View style={{ marginTop: 18 }}>
                  <Text style={[styles.overline, { color: colors.mutedForeground }]}>UNAVAILABLE</Text>
                  {missingPlayers.map((player, index) => {
                    const name = String(player.name || player.playerName || player.reason || '').trim();
                    return name ? <Text key={String(player.id || player.playerId || index)} style={[styles.body, { color: colors.foreground, marginTop: 8 }]}>{name}</Text> : null;
                  })}
                </View> : null}
              </Card>
            </View> : null}

            {activeTab === 'h2h' ? <View style={styles.stack}>
              <Card><SectionHeading icon="git-compare-outline" title="Previous meetings" detail={details?.headToHead?.length ? `${details.headToHead.length} records` : undefined} />
                {details?.headToHead?.length ? <InfoRows items={details.headToHead.map((item) => {
                  const left = String(item.home?.name || '');
                  const right = String(item.away?.name || '');
                  return { label: [left, right].filter(Boolean).join('  ·  ') || String(item.competition || 'Previous meeting'), value: String(item.score?.display || item.status || '') };
                }).filter((row) => row.label)} /> : <EmptyState title="No H2H records" detail="Previous meetings are not included in the current match feed." />}
              </Card>
            </View> : null}

            {activeTab === 'table' ? <View style={styles.stack}>
              <Card><SectionHeading icon="podium-outline" title="Competition table" detail={details?.standings?.length ? `${details.standings.length} teams` : undefined} />
                {details?.standings?.length ? details.standings.map((row, index) => {
                  const name = String(row.localTeamName || row.teamName || row.name || '').trim();
                  if (!name) return null;
                  const columns = [hasValue(row.points) ? `${row.points} pts` : '', hasValue(row.played) ? `${row.played} P` : ''].filter(Boolean);
                  return <View key={String(row.teamId || `${name}-${index}`)} style={[styles.dataRow, { borderTopColor: colors.border }]}>
                    <Text style={[styles.rank, { color: colors.mutedForeground }]}>{hasValue(row.rank) ? String(row.rank) : String(index + 1)}</Text>
                    <Text style={[styles.rowLabel, { flex: 1, color: colors.foreground }]} numberOfLines={1}>{name}</Text>
                    <Text style={[styles.rowValue, { color: colors.mutedForeground }]}>{columns.join('  ·  ')}</Text>
                  </View>;
                }) : <EmptyState title="Table not available" detail="Standings were not supplied with this match." />}
              </Card>
            </View> : null}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: { minHeight: 62, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 17 },
  iconButton: { width: 39, height: 39, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  refreshButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 20 },
  topTitle: { alignItems: 'center' },
  topHeading: { fontFamily: 'Outfit_700Bold', fontSize: 13, letterSpacing: 1.4 },
  topCaption: { marginTop: 3, fontFamily: 'Outfit_600SemiBold', fontSize: 8, letterSpacing: 1 },
  hero: { paddingHorizontal: 17, paddingTop: 17 },
  competition: { paddingHorizontal: 4, fontFamily: 'Outfit_600SemiBold', fontSize: 10, letterSpacing: 1.1, textTransform: 'uppercase' },
  scoreboard: { marginTop: 12, paddingHorizontal: 11, paddingVertical: 18, borderRadius: 21, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  scoringSummary: { marginTop: 8, paddingHorizontal: 13, paddingVertical: 9, borderRadius: 14, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 9 },
  scorerColumn: { flex: 1, gap: 3 },
  scorerText: { fontFamily: 'Outfit_500Medium', fontSize: 9 },
  seasonLabel: { marginTop: 9, textAlign: 'center', fontFamily: 'Outfit_500Medium', fontSize: 10 },
  teamColumn: { width: '30%', alignItems: 'center' },
  crest: { borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  crestInitials: { fontFamily: 'Outfit_700Bold', fontSize: 11 },
  teamName: { marginTop: 9, minHeight: 34, fontFamily: 'Outfit_600SemiBold', fontSize: 12, lineHeight: 16, textAlign: 'center' },
  scoreColumn: { flex: 1, alignItems: 'center', paddingHorizontal: 2 },
  scoreText: { fontFamily: 'Outfit_800ExtraBold', fontSize: 27, letterSpacing: -0.8, textAlign: 'center' },
  liveStatus: { marginTop: 7, minHeight: 17, flexDirection: 'row', alignItems: 'center', gap: 6 },
  liveDot: { width: 7, height: 7, borderRadius: 4 },
  statusText: { fontFamily: 'Outfit_700Bold', fontSize: 10, letterSpacing: 0.6, textAlign: 'center' },
  alertControl: { marginTop: 11, padding: 11, borderRadius: 16, borderWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  alertGlyph: { width: 36, height: 36, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  alertTitle: { fontFamily: 'Outfit_700Bold', fontSize: 12 },
  micro: { marginTop: 3, fontFamily: 'Outfit_400Regular', fontSize: 10, lineHeight: 15 },
  miniPlayerContainer: { paddingHorizontal: 17, paddingTop: 15 },
  body: { fontFamily: 'Outfit_400Regular', fontSize: 11, lineHeight: 17 },
  tabBar: { marginTop: 22, paddingHorizontal: 13, flexDirection: 'row', borderBottomWidth: StyleSheet.hairlineWidth },
  tabButton: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', position: 'relative' },
  tabLabel: { fontFamily: 'Outfit_700Bold', fontSize: 11 },
  tabIndicator: { position: 'absolute', left: 3, right: 3, bottom: -1, height: 3, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
  tabContent: { paddingHorizontal: 16, paddingTop: 14 },
  stack: { gap: 11 },
  card: { borderRadius: 18, borderWidth: 1, padding: 14 },
  sectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 28 },
  sectionIcon: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { flex: 1, fontFamily: 'Outfit_700Bold', fontSize: 14 },
  sectionMeta: { fontFamily: 'Outfit_500Medium', fontSize: 10 },
  emptyState: { marginTop: 13, padding: 12, borderRadius: 13, flexDirection: 'row', alignItems: 'center', gap: 10 },
  emptyIcon: { width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontFamily: 'Outfit_700Bold', fontSize: 11 },
  timelineRow: { minHeight: 45, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 8, paddingTop: 9, flexDirection: 'row', alignItems: 'center', gap: 9 },
  timelineNode: { width: 6, height: 6, borderRadius: 3 },
  eventTime: { width: 34, fontFamily: 'Outfit_700Bold', fontSize: 10 },
  eventCopy: { flex: 1, fontFamily: 'Outfit_500Medium', fontSize: 11, lineHeight: 16 },
  venueName: { marginTop: 12, fontFamily: 'Outfit_700Bold', fontSize: 15 },
  dataRow: { minHeight: 41, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 8, paddingTop: 9, flexDirection: 'row', alignItems: 'center', gap: 9 },
  rowLabel: { fontFamily: 'Outfit_600SemiBold', fontSize: 11 },
  rowValue: { fontFamily: 'Outfit_700Bold', fontSize: 10 },
  statRow: { minHeight: 43, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 8, paddingTop: 8, flexDirection: 'row', alignItems: 'center' },
  statValue: { width: 48, fontFamily: 'Outfit_700Bold', fontSize: 12, textAlign: 'center' },
  statLabel: { fontFamily: 'Outfit_600SemiBold', fontSize: 10, textAlign: 'center' },
  statCategory: { fontFamily: 'Outfit_400Regular', fontSize: 8, marginTop: 2 },
  teamSwitch: { marginTop: 13, padding: 3, borderRadius: 12, flexDirection: 'row', gap: 4 },
  teamSwitchButton: { flex: 1, minHeight: 35, paddingHorizontal: 7, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  teamSwitchLabel: { fontFamily: 'Outfit_600SemiBold', fontSize: 10 },
  lineupTeamTitle: { marginTop: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  lineupTeam: { fontFamily: 'Outfit_700Bold', fontSize: 13 },
  overline: { fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 0.85 },
  pitch: { height: 380, marginTop: 14, borderWidth: 1, borderRadius: 15, overflow: 'hidden', justifyContent: 'center' },
  pitchHalf: { position: 'absolute', left: 0, right: 0, top: '50%', borderTopWidth: 1 },
  pitchCenterCircle: { position: 'absolute', alignSelf: 'center', top: '50%', marginTop: -37, width: 74, height: 74, borderRadius: 40, borderWidth: 1 },
  pitchBoxTop: { position: 'absolute', top: 0, alignSelf: 'center', width: '54%', height: 51, borderWidth: 1, borderTopWidth: 0 },
  pitchBoxBottom: { position: 'absolute', bottom: 0, alignSelf: 'center', width: '54%', height: 51, borderWidth: 1, borderBottomWidth: 0 },
  pitchGoalTop: { position: 'absolute', top: 0, alignSelf: 'center', width: '25%', height: 20, borderWidth: 1, borderTopWidth: 0 },
  pitchGoalBottom: { position: 'absolute', bottom: 0, alignSelf: 'center', width: '25%', height: 20, borderWidth: 1, borderBottomWidth: 0 },
  pitchRows: { height: '95%', justifyContent: 'space-around', paddingVertical: 13 },
  pitchRow: { flexDirection: 'row', justifyContent: 'space-evenly', alignItems: 'center', paddingHorizontal: 5 },
  fieldPlayer: { width: 59, alignItems: 'center' },
  fieldPortrait: { width: 33, height: 33, borderRadius: 17, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  fieldPhoto: { width: '100%', height: '100%' },
  fieldNumber: { fontFamily: 'Outfit_700Bold', fontSize: 10 },
  fieldName: { marginTop: 3, maxWidth: 58, textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 2, fontFamily: 'Outfit_600SemiBold', fontSize: 8, textAlign: 'center' },
  playerRow: { minHeight: 53, flexDirection: 'row', alignItems: 'center', gap: 10, borderTopWidth: StyleSheet.hairlineWidth, paddingVertical: 7 },
  listPortrait: { width: 34, height: 34, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  listPhoto: { width: '100%', height: '100%' },
  playerName: { fontFamily: 'Outfit_600SemiBold', fontSize: 11 },
  rank: { width: 23, fontFamily: 'Outfit_600SemiBold', fontSize: 10 },
});
