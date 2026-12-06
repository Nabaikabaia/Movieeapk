import type { Movie } from './providers';

export type PersonalizedMovieFilters = {
  watchedIds: Set<string>;
  hiddenIds: Set<string>;
  parentalControlsEnabled: boolean;
  isAdultContent: (movie: Movie) => boolean;
};

export function rankRecentSearchMovies(searchRows: readonly (readonly Movie[])[]): Movie[] {
  const scores = new Map<string, { movie: Movie; score: number; firstSeen: number }>();
  const termCount = searchRows.length;
  let firstSeen = 0;

  searchRows.forEach((movies, termIndex) => {
    const recencyWeight = (termCount - termIndex) * 10;
    movies.forEach((movie, resultIndex) => {
      const id = String(movie.subjectId || '').trim();
      if (!id || !movie.title) return;
      const score = recencyWeight + Math.max(1, movies.length - resultIndex);
      const existing = scores.get(id);
      if (existing) {
        existing.score += score;
      } else {
        scores.set(id, { movie, score, firstSeen });
        firstSeen += 1;
      }
    });
  });

  return [...scores.values()]
    .sort((left, right) => right.score - left.score || left.firstSeen - right.firstSeen)
    .map(({ movie }) => movie);
}

export function filterPersonalizedMovies(
  movies: readonly Movie[],
  filters: PersonalizedMovieFilters,
): Movie[] {
  const seen = new Set<string>();
  return movies.filter((movie) => {
    const id = String(movie.subjectId || '').trim();
    if (
      !id
      || !movie.title
      || filters.watchedIds.has(id)
      || filters.hiddenIds.has(id)
      || (filters.parentalControlsEnabled && filters.isAdultContent(movie))
      || seen.has(id)
    ) return false;
    seen.add(id);
    return true;
  });
}
