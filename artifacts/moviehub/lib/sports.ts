import { SPORTS_API_BASES } from './config';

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

export interface SportsHighlight {
  id: string;
  title: string;
  imageUrl: string;
  videoUrl: string;
  duration: number;
  matchId: string;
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
  title: string;
  url: string;
  playback: 'hls' | 'embed';
  quality: string;
  language: string;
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
  list?: ApiObject[];
  bannerList?: ApiObject[];
  highlightList?: ApiObject[];
  matches?: ApiObject[];
  match?: ApiObject;
  streams?: unknown;
  sources?: unknown;
  events?: ApiObject[];
  replays?: ApiObject[];
  channels?: ApiObject[];
  stream?: ApiObject;
}

const REQUEST_TIMEOUT_MS = 9_000;

function asObject(value: unknown): ApiObject {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as ApiObject
    : {};
}

function asArray(value: unknown): ApiObject[] {
  return Array.isArray(value) ? value.map(asObject) : [];
}

function asText(value: unknown, fallback = ''): string {
  return value === null || value === undefined ? fallback : String(value);
}

function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !/^https?:\/\//i.test(value)) return false;
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

function parseResponse(value: unknown): SportsApiPayload | null {
  const outer = asObject(value);
  if (outer.code !== undefined && Number(outer.code) !== 0) return null;
  if (outer.data && typeof outer.data === 'object' && !Array.isArray(outer.data)) {
    return outer.data as SportsApiPayload;
  }
  return Object.keys(outer).length ? outer as SportsApiPayload : null;
}

function isApiFailure(payload: SportsApiPayload): boolean {
  const status = payload.status;
  return Boolean(payload.error)
    || (typeof status === 'number' && status >= 400)
    || (typeof status === 'string' && /(error|failed|failure|not found)/i.test(status));
}

async function fetchWithTimeout(
  url: string,
  signal?: AbortSignal,
  headers: HeadersInit = { Accept: 'application/json' },
): Promise<Response> {
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener('abort', abortFromCaller, { once: true });

  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers,
    });
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abortFromCaller);
  }
}

async function fetchSports(
  path: string,
  signal?: AbortSignal,
  isValid: (payload: SportsApiPayload) => boolean | Promise<boolean> = () => true,
): Promise<SportsApiPayload> {
  const normalizedPath = path.replace(/^\/+/, '');

  for (const base of SPORTS_API_BASES) {
    if (signal?.aborted) throw new Error('Sports request cancelled.');
    try {
      const response = await fetchWithTimeout(`${base}/${normalizedPath}`, signal);
      const raw = await response.json().catch(() => null);
      const payload = parseResponse(raw);
      if (!response.ok || !payload || isApiFailure(payload) || !await isValid(payload)) continue;
      return payload;
    } catch {
      if (signal?.aborted) throw new Error('Sports request cancelled.');
    }
  }

  throw new Error('Sports service is temporarily unavailable. Try again.');
}

export function normalizeSportSlug(value: unknown): SportType {
  const slug = asText(value, 'other')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return slug === 'soccer' ? 'football' : slug || 'other';
}

export async function getSportsLeagues(signal?: AbortSignal): Promise<SportsLeague[]> {
  const matches = await getMatches(undefined, getLocalDateKey(), signal);
  const leagues = new Map<string, SportsLeague>();
  matches.forEach((match) => {
    const name = match.competition.trim();
    if (name && !leagues.has(match.competitionId)) {
      leagues.set(match.competitionId, { id: match.competitionId, name });
    }
  });
  return [...leagues.values()].sort((left, right) => left.name.localeCompare(right.name));
}

function parseNumeric(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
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

export function addLocalDateDays(dateKey: string, days: number): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  return getLocalDateKey(date);
}

export function formatLocalDate(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  if (!Number.isFinite(date.getTime())) return dateKey;
  return new Intl.DateTimeFormat(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export function canSetMatchStartAlert(match: Match): boolean {
  const status = `${match.shortStatus} ${match.status}`;
  return getMatchState(match) === 'upcoming'
    && !/\b(postponed|delayed|cancelled|canceled|abandoned)\b/i.test(status)
    && (getMatchStartDate(match)?.getTime() || 0) > Date.now();
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

function mapTeam(rawValue: unknown, fallback?: SportsTeam, scoreValue?: unknown): SportsTeam {
  const raw = asObject(rawValue);
  const name = asText(raw.name || raw.longName || raw.shortName, fallback?.name || 'Team');
  const formation = raw.formation && typeof raw.formation === 'object'
    ? asText(asObject(raw.formation).name || asObject(raw.formation).code, fallback?.formation || '')
    : asText(raw.formation, fallback?.formation || '');
  const lineups = Array.isArray(raw.lineups)
    ? asArray(raw.lineups)
    : [
      ...asArray(raw.starters).map((player) => ({
        ...player,
        jerseyNumber: player.shirtNumber ?? player.jerseyNumber,
        status: player.status || 'Starting',
      })),
      ...asArray(raw.substitutes || raw.bench).map((player) => ({
        ...player,
        jerseyNumber: player.shirtNumber ?? player.jerseyNumber,
        status: player.status || 'Substitute',
      })),
    ];
  return {
    id: asText(raw.id, fallback?.id || ''),
    name,
    shortName: asText(raw.shortName || raw.abbreviation, fallback?.shortName || initials(name)),
    logo: isHttpUrl(raw.logo || raw.avatar || raw.iconUrl) ? asText(raw.logo || raw.avatar || raw.iconUrl) : fallback?.logo || '',
    color: asText(raw.color, fallback?.color || ''),
    score: parseNumeric(scoreValue ?? raw.score) ?? fallback?.score ?? null,
    isWinner: Boolean(raw.isWinner ?? fallback?.isWinner),
    formation,
    lineupStatus: asText(raw.lineupStatus, fallback?.lineupStatus || ''),
    lineups: lineups.length ? lineups : fallback?.lineups || [],
    recentMatchIds: Array.isArray(raw.recentMatchIds)
      ? raw.recentMatchIds.map((id: unknown) => asText(id))
      : fallback?.recentMatchIds || [],
  };
}

function mapMatch(rawValue: unknown, fallback?: Match): Match {
  const raw = asObject(rawValue);
  const id = asText(raw.id, fallback?.id || '');
  const homeValue = raw.home || raw.team1;
  const awayValue = raw.away || raw.team2;
  const homeRaw = asObject(homeValue);
  const awayRaw = asObject(awayValue);
  const sport = asText(raw.sport || raw.type, fallback?.sport || 'Sports');
  const type = normalizeSportSlug(raw.slug || raw.type || sport);
  const rawScore = asObject(raw.score);
  const homeScore = parseNumeric(rawScore.home ?? homeRaw.score);
  const awayScore = parseNumeric(rawScore.away ?? awayRaw.score);
  const scoreDisplay = asText(
    rawScore.display,
    homeScore !== null && awayScore !== null ? `${homeScore} - ${awayScore}` : fallback?.score?.display || '',
  );
  const score = homeScore !== null || awayScore !== null || scoreDisplay
    ? {
      home: homeScore ?? fallback?.score?.home ?? null,
      away: awayScore ?? fallback?.score?.away ?? null,
      display: scoreDisplay,
    }
    : fallback?.score || null;
  const flags = asObject(raw.flags);
  const rawStatus = asText(raw.status, fallback?.status || '');
  const statusGroup = parseNumeric(raw.statusGroup)
    ?? (/match(?:ing|live)|in.progress/i.test(rawStatus) ? 3
      : /matchended|finished|full.time|ended/i.test(rawStatus) ? 4
        : /matchnot.?start|not.started|scheduled/i.test(rawStatus) ? 1
          : fallback?.statusGroup ?? null);
  const shortStatus = asText(
    raw.shortStatus || raw.timeDesc,
    statusGroup === 3 ? 'Live' : rawStatus || fallback?.shortStatus || '',
  );
  return {
    id,
    sportId: asText(raw.sportId, fallback?.sportId || ''),
    sport,
    type,
    competition: asText(raw.competition || raw.league, fallback?.competition || 'Sports'),
    competitionId: asText(raw.competitionId || raw.leagueId, fallback?.competitionId || ''),
    roundName: asText(raw.roundName || raw.matchRound || raw.round || raw.groupName, fallback?.roundName || ''),
    startTime: asText(raw.startTime || raw.arrangedTime, fallback?.startTime || ''),
    status: rawStatus,
    shortStatus,
    statusGroup,
    gameTime: asText(raw.gameTime || raw.preciseGameTime || raw.timeDesc, fallback?.gameTime || ''),
    score,
    home: mapTeam(homeValue, fallback?.home, homeScore),
    away: mapTeam(awayValue, fallback?.away, awayScore),
    hasLineups: Boolean(raw.hasLineups || flags.hasLineups || homeRaw.formation || awayRaw.formation || fallback?.hasLineups),
    matchupId: asText(raw.matchupId, fallback?.matchupId || ''),
    matchPageUrl: asText(raw.matchPageUrl || raw.matchUrl, fallback?.matchPageUrl || ''),
  };
}

function mapSport3Event(rawValue: unknown, fallback?: Match): Match {
  const raw = asObject(rawValue);
  const id = asText(raw.id, fallback?.id || '');
  const sport = asText(raw.sport, fallback?.sport || 'Sports');
  const kickoff = parseMatchDate(raw.kickoff);
  const status = asText(raw.status, fallback?.status || '');
  const live = Boolean(raw.live);
  const finished = Boolean(raw.finished);
  const kickoffIsFuture = kickoff > Date.now();
  const statusGroup = live ? 3 : finished ? 4 : kickoffIsFuture ? 1 : null;
  const scoreText = typeof raw.score === 'string' ? raw.score.trim() : '';
  const scorePair = scoreText.match(/^\s*(-?\d+)\s*[-–:]\s*(-?\d+)\s*$/);
  const homeValue = typeof raw.home === 'string'
    ? { id: `${id}-home`, name: raw.home, logo: raw.home_badge }
    : { ...asObject(raw.home), logo: asObject(raw.home).logo || raw.home_badge };
  const awayValue = typeof raw.away === 'string'
    ? { id: `${id}-away`, name: raw.away, logo: raw.away_badge }
    : { ...asObject(raw.away), logo: asObject(raw.away).logo || raw.away_badge };
  const scoreValue = raw.score && typeof raw.score === 'object'
    ? raw.score
    : scoreText
      ? {
        ...(scorePair ? { home: scorePair[1], away: scorePair[2] } : {}),
        display: scoreText,
      }
      : null;

  return mapMatch({
    ...raw,
    id,
    sport,
    type: sport,
    competition: raw.league,
    competitionId: raw.leagueId || raw.league,
    startTime: kickoff ? new Date(kickoff).toISOString() : raw.kickoff,
    status,
    shortStatus: raw.minute || status || (live ? 'Live' : ''),
    statusGroup,
    gameTime: raw.minute,
    score: scoreValue,
    home: homeValue,
    away: awayValue,
    hasLineups: false,
    matchPageUrl: raw.page_url,
  }, fallback);
}

export function getMatchState(match: Pick<Match, 'status' | 'shortStatus' | 'statusGroup' | 'startTime'>): MatchState {
  const status = `${match.shortStatus} ${match.status}`.trim();
  if (match.statusGroup === 3 || /\b(live|in progress|first half|second half|1st half|2nd half|quarter|period|set \d)\b|match(?:ing|live)/i.test(status)) {
    return 'live';
  }
  if (match.statusGroup === 4 || /\b(final|full time|ended|finished|result|cancelled|abandoned)\b|matchended/i.test(status)) {
    return 'completed';
  }
  if (match.statusGroup === 1 || /\b(sched(?:uled)?\.?|upcoming|not\s*started|notstart|delayed|postponed)\b|matchnot.?start/i.test(status)) {
    return 'upcoming';
  }
  const startAt = getMatchStartDate(match)?.getTime() || 0;
  return startAt > Date.now() ? 'upcoming' : 'completed';
}

export async function getMatches(
  sport?: SportType | null,
  date?: string,
  signal?: AbortSignal,
): Promise<Match[]> {
  const selectedDate = date || getLocalDateKey();
  const params = new URLSearchParams({
    date: selectedDate,
    watchable: '1',
    live: '1',
    finished: '1',
  });
  const optionalRequest = async (path: string) => {
    try {
      return await fetchSports(path, signal, (value) => Array.isArray(value.events));
    } catch (error) {
      if (signal?.aborted) throw error;
      return {} as SportsApiPayload;
    }
  };
  const includeLiveMatches = selectedDate === getLocalDateKey();
  const [payload, livePayload] = await Promise.all([
    fetchSports(`schedule?${params.toString()}`, signal, (value) => Array.isArray(value.events)),
    includeLiveMatches
      ? optionalRequest('live')
      : Promise.resolve({} as SportsApiPayload),
  ]);
  const uniqueMatches = new Map<string, ApiObject>();
  const liveMatches = (livePayload.events || []).filter((raw) => {
    const timestamp = parseMatchDate(raw.kickoff);
    return timestamp > 0 && getLocalDateKey(new Date(timestamp)) === selectedDate;
  });
  [...(payload.events || []), ...liveMatches].forEach((raw) => {
    const id = asText(raw.id);
    if (id) uniqueMatches.set(id, raw);
  });
  const requestedSport = sport && sport !== 'all' ? normalizeSportSlug(sport) : null;
  return [...uniqueMatches.values()]
    .map((raw) => mapSport3Event(raw))
    .filter((match) => match.id && (!requestedSport || match.type === requestedSport));
}

function getSport3StreamUrl(payload: SportsApiPayload): string {
  const stream = asObject(payload.stream);
  const attempt = asObject(stream.play_attempt);
  const response = asObject(attempt.response);
  const candidate = stream.m3u8 || response.url;
  if (!isHttpUrl(candidate)) return '';
  try {
    return /\.m3u8$/i.test(new URL(candidate).pathname) ? candidate : '';
  } catch {
    return '';
  }
}

export function isSport3EmbedUrl(value: unknown): value is string {
  if (!isHttpUrl(value)) return false;
  try {
    const parsed = new URL(value);
    const allowedHosts = new Set(['matchora.pro', 'es.matchora.pro', 'matchora.st', 'matchora.to']);
    return parsed.protocol === 'https:'
      && allowedHosts.has(parsed.hostname.toLowerCase())
      && /^\/embed\/(?:match|channel)\//i.test(parsed.pathname);
  } catch {
    return false;
  }
}

function getActiveSport3Channel(payload: SportsApiPayload, preferredChannelId: string): ApiObject | null {
  const playableChannels = asArray(payload.channels).filter((channel) =>
    channel.playing === true
    && channel.dead !== true
    && isSport3EmbedUrl(channel.embed_url));
  return playableChannels.find((channel) => asText(channel.id) === preferredChannelId)
    || playableChannels[0]
    || null;
}

function getSport3EmbedUrl(payload: SportsApiPayload, activeChannel: ApiObject | null): string {
  const stream = asObject(payload.stream);
  const event = asObject(payload.event);
  const candidate = activeChannel?.embed_url || stream.embed_url || event.embed_url || payload.embed_url;
  return isSport3EmbedUrl(candidate) ? candidate : '';
}

function isVideoSegment(bytes: Uint8Array, contentType: string): boolean {
  if (!bytes.length || contentType.toLowerCase().startsWith('image/')) return false;
  const boxType = String.fromCharCode(...bytes.slice(4, 8));
  const isFragmentedMp4 = ['ftyp', 'styp', 'moof', 'mdat'].includes(boxType);
  const isTransportStream = bytes[0] === 0x47;
  return isFragmentedMp4 || isTransportStream;
}

async function hasPlayableHlsSegment(
  playlistUrl: string,
  signal?: AbortSignal,
  depth = 0,
): Promise<boolean> {
  try {
    const playlistResponse = await fetchWithTimeout(playlistUrl, signal, {
      Accept: 'application/vnd.apple.mpegurl, application/x-mpegURL, */*',
    });
    if (!playlistResponse.ok) return false;
    const playlist = await playlistResponse.text();
    if (!playlist.trimStart().startsWith('#EXTM3U')) return false;

    const lines = playlist.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const mediaUrls = lines.filter((line) => !line.startsWith('#'));
    if (!mediaUrls.length) return false;
    if (lines.some((line) => line.startsWith('#EXT-X-STREAM-INF'))) {
      if (depth >= 2) return false;
      for (const mediaUrl of mediaUrls.slice(0, 3)) {
        const variantUrl = new URL(mediaUrl, playlistResponse.url || playlistUrl).toString();
        if (await hasPlayableHlsSegment(variantUrl, signal, depth + 1)) return true;
      }
      return false;
    }

    const segmentUrl = new URL(mediaUrls[0], playlistResponse.url || playlistUrl).toString();
    const segmentResponse = await fetchWithTimeout(segmentUrl, signal, {
      Accept: 'video/*, application/octet-stream;q=0.9, */*;q=0.8',
      Range: 'bytes=0-15',
    });
    if (segmentResponse.status !== 206) return false;
    const contentRange = segmentResponse.headers.get('content-range') || '';
    if (!/^bytes\s+0-\d+\//i.test(contentRange)) return false;
    const contentType = segmentResponse.headers.get('content-type') || '';
    if (contentType.toLowerCase().startsWith('image/')) return false;
    const bytes = new Uint8Array(await segmentResponse.arrayBuffer());
    return isVideoSegment(bytes, contentType);
  } catch (error) {
    if (signal?.aborted) throw error;
    return false;
  }
}

async function resolveSport3Stream(
  payload: SportsApiPayload,
  matchId: string,
  signal?: AbortSignal,
): Promise<SportsStream | null> {
  const stream = asObject(payload.stream);
  const attempt = asObject(stream.play_attempt);
  const response = asObject(attempt.response);
  const channelId = asText(response.channel_id || attempt.channel_id);
  const activeChannel = getActiveSport3Channel(payload, channelId);
  const title = asText(activeChannel?.name, 'Live match feed');
  const quality = asText(activeChannel?.quality);
  const language = asText(activeChannel?.lang);
  const hlsUrl = getSport3StreamUrl(payload);

  if (hlsUrl && await hasPlayableHlsSegment(hlsUrl, signal)) {
    return {
      id: asText(activeChannel?.id, channelId || `${matchId}-live`),
      title,
      url: hlsUrl,
      playback: 'hls',
      quality,
      language,
    };
  }

  const embedUrl = getSport3EmbedUrl(payload, activeChannel);
  return embedUrl
    ? {
      id: asText(activeChannel?.id, channelId || `${matchId}-embed`),
      title,
      url: embedUrl,
      playback: 'embed',
      quality,
      language,
    }
    : null;
}

function mapHighlight(rawValue: unknown, index: number): SportsHighlight | null {
  const raw = asObject(rawValue);
  const videoUrl = raw.path || raw.playPath || raw.url || raw.videoUrl || raw.streamUrl || raw.m3u8;
  const cover = typeof raw.cover === 'string' ? raw.cover : asObject(raw.cover).url;
  const title = asText(raw.title || raw.name).trim();
  if (!title || !isHttpUrl(videoUrl)) return null;
  return {
    id: asText(raw.id || raw.videoId, `highlight-${index + 1}`),
    title,
    imageUrl: isHttpUrl(cover) ? cover : '',
    videoUrl,
    duration: parseNumeric(raw.duration) || 0,
    matchId: asText(raw.matchId),
  };
}

export async function getSportsHighlights(signal?: AbortSignal): Promise<SportsHighlight[]> {
  const payload = await fetchSports('replays', signal, (value) => Array.isArray(value.replays));
  const replays = payload.replays || [];
  return replays.flatMap((replay, replayIndex) => {
    const recordings = Array.isArray(replay.recordings) ? replay.recordings : [];
    const title = [replay.home, replay.away].map((value) => asText(value).trim()).filter(Boolean).join(' vs ');
    return recordings
      .map((recording, recordingIndex) => mapHighlight({
        ...asObject(recording),
        title: asText(asObject(recording).title || replay.title, title || 'Match replay'),
        matchId: replay.id,
      }, replayIndex * 100 + recordingIndex))
      .filter((item): item is SportsHighlight => !!item);
  });
}

function mapStats(value: unknown): SportsStat[] {
  const periods = asArray(value);
  const source: ApiObject[] = periods.some((period) => Array.isArray(period.items))
    ? periods.flatMap((period) => asArray(period.items).map((item) => ({ ...item, category: period.period })))
    : periods;
  return source.map((raw) => {
    const rawName = asText(raw.name || raw.statCode, 'Stat').replace(/^STAT_TYPE_/, '').replace(/_/g, ' ');
    const name = rawName.toLowerCase().replace(/\b\w/g, (letter) => letter.toUpperCase());
    const unit = asText(raw.unit);
    const valueFor = (item: unknown) => {
      const value = typeof item === 'string' || typeof item === 'number' ? item : null;
      return value !== null && unit.includes('PERCENT') ? `${value}%` : value;
    };
    return {
      name,
      category: asText(raw.category),
      isMajor: Boolean(raw.isMajor),
      home: valueFor(raw.home ?? raw.homeValue),
      away: valueFor(raw.away ?? raw.awayValue),
    };
  });
}

function mapHeadToHead(value: unknown): ApiObject[] {
  return asArray(value).flatMap((scope) =>
    asArray(scope.groups).flatMap((group) =>
      asArray(group.matches).map((raw) => ({
        ...raw,
        scope: scope.scope,
        competition: asObject(group.stage).name,
        score: {
          display: `${asText(asObject(raw.home).score, '—')} - ${asText(asObject(raw.away).score, '—')}`,
        },
      })),
    ),
  );
}

function mapStandings(value: unknown): ApiObject[] {
  return asArray(value).flatMap((group) => asArray(group.memberList).map((row) => ({
    ...row,
    group: group.localGroup || group.group,
  })));
}

function mapMissingPlayers(value: unknown): { home: ApiObject[]; away: ApiObject[] } {
  if (Array.isArray(value)) return { home: value.map(asObject), away: [] };
  const raw = asObject(value);
  return {
    home: asArray(raw.home),
    away: asArray(raw.away),
  };
}

function mapLineupTeam(value: unknown, fallback: SportsTeam): SportsTeam {
  const raw = asObject(value);
  const mapPlayers = (players: unknown, status: string) => asArray(players).map((player) => ({
    ...player,
    id: player.playerId || player.id,
    jerseyNumber: player.shirtNumber ?? player.jerseyNumber,
    formationSlot: player.position || player.formationSlot,
    status: player.status || status,
  }));
  return mapTeam({
    ...raw,
    lineupStatus: raw.status,
    lineups: [
      ...mapPlayers(raw.starters, 'Starting'),
      ...mapPlayers(raw.substitutes || raw.bench, 'Substitute'),
    ],
  }, fallback);
}

export async function getMatchDetail(
  matchId: string,
  signal?: AbortSignal,
  initialMatch?: Match,
): Promise<MatchDetails> {
  const detailIsValid = (payload: SportsApiPayload) => Boolean(payload.id || asObject(payload.event).id);
  const payload = await fetchSports(
    `events/${encodeURIComponent(matchId)}`,
    signal,
    detailIsValid,
  );
  const rawMatch = asObject(payload.event || payload);
  const match = mapSport3Event(rawMatch, initialMatch);
  const matchupId = asText(rawMatch.matchupId, initialMatch?.matchupId || '');
  const optionalRequest = async (
    path: string,
    isValid: (value: SportsApiPayload) => boolean | Promise<boolean>,
  ): Promise<SportsApiPayload> => {
    try {
      return await fetchSports(path, signal, isValid);
    } catch (error) {
      if (signal?.aborted) throw error;
      return {};
    }
  };
  let resolvedStream: SportsStream | null = null;
  await optionalRequest(
    `stream/${encodeURIComponent(matchId)}`,
    async (value) => {
      resolvedStream = await resolveSport3Stream(value, matchId, signal);
      return !!resolvedStream;
    },
  );
  const streams = resolvedStream ? [resolvedStream] : [];
  const events = asArray(rawMatch.events);
  const standings = asArray(rawMatch.standings);
  const odds = [...asArray(rawMatch.oddsList), ...asArray(rawMatch.marketOdds)];

  return {
    match,
    matchupId,
    competitionGroup: asText(rawMatch.competitionGroup || rawMatch.league),
    groupName: asText(rawMatch.groupName),
    seasonNum: asText(rawMatch.seasonNum),
    preciseGameTime: asText(rawMatch.preciseGameTime),
    justEnded: Boolean(rawMatch.justEnded),
    showCountdown: Boolean(rawMatch.showCountdown),
    streams,
    stages: asArray(rawMatch.stages),
    venue: asText(asObject(rawMatch.venue).name || rawMatch.stadium),
    stadium: asText(asObject(rawMatch.stadium).name || rawMatch.stadium),
    officials: asArray(rawMatch.officials),
    missingPlayers: mapMissingPlayers(rawMatch.missingPlayers),
    stats: mapStats(rawMatch.periods || rawMatch.stats),
    trends: asArray(rawMatch.trends),
    predictions: asArray(rawMatch.predictions),
    topPerformers: asArray(rawMatch.topPerformers),
    headToHead: mapHeadToHead(rawMatch.headToHead),
    events,
    standings,
    odds,
    flags: asObject(rawMatch.flags),
  };
}

export function isLive(match: Pick<Match, 'status' | 'shortStatus' | 'statusGroup' | 'startTime'>): boolean {
  return getMatchState(match) === 'live';
}

export function isEnded(match: Pick<Match, 'status' | 'shortStatus' | 'statusGroup' | 'startTime'>): boolean {
  return getMatchState(match) === 'completed';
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
