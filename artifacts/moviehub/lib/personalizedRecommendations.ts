import { GENRES } from './catalog';
import type { Movie } from './providers';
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
    const id = String(movie.subjectId || '');
    if (!id || !movie.title || excludedIds.has(id) || seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  if (!candidates.length) return undefined;

  const dayParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayKey);
  const parsedDay = dayParts
    ? Date.UTC(Number(dayParts[1]), Number(dayParts[2]) - 1, Number(dayParts[3])) / 86_400_000
    : Number.NaN;
  const fallbackSeed = Array.from(dayKey).reduce(
    (seed, character) => (seed * 31 + character.charCodeAt(0)) >>> 0,
    7,
  );
  const daySeed = Number.isFinite(parsedDay) ? Math.floor(parsedDay) : fallbackSeed;
  const index = ((daySeed % candidates.length) + candidates.length) % candidates.length;
  return candidates[index];
}
