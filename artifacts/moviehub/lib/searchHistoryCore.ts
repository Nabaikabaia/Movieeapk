export type SearchHistoryEntry = {
  query: string;
  searchedAt: number;
};

export type SearchHistoryStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
};

export const SEARCH_HISTORY_STORAGE_KEY = 'moviehub-search-history-v1';
export const SEARCH_HISTORY_LIMIT = 20;
const SEARCH_QUERY_MAX_LENGTH = 120;

export function normalizeSearchQuery(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, SEARCH_QUERY_MAX_LENGTH).trim();
}

export function searchQueryKey(value: unknown): string {
  return normalizeSearchQuery(value).toLocaleLowerCase();
}

export function normalizeSearchHistory(value: unknown): SearchHistoryEntry[] {
  if (!Array.isArray(value)) return [];
  const latestByQuery = new Map<string, SearchHistoryEntry>();

  for (const candidate of value) {
    if (!candidate || typeof candidate !== 'object') continue;
    const query = normalizeSearchQuery((candidate as SearchHistoryEntry).query);
    const searchedAt = Number((candidate as SearchHistoryEntry).searchedAt);
    if (query.length < 2 || !Number.isFinite(searchedAt) || searchedAt < 0) continue;

    const key = searchQueryKey(query);
    const previous = latestByQuery.get(key);
    if (!previous || searchedAt > previous.searchedAt) {
      latestByQuery.set(key, { query, searchedAt });
    }
  }

  return [...latestByQuery.values()]
    .sort((left, right) => right.searchedAt - left.searchedAt)
    .slice(0, SEARCH_HISTORY_LIMIT);
}

export function parseSearchHistory(raw: string | null): SearchHistoryEntry[] {
  if (!raw) return [];
  try {
    return normalizeSearchHistory(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function recordSearchQuery(
  entries: SearchHistoryEntry[],
  rawQuery: string,
  searchedAt = Date.now(),
): SearchHistoryEntry[] {
  const query = normalizeSearchQuery(rawQuery);
  if (query.length < 2 || !Number.isFinite(searchedAt) || searchedAt < 0) {
    return normalizeSearchHistory(entries);
  }
  const key = searchQueryKey(query);
  return normalizeSearchHistory([
    { query, searchedAt },
    ...normalizeSearchHistory(entries).filter((entry) => searchQueryKey(entry.query) !== key),
  ]);
}

export function removeSearchQuery(
  entries: SearchHistoryEntry[],
  rawQuery: string,
): SearchHistoryEntry[] {
  const key = searchQueryKey(rawQuery);
  return normalizeSearchHistory(entries).filter((entry) => searchQueryKey(entry.query) !== key);
}

export function getRecommendationSearchTerms(
  entries: SearchHistoryEntry[],
  limit = 3,
): string[] {
  return normalizeSearchHistory(entries)
    .map((entry) => entry.query)
    .filter((query) => query.length >= 3)
    .slice(0, Math.max(0, limit));
}

export async function loadSearchHistory(storage: SearchHistoryStorage): Promise<SearchHistoryEntry[]> {
  return parseSearchHistory(await storage.getItem(SEARCH_HISTORY_STORAGE_KEY));
}

export async function saveSearchHistory(
  storage: SearchHistoryStorage,
  entries: SearchHistoryEntry[],
): Promise<void> {
  await storage.setItem(
    SEARCH_HISTORY_STORAGE_KEY,
    JSON.stringify(normalizeSearchHistory(entries)),
  );
}
