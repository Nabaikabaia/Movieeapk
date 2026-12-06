import type { Movie } from './providers';

export const DAILY_RECOMMENDATION_PICKS_STORAGE_KEY = 'moviehub-daily-recommendation-picks-v1';
export const DAILY_RECOMMENDATION_NOTIFICATION_CHANNEL = 'daily-recommendations';
export const DAILY_RECOMMENDATION_NOTIFICATION_HOUR = 9;
export const DAILY_RECOMMENDATION_NOTIFICATION_MINUTE = 0;

export type DailyRecommendationPick = {
  subjectId: string;
  subjectType: number;
  title: string;
  detailPath: string;
  description: string;
  imageUrl: string;
  releaseDate: string;
  rating: string;
};

function plainText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/<[^>]*>/g, ' ')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function secureImageUrl(movie: Record<string, unknown>): string {
  const cover = movie.cover && typeof movie.cover === 'object'
    ? (movie.cover as Record<string, unknown>).url
    : undefined;
  const candidate = [cover, movie.posterUrl, movie.imageUrl, movie.image]
    .find((value) => typeof value === 'string' && value.trim());
  const url = typeof candidate === 'string' ? candidate.trim() : '';
  return /^https:\/\//i.test(url) ? url.slice(0, 2048) : '';
}

export function normalizeDailyRecommendationPicks(value: unknown): DailyRecommendationPick[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const picks: DailyRecommendationPick[] = [];

  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const movie = entry as Record<string, unknown>;
    const subjectId = String(movie.subjectId || '').trim().slice(0, 128);
    const title = plainText(movie.title, 160);
    if (!subjectId || !title || seen.has(subjectId)) continue;
    seen.add(subjectId);
    picks.push({
      subjectId,
      subjectType: Number.isFinite(Number(movie.subjectType)) ? Number(movie.subjectType) : 1,
      title,
      detailPath: plainText(movie.detailPath, 512),
      description: plainText(movie.description || movie.postTitle, 420),
      imageUrl: secureImageUrl(movie),
      releaseDate: plainText(movie.releaseDate, 40),
      rating: plainText(movie.imdbRatingValue, 12),
    });
  }

  return picks;
}

export function getDailyRecommendationIndex(dayKey: string, candidateCount: number): number {
  if (!Number.isInteger(candidateCount) || candidateCount <= 0) return -1;
  const dayParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);
  const parsedDay = dayParts
    ? Date.UTC(Number(dayParts[1]), Number(dayParts[2]) - 1, Number(dayParts[3])) / 86_400_000
    : Number.NaN;
  const fallbackSeed = Array.from(dayKey).reduce(
    (seed, character) => (seed * 31 + character.charCodeAt(0)) >>> 0,
    7,
  );
  const daySeed = Number.isFinite(parsedDay) ? Math.floor(parsedDay) : fallbackSeed;
  return ((daySeed % candidateCount) + candidateCount) % candidateCount;
}

export function selectDailyRecommendationForDay<T>(items: T[], dayKey: string): T | undefined {
  const index = getDailyRecommendationIndex(dayKey, items.length);
  return index < 0 ? undefined : items[index];
}

export function getDailyRecommendationNotificationCopy(pick: DailyRecommendationPick) {
  return {
    title: pick.title,
    body: pick.description || 'A daily movie pick selected for you.',
    imageUrl: pick.imageUrl,
    data: { screen: 'daily-picks', subjectId: pick.subjectId },
  };
}

export function toDailyRecommendationPicks(movies: Movie[]): DailyRecommendationPick[] {
  return normalizeDailyRecommendationPicks(movies);
}
