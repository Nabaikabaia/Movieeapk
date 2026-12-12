import {
  MOVIEBOX_BFF_BASE_URL,
  MOVIEBOX_BFF_HOST,
  MOVIEBOX_STREAM_HEADERS,
  MOVIEBOX_STREAM_SOURCE_ENDPOINTS,
  MOVIEBOX_SUBTITLES_ENDPOINTS,
  MOVIEBOX_WEB_ORIGIN,
  PLUTO_API_BASES,
  SUPABASE_PUBLISHABLE_KEY,
  SUPABASE_URL,
} from './config';
import { getPlutoPlaybackTarget, isTrustedPlutoMediaUrl } from './plutoChannelFavorites';
import { userSafeErrorMessage } from './userErrors';

export const NABEES_API = 'https://spcytnumhpqpiwfwhycx.supabase.co/functions/v1/rapid-function';
export const CONTENT_PROVIDERS = [
  { name: 'Nabees movie catalogue', host: 'rapid-function', feature: 'Discover, categories, search, details, recommendations, trailers' },
  { name: 'MovieBox sources', host: 'ordered source servers', feature: 'Movie and series source lookups with automatic fallback' },
  { name: 'Nabees search suggestions', host: 'mumubmrvkqcgzidqubcc.supabase.co', feature: 'Search suggestions' },
  { name: 'Pluto TV', host: 'ordered Pluto servers', feature: 'Live channels and verified channel streams' },
  { name: 'Nabees Sport3', host: 'ordered sports source servers', feature: 'Live fixtures, match details, and direct live media streams' },
  { name: 'Staff filmography', host: 'luefcuffcojxcqdmrngi.supabase.co', feature: 'Related filmography' },
  { name: 'Subtitles', host: 'caption service', feature: 'Caption lookup for supported streams' },
] as const;

export type PlutoCategory = {
  id: string;
  name: string;
  channelCount: number;
};

export type Movie = {
  subjectId: string;
  subjectType: number;
  title: string;
  detailPath?: string;
  cover?: { url?: string };
  description?: string;
  releaseDate?: string;
  imdbRatingValue?: string;
  [key: string]: any;
};

const ADULT_CONTENT_TERMS = /\b(adult|erotic|porn(?:ographic)?|xxx|hentai|explicit|sex(?:ual)?|uncensored|uncut)\b/i;

/**
 * The catalog sometimes returns isPornographic: false even on titles tagged
 * with Adult/Erotic genres, so check both explicit flags and descriptive tags.
 */
export function isAdultContent(movie: Movie | Record<string, any> | null | undefined): boolean {
  if (!movie) return false;
  const flags = [
    movie.isPornographic,
    movie.isAdult,
    movie.adult,
    movie.webHighRisk,
    movie.isExplicit,
  ];
  if (flags.some((flag) => flag === true || flag === 1 || flag === 'true')) return true;

  const metadata = [
    movie.genre,
    movie.genres,
    movie.tags,
    movie.categories,
    movie.contentRating,
    movie.ageRating,
    movie.ratingLabel,
    movie.title,
    movie.description,
    movie.postTitle,
  ].flatMap((value) => Array.isArray(value)
    ? value.map((item) => typeof item === 'string' ? item : item?.name || item?.label || '')
    : [typeof value === 'string' ? value : ''])
    .join(' ');

  return ADULT_CONTENT_TERMS.test(metadata);
}
export type AudioOption = {
  id: string;
  language: string;
  code: string;
  label: string;
  kind?: 'dub' | 'embedded';
  sourceSubjectId?: string;
  sourceDetailPath?: string;
  isOriginal?: boolean;
};
export type Stream = {
  id: string;
  url: string;
  proxyUrl: string;
  downloadUrl: string;
  quality: string;
  size: string;
  format: string;
  audioTracks: AudioOption[];
  subtitles: { language: string; code: string; url: string }[];
  headers?: Record<string, string>;
  sourceKind?: 'moviebox' | 'fallback';
};
const safe = async (url: string, init?: RequestInit, timeout = 16000) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  const abort = () => controller.abort();
  init?.signal?.addEventListener('abort', abort, { once: true });
  try {
    const res = await fetch(url, { ...init, signal: controller.signal });
    const data: any = await res.json();
    if (!res.ok || data?.success === false || (typeof data?.status === 'number' && data.status >= 400)) {
      throw new Error(userSafeErrorMessage(
        data?.message || data?.error,
        `Provider returned ${res.status}`,
      ));
    }
    return data;
  } catch (error) {
    throw new Error(userSafeErrorMessage(
      error,
      'Could not reach the service. Check your internet connection and try again.',
    ));
  } finally {
    clearTimeout(timer);
    init?.signal?.removeEventListener('abort', abort);
  }
};
const catalogue = async (path: string) => {
  const x = await safe(`${NABEES_API}${path}`);
  return x.data ?? x;
};
export type MoviePage = { items: Movie[]; hasMore: boolean; currentPage: number };
function moviePage(data: any, key: 'subjectList' | 'items', page: number): MoviePage {
  const items: Movie[] = Array.isArray(data?.[key]) ? data[key] : [];
  const pager = data?.pager || data?.pagination || {};
  const hasMore = typeof pager.hasMore === 'boolean'
    ? pager.hasMore
    : typeof data?.hasMore === 'boolean'
      ? data.hasMore
      : items.length > 0;
  return { items, hasMore, currentPage: Number(pager.page || data?.currentPage) || page };
}
export async function getMoviesPage(slug = 'popular', page = 1, perPage = 30): Promise<MoviePage> {
  const d = await catalogue(`/movies/${slug}?page=${page}&perPage=${perPage}`);
  return moviePage(d, 'subjectList', page);
}
export async function getMovies(slug = 'popular', page = 1, perPage = 30): Promise<Movie[]> {
  return (await getMoviesPage(slug, page, perPage)).items;
}
export async function getHome() {
  const [movies, series, trending] = await Promise.all([
    getMovies('popular'),
    getMovies('new-tv'),
    getMovies('top-list'),
  ]);
  return { movies: movies.filter(x => x.subjectType === 1), series: series.filter(x => x.subjectType === 2), trending };
}
export async function findMoviesPage(term: string, page = 1, perPage = 30, subjectType = 0): Promise<MoviePage> {
  const response = await safe(`${NABEES_API}/search`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keyword: term, page, perPage, subjectType }) });
  return moviePage(response.data ?? response, 'items', page);
}
export async function findMovies(term: string, page = 1, perPage = 30, subjectType = 0): Promise<Movie[]> {
  return (await findMoviesPage(term, page, perPage, subjectType)).items;
}
export type StaffFilmographyPage = { items: Movie[]; hasMore: boolean; totalCount: number; currentPage: number };
export async function getStaffFilmography(staffId: string, page = 1, perPage = 24): Promise<StaffFilmographyPage> {
  const query = new URLSearchParams({
    id: staffId,
    p: String(page),
    perPage: String(perPage),
  });
  const response = await safe(`${SUPABASE_URL}/functions/v1/staff?${query}`, {
    headers: {
      apikey: SUPABASE_PUBLISHABLE_KEY,
      Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
    },
  });
  const rawItems: Movie[] = response.data?.items || [];
  const seen = new Set<string>();
  const items = rawItems.filter((movie) => {
    const title = String(movie.title || '')
      .replace(/[\[(（【][^\])）】]*[\])）】]/g, '')
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .trim();
    if (!movie.subjectId || !title || seen.has(title)) return false;
    seen.add(title);
    return true;
  });
  return {
    items,
    hasMore: Boolean(response.data?.hasMore),
    totalCount: Number(response.data?.totalCount) || items.length,
    currentPage: Number(response.data?.currentPage) || page,
  };
}
export async function getSuggestions(term: string): Promise<Movie[]> {
  if (!term.trim()) return [];
  const d = await safe('https://mumubmrvkqcgzidqubcc.supabase.co/functions/v1/movies/search-suggest', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keyword: term, perPage: 8 }) });
  return (d.suggestions || d.data || []).map((x: any) => ({
    ...(x.subject || x),
    title: x.title || x.word || x.subject?.title || '',
    subjectId: x.subject?.subjectId || x.subjectId,
    cover: x.subject?.cover || x.cover,
    subjectType: x.subject?.subjectType ?? x.subjectType,
  })).filter((x: Movie) => !!x.title);
}
export async function getDetails(idOrPath: string) {
  let path = idOrPath;
  if (/^\d+$/.test(path)) {
    const d = await safe(`${NABEES_API}/search`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keyword: path, page: 1, perPage: 5, subjectType: 0 }) });
    const items = d.data?.items || [];
    const exactMatch = items.find((x: any) => String(x.subjectId) === path);
    if (!exactMatch?.detailPath) {
      throw new Error('Could not resolve this title to an exact details page.');
    }
    path = exactMatch.detailPath;
  }
  const d = await catalogue(`/details?detailPath=${encodeURIComponent(path)}`);
  return d;
}
export async function getRecommendations(id: string, detailData?: any): Promise<Movie[]> {
  try {
    const d = detailData || await getDetails(id);
    const fromDetails = (d.you_may_also_like || d.subject?.you_may_also_like || []).map((m: any) => ({
      ...m,
      subjectId: m.subjectId,
      title: m.title,
      cover: m.cover,
      subjectType: m.type || 1,
      detailPath: m.detailPath,
      imdbRatingValue: m.imdbRating,
      genre: m.genre || m.subject?.genre,
    }));
    if (fromDetails.length) return fromDetails;
    const genre = String(d.subject?.genre || '').split(',')[0].trim();
    if (!genre) return [];
    return (await findMovies(genre)).filter((movie) => movie.subjectId !== id).slice(0, 16);
  } catch {
    return [];
  }
}
function formatMovieboxSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(0)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${bytes} B`;
}

type MovieboxResponse = { ok: boolean; status: number; data: any; headers: Headers };

let guestToken = '';
let guestTokenExpiresAt = 0;
let guestTokenRequest: Promise<string> | null = null;

function getDeviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function readMovieboxToken(response: MovieboxResponse): string {
  try {
    const token = JSON.parse(response.headers.get('x-user') || '{}')?.token;
    if (typeof token === 'string' && token) return token;
  } catch {
    // Continue to the cookie-based token.
  }
  return (response.headers.get('set-cookie') || '').match(/(?:^|[,;]\s*)token=([^;,\s]+)/i)?.[1] || '';
}

async function requestMoviebox(
  path: string,
  params: Record<string, string>,
  token = '',
): Promise<MovieboxResponse> {
  const url = new URL(`${MOVIEBOX_BFF_BASE_URL.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`);
  Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, value));
  url.searchParams.set('host', MOVIEBOX_BFF_HOST);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  const headers: Record<string, string> = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'User-Agent': MOVIEBOX_STREAM_HEADERS['User-Agent'],
    Origin: MOVIEBOX_WEB_ORIGIN,
    Referer: `${MOVIEBOX_WEB_ORIGIN}/`,
    'X-Request-Lang': 'en',
    'X-Client-Info': JSON.stringify({ timezone: getDeviceTimezone() }),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
    headers.Cookie = `token=${token}`;
  }

  try {
    const response = await fetch(url.toString(), { headers, signal: controller.signal });
    let data: any = null;
    try {
      data = await response.json();
    } catch {
      data = null;
    }
    return { ok: response.ok, status: response.status, data, headers: response.headers };
  } catch (error) {
    throw new Error(userSafeErrorMessage(
      error,
      'Could not reach MovieBox. Check your internet connection and try again.',
    ));
  } finally {
    clearTimeout(timer);
  }
}

async function ensureMovieboxGuestToken(): Promise<string> {
  if (guestToken && Date.now() < guestTokenExpiresAt) return guestToken;
  if (guestTokenRequest) return guestTokenRequest;
  guestTokenRequest = (async () => {
    try {
      const response = await requestMoviebox('/home', {}, '');
      const token = readMovieboxToken(response);
      if (response.ok && token) {
        guestToken = token;
        guestTokenExpiresAt = Date.now() + 30 * 60_000;
      }
      return token;
    } catch {
      // The BFF allows public playback requests without a guest token.
      return '';
    } finally {
      guestTokenRequest = null;
    }
  })();
  return guestTokenRequest;
}

function isMovieboxAuthFailure(status: number, payload: any): boolean {
  const description = [payload?.message, payload?.reason, payload?.error].filter(Boolean).join(' ');
  return status === 401 || /\b(unauthori[sz]ed|authentication required|invalid token|expired token|token expired|jwt expired)\b/i.test(description);
}

async function requestMovieboxWithTokenRefresh(
  path: string,
  params: Record<string, string>,
): Promise<MovieboxResponse> {
  let token = await ensureMovieboxGuestToken();
  let response = await requestMoviebox(path, params, token);
  if (!isMovieboxAuthFailure(response.status, movieboxPayload(response))) return response;

  guestToken = '';
  guestTokenExpiresAt = 0;
  token = await ensureMovieboxGuestToken();
  response = await requestMoviebox(path, params, token);
  return response;
}

function movieboxPayload(response: MovieboxResponse): any {
  return response.data?.data ?? response.data ?? {};
}

function isMovieboxRegionalRestriction(status: number, payload: any): boolean {
  const description = [
    payload?.message,
    payload?.reason,
    payload?.error,
    payload?.code,
    payload?.limitedCode,
  ].filter(Boolean).join(' ');
  return status === 451
    || /\b(region|regional|geo(?:graphic)?|territor(?:y|ies)|country|location)\b.{0,50}\b(block(?:ed|ing)?|restrict(?:ed|ion)?|unavailable|unsupported|not available|not supported)\b/i.test(description)
    || /\b(block(?:ed|ing)?|restrict(?:ed|ion)?|unavailable|unsupported|not available|not supported)\b.{0,50}\b(region|regional|geo(?:graphic)?|territor(?:y|ies)|country|location)\b/i.test(description);
}

function normalizeMovieboxCaptions(input: any): Stream['subtitles'] {
  const payload = input?.data ?? input;
  const captions = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.subtitles)
      ? payload.subtitles
      : Array.isArray(payload?.captions)
        ? payload.captions
        : Array.isArray(payload?.captionList)
          ? payload.captionList
          : [];
  return captions.map((caption: any) => ({
    language: String(caption?.language_name || caption?.languageName || caption?.lanName || caption?.language || caption?.lang || caption?.lan || caption?.label || 'Subtitle'),
    code: String(caption?.languageCode || caption?.language || caption?.lang || caption?.lan || caption?.code || ''),
    url: String(caption?.url || caption?.subtitleUrl || caption?.downloadUrl || caption?.file || caption?.src || ''),
  })).filter((caption: Stream['subtitles'][number]) => /^https:\/\//i.test(caption.url));
}

function normalizeMovieboxStreams(
  input: any,
  movie: Movie,
  season: number,
  episode: number,
  sourceKind: Stream['sourceKind'],
): Stream[] {
  const payload = input?.data ?? input;
  const entries: Array<{ value: any; format: string }> = [
    ...(Array.isArray(payload?.streams) ? payload.streams.map((value: any) => ({ value, format: 'MP4' })) : []),
    ...(Array.isArray(payload?.hls) ? payload.hls.map((value: any) => ({ value, format: 'HLS' })) : []),
    ...(Array.isArray(payload?.dash) ? payload.dash.map((value: any) => ({ value, format: 'DASH' })) : []),
  ];
  return entries.map(({ value: rawValue, format }, index) => {
    const value = typeof rawValue === 'string' ? { url: rawValue } : rawValue || {};
    const url = String(value.url || value.playUrl || value.streamUrl || value.downloadUrl || value.src || '');
    const rawSize = Number.parseInt(String(value.size_bytes ?? value.size ?? ''), 10);
    const sizeMb = Number(value.size_mb);
    const rawQuality = String(value.resolution || value.resolutions || value.quality || value.label || '480');
    return {
      id: String(value.id || value.streamId || `${movie.subjectId}-${season}-${episode}-${format}-${index}`),
      url,
      proxyUrl: url,
      downloadUrl: String(value.downloadUrl || value.url || value.playUrl || value.streamUrl || ''),
      quality: rawQuality.replace(/[^\d]/g, '') || rawQuality,
      size: String(value.size || (rawSize > 0
        ? formatMovieboxSize(rawSize)
        : sizeMb > 0
          ? `${sizeMb} MB`
          : '—')),
      format: String(value.format || format),
      audioTracks: Array.isArray(value.audioTracks) ? value.audioTracks : [],
      subtitles: normalizeMovieboxCaptions(value.subtitles),
      headers: MOVIEBOX_STREAM_HEADERS,
      sourceKind,
    } as Stream;
  }).filter((stream) => /^https:\/\//i.test(stream.url));
}

function fallbackSourceParams(movie: Movie, season: number, episode: number): string {
  return new URLSearchParams({
    subjectId: String(movie.subjectId),
    detailPath: String(movie.detailPath || ''),
    season: String(season),
    episode: String(episode),
  }).toString();
}

async function getFallbackSubtitles(
  movie: Movie,
  stream: Stream,
  season: number,
  episode: number,
): Promise<Stream['subtitles']> {
  const params = new URLSearchParams({
    format: String(stream.format || 'MP4'),
    streamId: String(stream.id),
    subjectId: String(movie.subjectId),
    detailPath: String(movie.detailPath || ''),
    season: String(season),
    episode: String(episode),
  });
  for (const endpoint of MOVIEBOX_SUBTITLES_ENDPOINTS) {
    try {
      const payload = await safe(`${endpoint}?${params}`, undefined, 20_000);
      const captions = normalizeMovieboxCaptions(payload?.subtitles || payload?.data?.subtitles || []);
      if (captions.length) return captions;
    } catch {
      // Try API1 only if API2 fails or has no usable captions.
    }
  }
  return [];
}

export async function getStreams(movie: Movie, season = 0, episode = 0): Promise<Stream[]> {
  const primary = await requestMovieboxWithTokenRefresh('/subject/play', {
    subjectId: String(movie.subjectId),
    se: String(season),
    ep: String(episode),
  });
  const primaryData = movieboxPayload(primary);
  const directStreams = normalizeMovieboxStreams(primaryData, movie, season, episode, 'moviebox');
  if (directStreams.length) return directStreams;

  const regional = isMovieboxRegionalRestriction(primary.status, primaryData);
  if (!primary.ok && !regional) {
    throw new Error(userSafeErrorMessage(
      primaryData?.message || primaryData?.reason || primaryData?.error,
      'Could not load playback sources. Check your connection and try again.',
    ));
  }
  const shouldUseFallback = regional || primaryData?.hasResource === false || directStreams.length === 0;
  if (!shouldUseFallback) return [];

  let receivedFallbackResponse = false;
  const params = fallbackSourceParams(movie, season, episode);
  for (const endpoint of MOVIEBOX_STREAM_SOURCE_ENDPOINTS) {
    try {
      const payload = await safe(`${endpoint}?${params}`, undefined, 12_000);
      receivedFallbackResponse = true;
      const streams = normalizeMovieboxStreams(payload, movie, season, episode, 'fallback');
      if (streams.length) return streams;
    } catch {
      // API2 is first; continue to API1 only when it fails or has no usable streams.
    }
  }
  if (receivedFallbackResponse) {
    throw new Error('No playable stream is available for this title in your region right now.');
  }
  throw new Error('Could not load playback sources. Check your internet connection and try again.');
}

export async function getSubtitles(movie: Movie, stream: Stream, season = 0, episode = 0): Promise<Stream['subtitles']> {
  if (stream.sourceKind === 'fallback') {
    return getFallbackSubtitles(movie, stream, season, episode);
  }

  try {
    const primary = await requestMovieboxWithTokenRefresh('/subject/caption', {
      subjectId: String(movie.subjectId),
      se: String(season),
      ep: String(episode),
      streamId: String(stream.id),
    });
    const primaryData = movieboxPayload(primary);
    const captions = normalizeMovieboxCaptions(primaryData);
    if (captions.length) return captions;
    if (!isMovieboxRegionalRestriction(primary.status, primaryData)) return [];
  } catch {
    return [];
  }
  return getFallbackSubtitles(movie, stream, season, episode);
}
function isFlagged(value: unknown): boolean {
  return value === true || value === 1 || value === '1' || value === 'true';
}

function isVisiblePlutoChannel(channel: any): boolean {
  const closed = [
    channel.closed,
    channel.isClosed,
    channel.is_closed,
    channel.disabled,
    channel.unavailable,
  ].some(isFlagged) || ['closed', 'offline', 'unavailable', 'disabled', 'inactive'].includes(
    String(channel.status || channel.state || '').trim().toLowerCase(),
  );
  if (closed) return false;

  const categories = [channel.category, channel.categories, channel.genre, channel.genres]
    .flatMap((value) => Array.isArray(value) ? value : [value])
    .filter(Boolean);
  const adultRating = /(?:^|[^\w])(?:18\+|\+18)(?:$|[^\w])/i.test(
    [...categories, channel.name, channel.title, channel.contentRating, channel.ageRating]
      .filter(Boolean)
      .join(' '),
  );
  const adult = [
    channel.is_nsfw,
    channel.nsfw,
    channel.isNsfw,
    channel.adult,
    channel.isAdult,
    channel.is_adult,
    channel.isPornographic,
    channel.isExplicit,
  ].some(isFlagged) || adultRating || isAdultContent({
    ...channel,
    title: channel.title || channel.name,
    genre: categories,
    tags: [channel.tags, channel.contentRating, channel.ageRating].flatMap((value) =>
      Array.isArray(value) ? value : [value],
    ),
  });
  return !adult;
}

function getPlutoChannelList(payload: any): any[] {
  return Array.isArray(payload.channels)
    ? payload.channels
    : Array.isArray(payload.data?.channels)
      ? payload.data.channels
      : Array.isArray(payload.data)
        ? payload.data
        : [];
}

export async function getPluto() {
  let firstNonEmpty: any[] | undefined;
  for (const endpoint of PLUTO_API_BASES) {
    try {
      const d = await safe(`${endpoint}/channels`, undefined, 7000);
      const channels = getPlutoChannelList(d);
      if (!channels.length) continue;
      const visibleChannels = channels.filter((channel: any) =>
        !!channel && typeof channel === 'object' && isVisiblePlutoChannel(channel),
      );
      if (visibleChannels.length && !firstNonEmpty) firstNonEmpty = visibleChannels;
      if (visibleChannels.some((channel: any) => !!getPlutoPlaybackTarget(channel))) return visibleChannels;
    } catch {
      // Try the next configured Pluto server without exposing provider details in the app.
    }
  }
  if (firstNonEmpty) return firstNonEmpty;
  throw new Error('Pluto TV channels could not be loaded. Check your connection and try again.');
}

export async function getPlutoCategories(): Promise<PlutoCategory[]> {
  for (const endpoint of PLUTO_API_BASES) {
    try {
      const payload = await safe(`${endpoint}/categories`, undefined, 6500);
      const categories = Array.isArray(payload.categories) ? payload.categories : [];
      if (!categories.length) continue;
      return categories
        .map((category: any) => ({
          id: String(category.id || category.name || '').trim(),
          name: String(category.name || '').trim(),
          channelCount: Math.max(0, Number(category.channelCount) || 0),
        }))
        .filter((category: PlutoCategory) => category.id && category.name)
        .sort((left: PlutoCategory, right: PlutoCategory) => left.name.localeCompare(right.name));
    } catch {
      // Try the fallback server without exposing provider details in the app.
    }
  }
  return [];
}

export async function getPlutoCategory(name: string): Promise<any[]> {
  let receivedValidResponse = false;
  let firstResponse: any[] | undefined;
  for (const endpoint of PLUTO_API_BASES) {
    try {
      const params = new URLSearchParams({ name });
      const payload = await safe(`${endpoint}/category?${params.toString()}`, undefined, 6500);
      const channels = getPlutoChannelList(payload);
      receivedValidResponse = true;
      const visibleChannels = channels.filter((channel: any) =>
        !!channel && typeof channel === 'object' && isVisiblePlutoChannel(channel),
      );
      if (visibleChannels.length && !firstResponse) firstResponse = visibleChannels;
      if (visibleChannels.some((channel: any) => !!getPlutoPlaybackTarget(channel))) return visibleChannels;
    } catch {
      // Try the fallback server without exposing provider details in the app.
    }
  }
  if (receivedValidResponse) return firstResponse || [];
  throw new Error('Pluto TV categories are temporarily unavailable. Try again.');
}
export type PlutoGuideProgram = {
  title: string;
  episode?: string;
  start: string;
  stop: string;
};
export type PlutoChannelGuide = {
  current?: PlutoGuideProgram;
  upcoming?: PlutoGuideProgram;
};
export async function getPlutoGuide(): Promise<Record<string, PlutoChannelGuide>> {
  const now = Date.now();
  for (const endpoint of PLUTO_API_BASES) {
    try {
      const payload = await safe(`${endpoint}/guide?hours=6`, undefined, 5000);
      const channels = Array.isArray(payload.channels)
        ? payload.channels
        : Array.isArray(payload.data?.channels)
          ? payload.data.channels
          : [];
      if (!channels.length) continue;

      const guideByChannel: Record<string, PlutoChannelGuide> = {};
      for (const channel of channels) {
        const programs = (Array.isArray(channel?.timelines) ? channel.timelines : [])
          .map((program: any) => ({
            title: String(program?.title || program?.name || '').trim(),
            episode: String(program?.episode?.name || '').trim() || undefined,
            start: String(program?.start || ''),
            stop: String(program?.stop || ''),
            startTime: Date.parse(String(program?.start || '')),
            stopTime: Date.parse(String(program?.stop || '')),
          }))
          .filter((program: any) =>
            program.title &&
            Number.isFinite(program.startTime) &&
            Number.isFinite(program.stopTime) &&
            program.stopTime > program.startTime,
          )
          .sort((a: any, b: any) => a.startTime - b.startTime);
        const current = programs.find((program: any) => program.startTime <= now && program.stopTime > now);
        const upcoming = programs.find((program: any) => program.startTime > now);
        if (!current && !upcoming) continue;

        const channelGuide = {
          ...(current ? { current: { title: current.title, episode: current.episode, start: current.start, stop: current.stop } } : {}),
          ...(upcoming ? { upcoming: { title: upcoming.title, episode: upcoming.episode, start: upcoming.start, stop: upcoming.stop } } : {}),
        };
        const keys = [
          String(channel?.slug || '').trim().toLowerCase(),
          String(channel?.name || '').trim().toLowerCase(),
        ].filter(Boolean);
        if (channel?.number !== undefined && channel?.number !== null) keys.push(`number:${channel.number}`);
        for (const key of keys) guideByChannel[key] = channelGuide;
      }
      return guideByChannel;
    } catch {
      // Guide data is optional: try the next server, then let channel browsing continue without it.
    }
  }
  return {};
}
export async function verifyPluto(id: string) {
  const params = new URLSearchParams({ id });
  const toPlaylistUrl = (value: unknown): string | undefined => {
    return isTrustedPlutoMediaUrl(value) ? new URL(value).href : undefined;
  };

  const verifiedResponses = await Promise.all(PLUTO_API_BASES.map(async (endpoint) => {
    try {
      return await safe(`${endpoint}/verify?${params.toString()}`, undefined, 8000);
    } catch {
      // A failed resolver should not prevent the other configured servers from being checked.
      return undefined;
    }
  }));
  for (const verified of verifiedResponses) {
    const playlist = verified?.ok ? toPlaylistUrl(verified.m3u8) : undefined;
    if (playlist) return playlist;
  }

  for (const endpoint of PLUTO_API_BASES) {
    try {
      const direct = await safe(`${endpoint}/stream?${params.toString()}`, undefined, 8000);
      const playlist = toPlaylistUrl(direct.m3u8);
      if (playlist && await isPlutoManifestAvailable(playlist)) return playlist;
    } catch {
      // A direct URL is only usable after its HLS manifest responds successfully.
    }
  }
  throw new Error('This live channel is temporarily offline. Check your connection or try another channel.');
}

async function isPlutoManifestAvailable(url: string): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/vnd.apple.mpegurl, application/x-mpegURL, */*' },
      signal: controller.signal,
    });
    if (!response.ok) return false;
    return (await response.text()).trimStart().startsWith('#EXTM3U');
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
