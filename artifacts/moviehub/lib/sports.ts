import { SPORTS_API_BASES } from './config';

type ApiObject = Record<string, any>;
export type SportType = string;
export type MatchState = 'live' | 'upcoming' | 'completed';

export interface SportCategory {
  id: string;
  name: string;
  slug: SportType;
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

export interface SportsNewsItem {
  id: string;
  title: string;
  imageUrl: string;
  publishedAt: string;
  sourceUrl: string;
  sourceId: string;
  summary: string;
}

export interface SportsNewsDetail extends SportsNewsItem {
  text: string;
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
  news: SportsNewsItem[];
  flags: ApiObject;
}

interface SportsApiPayload extends ApiObject {
  sports?: ApiObject[];
  matches?: ApiObject[];
  match?: ApiObject;
  streams?: unknown;
  sources?: unknown;
  news?: ApiObject[];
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

async function fetchWithTimeout(url: string, signal?: AbortSignal): Promise<Response> {
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener('abort', abortFromCaller, { once: true });

  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abortFromCaller);
  }
}

async function fetchSports(
  path: string,
  signal?: AbortSignal,
  isValid: (payload: SportsApiPayload) => boolean = () => true,
): Promise<SportsApiPayload> {
  const normalizedPath = path.replace(/^\/+/, '');

  for (const base of SPORTS_API_BASES) {
    if (signal?.aborted) throw new Error('Sports request cancelled.');
    try {
      const response = await fetchWithTimeout(`${base}/${normalizedPath}`, signal);
      const raw = await response.json().catch(() => null);
      const payload = parseResponse(raw);
      if (!response.ok || !payload || isApiFailure(payload) || !isValid(payload)) continue;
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

function mapCategory(raw: ApiObject): SportCategory | null {
  const slug = normalizeSportSlug(raw.slug || raw.name);
  if (!slug || slug === 'other') return null;
  return {
    id: asText(raw.id, slug),
    name: slug === 'football' ? 'Football' : asText(raw.name, slug),
    slug,
  };
}

export async function getSportsCategories(signal?: AbortSignal): Promise<SportCategory[]> {
  const payload = await fetchSports(
    'sports',
    signal,
    (value) => Array.isArray(value.sports) && value.sports.length > 0,
  );
  const seen = new Set<string>();
  return (payload.sports || [])
    .map(mapCategory)
    .filter((category): category is SportCategory => {
      if (!category || seen.has(category.slug)) return false;
      seen.add(category.slug);
      return true;
    });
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
  return {
    id: asText(raw.id, fallback?.id || ''),
    name,
    shortName: asText(raw.shortName, fallback?.shortName || initials(name)),
    logo: isHttpUrl(raw.logo) ? raw.logo : fallback?.logo || '',
    color: asText(raw.color, fallback?.color || ''),
    score: parseNumeric(scoreValue ?? raw.score) ?? fallback?.score ?? null,
    isWinner: Boolean(raw.isWinner ?? fallback?.isWinner),
    formation,
    lineupStatus: asText(raw.lineupStatus, fallback?.lineupStatus || ''),
    lineups: asArray(raw.lineups).length ? asArray(raw.lineups) : fallback?.lineups || [],
    recentMatchIds: Array.isArray(raw.recentMatchIds)
      ? raw.recentMatchIds.map((id: unknown) => asText(id))
      : fallback?.recentMatchIds || [],
  };
}

function readMatchPageUrl(...values: unknown[]): string {
  for (const value of values) {
    const raw = asObject(value);
    for (const key of ['matchPageUrl', 'matchUrl', 'pageUrl', 'url']) {
      if (isHttpUrl(raw[key])) return raw[key];
    }
  }
  return '';
}

function mapMatch(rawValue: unknown, fallback?: Match): Match {
  const raw = asObject(rawValue);
  const id = asText(raw.id, fallback?.id || '');
  const sport = asText(raw.sport, fallback?.sport || 'Sports');
  const type = normalizeSportSlug(raw.slug || raw.type || sport);
  const rawScore = asObject(raw.score);
  const homeScore = parseNumeric(rawScore.home ?? asObject(raw.home).score);
  const awayScore = parseNumeric(rawScore.away ?? asObject(raw.away).score);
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
  return {
    id,
    sportId: asText(raw.sportId, fallback?.sportId || ''),
    sport,
    type,
    competition: asText(raw.competition, fallback?.competition || 'Sports'),
    competitionId: asText(raw.competitionId, fallback?.competitionId || ''),
    roundName: asText(raw.roundName || raw.round || raw.groupName, fallback?.roundName || ''),
    startTime: asText(raw.startTime, fallback?.startTime || ''),
    status: asText(raw.status, fallback?.status || ''),
    shortStatus: asText(raw.shortStatus, fallback?.shortStatus || raw.status || ''),
    statusGroup: parseNumeric(raw.statusGroup) ?? fallback?.statusGroup ?? null,
    gameTime: asText(raw.gameTime || raw.preciseGameTime, fallback?.gameTime || ''),
    score,
    home: mapTeam(raw.home, fallback?.home, homeScore),
    away: mapTeam(raw.away, fallback?.away, awayScore),
    hasLineups: Boolean(raw.hasLineups || flags.hasLineups || fallback?.hasLineups),
    matchupId: asText(raw.matchupId, fallback?.matchupId || ''),
    matchPageUrl: readMatchPageUrl(raw, fallback),
  };
}

export function getMatchState(match: Pick<Match, 'status' | 'shortStatus' | 'statusGroup' | 'startTime'>): MatchState {
  const status = `${match.shortStatus} ${match.status}`.trim();
  if (match.statusGroup === 3 || /\b(live|in progress|first half|second half|1st half|2nd half|quarter|period|set \d)\b/i.test(status)) {
    return 'live';
  }
  if (match.statusGroup === 4 || /\b(final|full time|ended|finished|result|cancelled|abandoned)\b/i.test(status)) {
    return 'completed';
  }
  if (match.statusGroup === 1 || /\b(sched(?:uled)?\.?|upcoming|not\s*started|notstart|delayed|postponed)\b/i.test(status)) {
    return 'upcoming';
  }
  const startAt = getMatchStartDate(match)?.getTime() || 0;
  return startAt > Date.now() ? 'upcoming' : 'completed';
}

function localDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export async function getMatches(
  sport?: SportType | null,
  date = localDateString(new Date()),
  signal?: AbortSignal,
): Promise<Match[]> {
  const params = new URLSearchParams({ date, days: '0' });
  if (sport && sport !== 'all') params.set('sport', normalizeSportSlug(sport));
  const payload = await fetchSports(
    `games?${params.toString()}`,
    signal,
    (value) => Array.isArray(value.matches),
  );
  const requestedSport = sport && sport !== 'all' ? normalizeSportSlug(sport) : null;
  return (payload.matches || [])
    .map((raw) => mapMatch(raw))
    .filter((match) => match.id && (!requestedSport || match.type === requestedSport));
}

function collectSourceRecords(value: unknown): ApiObject[] {
  if (Array.isArray(value)) {
    return value.map((item) => typeof item === 'string' ? { url: item } : asObject(item));
  }
  const object = asObject(value);
  const nested = ['streams', 'sources', 'items', 'list', 'data']
    .flatMap((key) => Array.isArray(object[key]) ? object[key] : []);
  return nested.map((item) => typeof item === 'string' ? { url: item } : asObject(item));
}

function mapStream(rawValue: unknown, index: number, matchId: string): SportsStream | null {
  const raw = asObject(rawValue);
  const urlValue = raw.streamUrl || raw.url || raw.path || raw.src;
  if (!isHttpUrl(urlValue)) return null;
  try {
    const parsed = new URL(urlValue);
    const embedded = parsed.searchParams.get('url') || parsed.searchParams.get('u');
    if (embedded && embedded !== urlValue) return null;
    if (/\.(?:html?|php)$/i.test(parsed.pathname)) return null;
  } catch {
    return null;
  }
  return {
    id: asText(raw.id, `${matchId}-stream-${index + 1}`),
    title: asText(raw.title || raw.name || raw.label, `Stream ${index + 1}`),
    url: urlValue,
    quality: asText(raw.quality || raw.resolution, ''),
    language: asText(raw.language || raw.lang, ''),
  };
}

function mapStreams(payload: SportsApiPayload, matchId: string): SportsStream[] {
  const sources = [
    ...collectSourceRecords(payload.streams),
    ...collectSourceRecords(payload.sources),
  ];
  const unique = new Map<string, SportsStream>();
  sources.forEach((raw, index) => {
    const stream = mapStream(raw, index, matchId);
    if (stream) unique.set(stream.url, stream);
  });
  return [...unique.values()];
}

function mapNewsItem(rawValue: unknown, index = 0): SportsNewsItem | null {
  const raw = asObject(rawValue);
  const title = asText(raw.title || raw.headline);
  if (!title) return null;
  const imageValue = typeof raw.image === 'string' ? raw.image : asObject(raw.image).url;
  const summary = asText(raw.summary || raw.description || raw.descriptionText || raw.deck);
  const sourceUrl = isHttpUrl(raw.sourceUrl) ? raw.sourceUrl : isHttpUrl(raw.url) ? raw.url : '';
  return {
    id: asText(raw.id || raw.newsId || raw.sourceId, `news-${index + 1}`),
    title,
    imageUrl: isHttpUrl(imageValue) ? imageValue : '',
    publishedAt: asText(raw.publishDate || raw.publishedAt || raw.date || raw.createTime),
    sourceUrl,
    sourceId: asText(raw.sourceId, ''),
    summary,
  };
}

export async function getSportsNews(limit = 12, signal?: AbortSignal): Promise<SportsNewsItem[]> {
  const boundedLimit = Math.max(1, Math.min(30, Math.floor(limit)));
  const payload = await fetchSports(
    `news?limit=${boundedLimit}`,
    signal,
    (value) => Array.isArray(value.news),
  );
  return (payload.news || [])
    .map((item, index) => mapNewsItem(item, index))
    .filter((item): item is SportsNewsItem => !!item);
}

export async function getSportsNewsDetail(
  news: Pick<SportsNewsItem, 'id' | 'sourceUrl'>,
  signal?: AbortSignal,
): Promise<SportsNewsDetail> {
  const validArticle = (payload: SportsApiPayload) => typeof payload.text === 'string' && payload.text.length > 0;
  let payload: SportsApiPayload;
  try {
    payload = await fetchSports(`newsdetails/${encodeURIComponent(news.id)}`, signal, validArticle);
  } catch {
    if (signal?.aborted || !isHttpUrl(news.sourceUrl)) throw new Error('This sports article is temporarily unavailable.');
    const params = new URLSearchParams({ url: news.sourceUrl });
    payload = await fetchSports(`newsdetails?${params.toString()}`, signal, validArticle);
  }

  const item = mapNewsItem({
    id: news.id,
    title: payload.title,
    image: payload.image,
    url: payload.url,
  });
  return {
    ...(item || {
      id: news.id,
      title: 'Sports news',
      imageUrl: '',
      publishedAt: '',
      sourceUrl: '',
      sourceId: '',
      summary: '',
    }),
    sourceUrl: isHttpUrl(payload.url) ? payload.url : item?.sourceUrl || news.sourceUrl,
    text: asText(payload.text),
  };
}

function mapStats(value: unknown): SportsStat[] {
  return asArray(value).map((raw) => ({
    name: asText(raw.name, 'Stat'),
    category: asText(raw.category),
    isMajor: Boolean(raw.isMajor),
    home: typeof raw.home === 'string' || typeof raw.home === 'number' ? raw.home : null,
    away: typeof raw.away === 'string' || typeof raw.away === 'number' ? raw.away : null,
  }));
}

function getMatchNews(value: unknown): SportsNewsItem[] {
  return asArray(value)
    .map((raw, index) => mapNewsItem(raw, index))
    .filter((item): item is SportsNewsItem => !!item);
}

function mapMissingPlayers(value: unknown): { home: ApiObject[]; away: ApiObject[] } {
  if (Array.isArray(value)) return { home: value.map(asObject), away: [] };
  const raw = asObject(value);
  return {
    home: asArray(raw.home),
    away: asArray(raw.away),
  };
}

export async function getMatchDetail(
  matchId: string,
  signal?: AbortSignal,
  initialMatch?: Match,
): Promise<MatchDetails> {
  const params = new URLSearchParams({ gameId: matchId });
  if (initialMatch?.matchupId) params.set('matchupId', initialMatch.matchupId);
  if (initialMatch?.matchPageUrl) params.set('url', initialMatch.matchPageUrl);
  const detailIsValid = (payload: SportsApiPayload) => Boolean(asObject(payload.match).id);

  let payload: SportsApiPayload;
  try {
    payload = await fetchSports(`match/details?${params.toString()}`, signal, detailIsValid);
  } catch {
    if (signal?.aborted) throw new Error('Sports request cancelled.');
    const suffix = new URLSearchParams();
    if (initialMatch?.matchupId) suffix.set('matchupId', initialMatch.matchupId);
    if (initialMatch?.matchPageUrl) suffix.set('url', initialMatch.matchPageUrl);
    const query = suffix.toString();
    payload = await fetchSports(
      `match/${encodeURIComponent(matchId)}${query ? `?${query}` : ''}`,
      signal,
      detailIsValid,
    );
  }

  const rawMatch = asObject(payload.match);
  const match = mapMatch(rawMatch, initialMatch);
  const matchupId = asText(payload.matchupId || rawMatch.matchupId, initialMatch?.matchupId || '');
  const matchPageUrl = readMatchPageUrl(rawMatch, payload, initialMatch);
  let streams = mapStreams(payload, matchId);

  if (!streams.length && matchPageUrl) {
    const streamParams = new URLSearchParams({ url: matchPageUrl });
    try {
      const streamPayload = await fetchSports(
        `streams?${streamParams.toString()}`,
        signal,
        (value) => mapStreams(value, matchId).length > 0,
      );
      streams = mapStreams(streamPayload, matchId);
    } catch {
      if (signal?.aborted) throw new Error('Sports request cancelled.');
    }
  }

  return {
    match,
    matchupId,
    competitionGroup: asText(rawMatch.competitionGroup),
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
    stats: mapStats(rawMatch.stats),
    trends: asArray(rawMatch.trends),
    predictions: asArray(rawMatch.predictions),
    topPerformers: asArray(rawMatch.topPerformers),
    headToHead: asArray(rawMatch.headToHead),
    news: getMatchNews(rawMatch.news),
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
