import { SPORT808_API_BASE } from './config';

type ApiObject = Record<string, any>;
export type SportType = string;
export type MatchState = 'live' | 'upcoming' | 'completed';

export interface SportCategory {
  id: string;
  name: string;
  slug: SportType;
}

export interface SportsLeague {
  id: string;
  name: string;
}

export interface SportsTeam {
  id: string;
  name: string;
  shortName: string;
  logo: string;
  color: string;
  score: number | null;
  isWinner: boolean;
  formation: string;
  lineupStatus: string;
  lineups: ApiObject[];
  recentMatchIds: string[];
}

export interface SportsScore {
  home: number | null;
  away: number | null;
  display: string;
}

export interface Match {
  id: string;
  sportId: string;
  sport: string;
  type: SportType;
  matchType: number;
  matchTime: number;
  competition: string;
  competitionId: string;
  roundName: string;
  startTime: string;
  status: string;
  shortStatus: string;
  statusGroup: number | null;
  gameTime: string;
  score: SportsScore | null;
  home: SportsTeam;
  away: SportsTeam;
  hasLineups: boolean;
  matchupId: string;
  matchPageUrl: string;
}

export interface SportsStream {
  id: string;
  channelId: string;
  title: string;
  url: string;
  playback: 'hls' | 'embed';
  quality: string;
  language: string;
}

export interface SportsPlaybackRequest {
  channelId: string;
  leagueId: string;
  matchTime: number;
  matchType: number;
}

export interface SportsStat {
  name: string;
  category: string;
  isMajor: boolean;
  home: string | number | null;
  away: string | number | null;
}

export interface MatchDetails {
  match: Match;
  matchupId: string;
  competitionGroup: string;
  groupName: string;
  seasonNum: string;
  preciseGameTime: string;
  justEnded: boolean;
  showCountdown: boolean;
  streams: SportsStream[];
  stages: ApiObject[];
  venue: string;
  stadium: string;
  officials: ApiObject[];
  missingPlayers: { home: ApiObject[]; away: ApiObject[] };
  stats: SportsStat[];
  trends: ApiObject[];
  predictions: ApiObject[];
  topPerformers: ApiObject[];
  headToHead: ApiObject[];
  events: ApiObject[];
  standings: ApiObject[];
  odds: ApiObject[];
  flags: ApiObject;
}

interface SportsApiPayload extends ApiObject {
  success?: boolean;
  data?: ApiObject;
  matches?: ApiObject[];
  channels?: ApiObject[];
  m3u8?: string;
  url?: string;
  items?: ApiObject[];
}

const REQUEST_TIMEOUT_MS = 12_000;

const STATE_LABELS: Record<number, string> = {
  0: 'Scheduled',
  1: 'Live',
  2: 'Live',
  3: 'Live',
  4: 'Finished',
  [-12]: 'Postponed',
  [-14]: 'Cancelled',
};

function asObject(value: unknown): ApiObject {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as ApiObject
    : {};
}

function asArray(value: unknown): ApiObject[] {
  return Array.isArray(value) ? value.map(asObject) : [];
}

function firstPopulated(...values: unknown[]): unknown {
  return values.find((value) => {
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === 'string') return value.trim().length > 0;
    return value !== null && value !== undefined;
  }) ?? values[0];
}

function asText(value: unknown, fallback = ''): string {
  return value === null || value === undefined ? fallback : String(value);
}

function parseNumeric(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function isHttpsUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !/^https:\/\//i.test(value)) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

async function fetchSport808(path: string, signal?: AbortSignal): Promise<SportsApiPayload> {
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener('abort', abortFromCaller, { once: true });

  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${SPORT808_API_BASE}/${path.replace(/^\/+/, '')}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    const payload = await response.json().catch(() => null) as SportsApiPayload | null;
    if (!response.ok || !payload || payload.success !== true) {
      throw new Error('Sports service is temporarily unavailable. Try again.');
    }
    return payload;
  } catch (error) {
    if (signal?.aborted) throw new Error('Sports request cancelled.');
    if (error instanceof Error && error.message === 'Sports service is temporarily unavailable. Try again.') {
      throw error;
    }
    throw new Error('Sports service is temporarily unavailable. Check your connection and try again.');
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abortFromCaller);
  }
}

export function normalizeSportSlug(value: unknown): SportType {
  const slug = asText(value, 'other')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return slug || 'other';
}

function getSportFromType(value: unknown): { type: SportType; name: string; matchType: number } {
  const matchType = parseNumeric(value) || 0;
  if (matchType === 1) return { type: 'football', name: 'Football', matchType };
  if (matchType === 2) return { type: 'basketball', name: 'Basketball', matchType };
  const type = normalizeSportSlug(value);
  return {
    type,
    name: type.replace(/-/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase()),
    matchType,
  };
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase();
}

function mapTeam(value: unknown, fallback?: SportsTeam, scoreValue?: unknown): SportsTeam {
  const raw = asObject(value);
  const name = asText(raw.name || raw.longName || raw.shortName, fallback?.name || 'Team');
  const rawLineups = Array.isArray(raw.lineups)
    ? asArray(raw.lineups)
    : [
      ...asArray(raw.starters).map((player) => ({ ...player, status: player.status || 'Starting' })),
      ...asArray(raw.substitutes || raw.bench).map((player) => ({ ...player, status: player.status || 'Substitute' })),
    ];
  return {
    id: asText(raw.id, fallback?.id || ''),
    name,
    shortName: asText(raw.shortName || raw.abbreviation, fallback?.shortName || initials(name)),
    logo: asText(raw.logo || raw.logoUrl || raw.avatar || raw.iconUrl, fallback?.logo || ''),
    color: asText(raw.color, fallback?.color || ''),
    score: parseNumeric(scoreValue ?? raw.score) ?? fallback?.score ?? null,
    isWinner: Boolean(raw.isWinner ?? fallback?.isWinner),
    formation: asText(raw.formation || raw.formationName, fallback?.formation || ''),
    lineupStatus: asText(raw.lineupStatus || raw.status, fallback?.lineupStatus || ''),
    lineups: rawLineups.length ? rawLineups : fallback?.lineups || [],
    recentMatchIds: Array.isArray(raw.recentMatchIds)
      ? raw.recentMatchIds.map((id: unknown) => asText(id))
      : fallback?.recentMatchIds || [],
  };
}

function statusForCode(code: number | null): string {
  return code === null ? '' : STATE_LABELS[code] || '';
}

function statusGroupForCode(code: number | null): number | null {
  if (code === 1 || code === 2 || code === 3) return 3;
  if (code === 0) return 1;
  if (code === 4 || code === -12 || code === -14) return 4;
  return null;
}

function mapSport808Match(rawValue: unknown, fallback?: Match): Match {
  const raw = asObject(rawValue);
  const league = asObject(raw.league);
  const homeValue = raw.home && typeof raw.home === 'object'
    ? raw.home
    : {
      id: raw.homeId,
      name: raw.homeName,
      logo: raw.homeLogoUrl,
      score: raw.homeScore,
    };
  const awayValue = raw.away && typeof raw.away === 'object'
    ? raw.away
    : {
      id: raw.awayId,
      name: raw.awayName,
      logo: raw.awayLogoUrl,
      score: raw.awayScore,
    };
  const sportInfo = getSportFromType(raw.matchType ?? fallback?.matchType);
  const stateCode = parseNumeric(raw.state);
  const status = asText(raw.status, statusForCode(stateCode) || fallback?.status || '');
  const home = mapTeam(homeValue, fallback?.home, raw.homeScore);
  const away = mapTeam(awayValue, fallback?.away, raw.awayScore);
  const homeScore = parseNumeric(raw.homeScore ?? home.score);
  const awayScore = parseNumeric(raw.awayScore ?? away.score);
  const score = homeScore !== null || awayScore !== null
    ? {
      home: homeScore,
      away: awayScore,
      display: `${homeScore ?? '—'} - ${awayScore ?? '—'}`,
    }
    : fallback?.score || null;
  const matchTime = parseNumeric(raw.matchTime ?? raw.matchTime_t ?? raw.startTime_t)
    ?? fallback?.matchTime
    ?? 0;
  const startTime = asText(
    raw.startTime ?? raw.startTime_t ?? raw.matchTime ?? raw.matchTime_t,
    fallback?.startTime || '',
  );
  const statusGroup = statusGroupForCode(stateCode) ?? fallback?.statusGroup ?? null;

  return {
    id: asText(raw.matchId ?? raw.id, fallback?.id || ''),
    sportId: asText(raw.matchType, fallback?.sportId || ''),
    sport: sportInfo.name || fallback?.sport || 'Sports',
    type: sportInfo.type || fallback?.type || 'other',
    matchType: sportInfo.matchType || fallback?.matchType || 0,
    matchTime,
    competition: asText(league.name || raw.leagueEn || raw.competition, fallback?.competition || 'Competition'),
    competitionId: asText(league.id ?? raw.leagueId, fallback?.competitionId || ''),
    roundName: asText(raw.roundName || raw.round || raw.season, fallback?.roundName || ''),
    startTime,
    status,
    shortStatus: asText(raw.shortStatus || raw.status, statusForCode(stateCode) || fallback?.shortStatus || status),
    statusGroup,
    gameTime: asText(raw.minute || raw.gameTime || raw.timeDesc, fallback?.gameTime || ''),
    score,
    home,
    away,
    hasLineups: Boolean(raw.hasLineups || raw.lineup || fallback?.hasLineups),
    matchupId: asText(raw.matchupId, fallback?.matchupId || ''),
    matchPageUrl: asText(raw.page_url || raw.matchPageUrl, fallback?.matchPageUrl || ''),
  };
}

export async function getSportsLeagues(signal?: AbortSignal): Promise<SportsLeague[]> {
  const matches = await getLiveMatches(signal);
  const leagues = new Map<string, SportsLeague>();
  matches.forEach((match) => {
    if (match.competitionId && match.competition && !leagues.has(match.competitionId)) {
      leagues.set(match.competitionId, { id: match.competitionId, name: match.competition });
    }
  });
  return [...leagues.values()].sort((left, right) => left.name.localeCompare(right.name));
}

function parseMatchDate(value: unknown): number {
  if (typeof value === 'number' || (typeof value === 'string' && /^\d+$/.test(value))) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric <= 0) return 0;
    return numeric < 100_000_000_000 ? numeric * 1000 : numeric;
  }
  const parsed = Date.parse(asText(value));
  return Number.isFinite(parsed) ? parsed : 0;
}

export function getMatchStartDate(match: Pick<Match, 'startTime'>): Date | null {
  const timestamp = parseMatchDate(match.startTime);
  if (!timestamp) return null;
  const date = new Date(timestamp);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function getLocalDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function canSetMatchStartAlert(match: Match): boolean {
  const status = `${match.shortStatus} ${match.status}`;
  return getMatchState(match) === 'upcoming'
    && !/\b(postponed|delayed|cancelled|canceled|abandoned)\b/i.test(status)
    && (getMatchStartDate(match)?.getTime() || 0) > Date.now();
}

export async function getMatches(
  sport?: SportType | null,
  _date?: string,
  signal?: AbortSignal,
): Promise<Match[]> {
  const matches = await getLiveMatches(signal);
  const requestedSport = sport && sport !== 'all' ? normalizeSportSlug(sport) : null;
  return requestedSport ? matches.filter((match) => match.type === requestedSport) : matches;
}

export async function getLiveMatches(signal?: AbortSignal): Promise<Match[]> {
  const payload = await fetchSport808('matches/live', signal);
  if (!Array.isArray(payload.matches)) {
    throw new Error('Sports service returned an unexpected live-match response.');
  }
  return payload.matches
    .map((raw) => mapSport808Match(raw))
    .filter((match) => !!match.id && !!match.home.name && !!match.away.name);
}

export function getMatchState(
  match: Pick<Match, 'status' | 'shortStatus' | 'statusGroup' | 'startTime'>,
): MatchState {
  const status = `${match.shortStatus} ${match.status}`.trim();
  if (match.statusGroup === 3 || /\b(live|in progress|first half|second half|quarter|period)\b/i.test(status)) {
    return 'live';
  }
  if (match.statusGroup === 1 || /\b(scheduled|upcoming|not started|delayed|postponed)\b/i.test(status)) {
    return 'upcoming';
  }
  if (match.statusGroup === 4 || /\b(final|finished|result|cancelled|canceled|abandoned)\b/i.test(status)) {
    return 'completed';
  }
  const startAt = getMatchStartDate(match)?.getTime() || 0;
  return startAt > Date.now() ? 'upcoming' : 'completed';
}

export function formatMatchTime(startTime: string): string {
  const timestamp = parseMatchDate(startTime);
  if (!timestamp) return 'Time not listed';
  const date = new Date(timestamp);
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (date.toDateString() === today.toDateString()) return `Today · ${time}`;
  if (date.toDateString() === tomorrow.toDateString()) return `Tomorrow · ${time}`;
  return `${date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} · ${time}`;
}

function mapPlayers(players: unknown, status: string): ApiObject[] {
  return asArray(players).map((player) => ({
    ...player,
    id: player.playerId ?? player.id,
    name: player.name || player.playerName,
    jerseyNumber: player.number ?? player.shirtNumber ?? player.jerseyNumber,
    image: player.photo || player.image,
    status: player.status || status,
  }));
}

function mapLineupTeam(
  fallback: SportsTeam,
  formation: unknown,
  starters: unknown,
  substitutes: unknown,
): SportsTeam {
  const lineups = [
    ...mapPlayers(starters, 'Starting'),
    ...mapPlayers(substitutes, 'Substitute'),
  ];
  return {
    ...fallback,
    formation: asText(formation, fallback.formation),
    lineupStatus: lineups.length ? 'Published' : fallback.lineupStatus,
    lineups: lineups.length ? lineups : fallback.lineups,
  };
}

function mapChannels(value: unknown, resolution: unknown): SportsStream[] {
  const defaultQuality = parseNumeric(resolution);
  return asArray(value)
    .map((channel): SportsStream | null => {
      const channelId = asText(channel.id || channel.channelId).trim();
      if (!channelId) return null;
      const channelResolution = parseNumeric(channel.resolution || channel.r) || defaultQuality;
      return {
        id: channelId,
        channelId,
        title: asText(channel.label || channel.name, 'Live feed'),
        url: '',
        playback: 'hls',
        quality: channelResolution ? `${channelResolution}p` : '',
        language: asText(channel.language || channel.lang),
      };
    })
    .filter((channel): channel is SportsStream => !!channel);
}

const SPORT808_STAT_NAMES: Record<number, string> = {
  0: 'Kick-off',
  1: 'First corner',
  2: 'First yellow card',
  3: 'Shots',
  4: 'Shots on target',
  5: 'Fouls',
  6: 'Corner kicks',
  7: 'Corner kicks (extra time)',
  8: 'Free kicks',
  9: 'Offsides',
  10: 'Own goals',
  11: 'Yellow cards',
  12: 'Yellow cards (extra time)',
  13: 'Red cards',
  14: 'Possession (%)',
  15: 'Aerial duels',
  16: 'Saves',
  17: 'Goalkeeper claims',
  18: 'Dispossessed',
  19: 'Successful tackles',
  20: 'Interceptions',
  21: 'Long passes',
  22: 'Short passes',
  23: 'Assists',
  24: 'Successful crosses',
  25: 'First substitution',
  26: 'Last substitution',
  27: 'First offside',
  28: 'Last offside',
  29: 'Substitutions',
  30: 'Last corner',
  31: 'Last yellow card',
  32: 'Substitution (extra time)',
  33: 'Offside (extra time)',
  34: 'Shots off target',
  35: 'Hit the post',
  36: 'Successful headers',
  37: 'Blocked shots',
  38: 'Tackles',
  39: 'Dribbles',
  40: 'Throw-ins',
  41: 'Passes',
  42: 'Pass accuracy (%)',
  43: 'Attacks',
  44: 'Dangerous attacks',
  45: 'Corner kicks (first half)',
  46: 'Possession (%) (first half)',
  47: 'Big chances created',
  48: 'Big chances missed',
  49: 'Shots inside the box',
  50: 'Shots outside the box',
  51: 'Duels won',
  52: 'Expected goals (xG)',
  53: 'Open-play xG',
  54: 'Set-piece xG',
  55: 'Non-penalty xG',
  56: 'Expected goals on target (xGOT)',
  57: 'Touches in opposition box',
  58: 'Accurate crosses',
  59: 'Ground duels won',
  60: 'Aerial duels won',
  61: 'Clearances',
};

const SPORT808_EVENT_NAMES: Record<number, string> = {
  1: 'Goal',
  2: 'Red card',
  3: 'Yellow card',
  7: 'Penalty scored',
  8: 'Own goal',
  9: 'Second yellow card',
  11: 'Substitution',
  13: 'Penalty missed',
  14: 'VAR review',
};

function mapStats(value: unknown): SportsStat[] {
  if (typeof value === 'string') {
    return value.split(';').flatMap((row) => {
      const [typeValue, homeValue, awayValue] = row.split(',').map((part) => part.trim());
      const type = parseNumeric(typeValue);
      const name = type === null ? undefined : SPORT808_STAT_NAMES[type];
      if (!name || homeValue === undefined || awayValue === undefined) return [];
      return [{
        name,
        category: 'Match',
        isMajor: false,
        home: homeValue,
        away: awayValue,
      }];
    });
  }

  return asArray(value).map((raw) => ({
    name: asText(raw.name || raw.label || raw.statName, 'Stat'),
    category: asText(raw.category || raw.period),
    isMajor: Boolean(raw.isMajor),
    home: (typeof raw.home === 'string' || typeof raw.home === 'number')
      ? raw.home
      : parseNumeric(raw.homeValue),
    away: (typeof raw.away === 'string' || typeof raw.away === 'number')
      ? raw.away
      : parseNumeric(raw.awayValue),
  }));
}

function mapEvents(value: unknown): ApiObject[] {
  return asArray(value).map((raw, index) => {
    const eventCode = parseNumeric(raw.kind ?? raw.type);
    const minute = parseNumeric(raw.time ?? raw.minute);
    const addedTime = parseNumeric(raw.overtime ?? raw.extraTime);
    const playerText = asText(raw.playerName || raw.nameEn || raw.nameChs || raw.name);
    const substitutionPlayers = playerText.split(/[↑↓]/).map((name) => name.trim()).filter(Boolean);
    const eventTime = minute === null
      ? asText(raw.eventTime)
      : `${minute}${addedTime !== null && addedTime > 0 ? `+${addedTime}` : ''}`;
    const isHome = raw.isHome ?? raw.homeEvent;
    const explicitType = [raw.eventType, raw.typeName, raw.label]
      .find((candidate) => typeof candidate === 'string' && candidate.trim());

    return {
      ...raw,
      id: raw.id ?? `${eventCode ?? 'event'}-${eventTime || index}-${index}`,
      sort: minute === null ? index : minute + (addedTime || 0) / 100,
      eventTime,
      eventType: asText(explicitType, eventCode === null ? 'Match update' : SPORT808_EVENT_NAMES[eventCode] || 'Match update'),
      playerName: asText(raw.playerName || substitutionPlayers[0] || raw.nameEn || raw.nameChs || raw.name),
      relatedPlayerName: asText(raw.relatedPlayerName || raw.nameEn2 || raw.nameChs2 || raw.playerName2 || substitutionPlayers[1]),
      teamSide: asText(raw.teamSide || (isHome === true ? 'HOME' : isHome === false ? 'AWAY' : '')),
    };
  });
}

export async function getMatchDetail(
  matchId: string,
  signal?: AbortSignal,
  initialMatch?: Match,
): Promise<MatchDetails> {
  if (!initialMatch || ![1, 2].includes(initialMatch.matchType)) {
    throw new Error('Detailed coverage is not available for this sport.');
  }
  const sportPath = initialMatch.matchType === 2 ? 'basketball' : 'football';
  const envelope = await fetchSport808(
    `match/${sportPath}/detail/${encodeURIComponent(matchId)}`,
    signal,
  );
  const data = asObject(envelope.data);
  const rawMatch = asObject(data.match);
  const lineup = asObject(data.lineup);
  const match = Object.keys(rawMatch).length
    ? mapSport808Match(rawMatch, initialMatch)
    : initialMatch;
  match.home = mapLineupTeam(
    match.home,
    lineup.homeArray,
    lineup.homeLineup,
    lineup.homeBackup,
  );
  match.away = mapLineupTeam(
    match.away,
    lineup.awayArray,
    lineup.awayLineup,
    lineup.awayBackup,
  );
  match.hasLineups = match.home.lineups.length > 0 || match.away.lineups.length > 0;

  const page = asObject(data.page);
  return {
    match,
    matchupId: asText(rawMatch.matchId, match.id),
    competitionGroup: asText(rawMatch.leagueEn || rawMatch.countryEn),
    groupName: '',
    seasonNum: asText(rawMatch.season),
    preciseGameTime: asText(rawMatch.minute),
    justEnded: getMatchState(match) === 'completed',
    showCountdown: getMatchState(match) === 'upcoming',
    streams: mapChannels(data.channels || rawMatch.channels, rawMatch.resolution),
    stages: asArray(data.stages || rawMatch.stages),
    venue: asText(rawMatch.location),
    stadium: asText(rawMatch.stadium),
    officials: asArray(data.officials || rawMatch.officials),
    missingPlayers: {
      home: asArray(asObject(data.missingPlayers).home),
      away: asArray(asObject(data.missingPlayers).away),
    },
    stats: mapStats(firstPopulated(data.stats, rawMatch.stats, data.technicCount, rawMatch.technicCount)),
    trends: asArray(data.trends || rawMatch.trends),
    predictions: asArray(data.predictions || rawMatch.predictions),
    topPerformers: asArray(data.topPerformers || rawMatch.topPerformers),
    headToHead: asArray(asObject(data.h2h).matches),
    events: mapEvents(firstPopulated(data.events, data.event, rawMatch.events, rawMatch.event)),
    standings: asArray(data.standings || page.teamStanding),
    odds: asArray(data.odds),
    flags: {
      hasEvents: Boolean(data.hasEvents),
      hasLineups: match.hasLineups,
      hasChannel: mapChannels(data.channels || rawMatch.channels, rawMatch.resolution).length > 0,
      isVipOnly: Boolean(rawMatch.isVipOnly),
    },
  };
}

export async function resolveSportsStream(
  match: Match,
  stream: SportsStream,
  signal?: AbortSignal,
): Promise<string> {
  const matchTime = match.matchTime || parseMatchDate(match.startTime);
  return resolveSportsChannel({
    channelId: stream.channelId,
    leagueId: match.competitionId,
    matchTime,
    matchType: match.matchType,
  }, signal);
}

export async function resolveSportsChannel(
  request: SportsPlaybackRequest,
  signal?: AbortSignal,
): Promise<string> {
  if (!request.channelId || !request.leagueId || !request.matchTime || !request.matchType) {
    throw new Error('This match does not have enough information to start a live stream.');
  }
  const params = new URLSearchParams({
    channelId: request.channelId,
    leagueId: request.leagueId,
    matchTime: String(request.matchTime),
    matchType: String(request.matchType),
  });
  const payload = await fetchSport808(`stream/resolve?${params.toString()}`, signal);
  const data = asObject(payload.data);
  const resolvedItems = asArray(payload.items || data.items);
  const candidate = payload.m3u8
    || payload.url
    || data.m3u8
    || data.url
    || resolvedItems.find((item) => isHttpsUrl(item.url))?.url;
  if (!isHttpsUrl(candidate)) {
    throw new Error('No playable feed was returned for this match. Try another live match.');
  }
  return candidate;
}

export function isLive(match: Pick<Match, 'status' | 'shortStatus' | 'statusGroup' | 'startTime'>): boolean {
  return getMatchState(match) === 'live';
}

export function isEnded(match: Pick<Match, 'status' | 'shortStatus' | 'statusGroup' | 'startTime'>): boolean {
  return getMatchState(match) === 'completed';
}
