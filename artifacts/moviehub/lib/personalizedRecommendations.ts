import { GENRES } from './catalog';
import type { Movie } from './providers';
import { getDailyRecommendationIndex } from './dailyRecommendationNotificationCore';
export { filterPersonalizedMovies, rankRecentSearchMovies } from './searchRecommendationCore';

function metadataValues(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(metadataValues);
  if (value && typeof value === 'object') {
    const item = value as Record<string, unknown>;
    return [item.name, item.label, item.slug, item.genre]
      .flatMap(metadataValues);
  }
  return [];
}

export function getMovieGenreSlugs(movie: Movie): string[] {
  const metadata = [
    movie.genre,
    movie.genres,
    movie.tags,
    movie.categories,
  ].flatMap(metadataValues)
    .join(' ')
    .toLocaleLowerCase()
    .replace(/[^a-z0-9]+/g, ' ');

  return GENRES.filter((genre) => {
    const terms = [genre.slug, genre.label, genre.query]
      .map((term) => term.toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim())
      .filter(Boolean);
    return terms.some((term) => metadata.includes(term));
  }).map((genre) => genre.slug);
}

export function selectDailyMovie(
  movies: Movie[],
  dayKey: string,
  excludedIds: Set<string>,
): Movie | undefined {
  const seen = new Set<string>();
  const candidates = movies.filter((movie) => {
    const id = String(movie.subjectId || '').trim();
    const title = typeof movie.title === 'string' ? movie.title.trim() : '';
    if (!id || !title || excludedIds.has(id) || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  if (!candidates.length) return undefined;

  const index = getDailyRecommendationIndex(dayKey, candidates.length);
  return candidates[index];
}
