import {
  MOVIEBOX_STREAM_SOURCE_ENDPOINTS,
  MOVIEBOX_SUBTITLES_API,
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

export async function getStreams(movie: Movie, season = 0, episode = 0): Promise<Stream[]> {
  const params = new URLSearchParams({
    subjectId: String(movie.subjectId),
    detailPath: String(movie.detailPath || ''),
    season: String(season),
    episode: String(episode),
  }).toString();
  let receivedResponse = false;

  for (const endpoint of MOVIEBOX_STREAM_SOURCE_ENDPOINTS) {
    try {
      const payload = await safe(`${endpoint}?${params}`, undefined, 12_000);
      receivedResponse = true;
      const raw = Array.isArray(payload?.streams)
        ? payload.streams
        : Array.isArray(payload?.data?.streams)
          ? payload.data.streams
          : [];
      const streams = raw.map((x: any, i: number) => {
        const url = String(x.playUrl || x.url || x.downloadUrl || '');
        const rawSize = Number.parseInt(String(x.size_bytes ?? x.size ?? ''), 10);
        const sizeMb = Number(x.size_mb);
        const rawQuality = String(x.resolutions || x.quality || '480');
        const rawSubtitles = Array.isArray(x.subtitles) ? x.subtitles : [];
        const quality = rawQuality.replace(/[^\d]/g, '') || rawQuality;
        return {
          id: String(x.id || `${movie.subjectId}-${season}-${episode}-stream-${i}`),
          url,
          proxyUrl: String(x.playUrl || x.url || ''),
          downloadUrl: String(x.downloadUrl || x.playUrl || x.url || ''),
          quality,
          size: String(x.size || (rawSize > 0
            ? formatMovieboxSize(rawSize)
            : sizeMb > 0
              ? `${sizeMb} MB`
              : '—')),
          format: x.format || 'MP4',
          audioTracks: [],
          subtitles: rawSubtitles
            .filter((subtitle: any) => subtitle.url || subtitle.file || subtitle.src)
            .map((subtitle: any) => ({
              language: String(subtitle.language_name || subtitle.lanName || subtitle.language || subtitle.lan || subtitle.label || 'Subtitle'),
              code: String(subtitle.language || subtitle.lan || subtitle.code || ''),
              url: String(subtitle.url || subtitle.file || subtitle.src || ''),
            })),
        } as Stream;
      }).filter((stream: Stream) => /^https?:\/\//i.test(stream.url));

      if (streams.length) return streams;
    } catch {
      // Try the next configured server without exposing endpoint details to the UI.
    }
  }

  if (receivedResponse) return [];
  throw new Error('Could not load playback sources. Check your internet connection and try again.');
}
export async function getSubtitles(movie: Movie, stream: Stream, season = 0, episode = 0): Promise<Stream['subtitles']> {
  const params = new URLSearchParams({
    format: String(stream.format || 'MP4'),
    streamId: String(stream.id),
    subjectId: String(movie.subjectId),
    detailPath: String(movie.detailPath || ''),
    season: String(season),
    episode: String(episode),
  });
  try {
    const payload = await safe(`${MOVIEBOX_SUBTITLES_API}?${params}`, undefined, 20_000);
    const captions = Array.isArray(payload.subtitles) ? payload.subtitles : [];
    return captions
      .filter((caption: any) => caption.url || caption.downloadUrl)
      .map((caption: any) => ({
        language: String(caption.language_name || caption.language || 'Subtitle'),
        code: String(caption.language || caption.code || ''),
        url: String(caption.url || caption.downloadUrl),
      }));
  } catch {
    return [];
  }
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
