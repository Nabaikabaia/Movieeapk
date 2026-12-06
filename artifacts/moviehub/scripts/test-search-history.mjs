import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  getRecommendationSearchTerms,
  loadSearchHistory,
  parseSearchHistory,
  recordSearchQuery,
  removeSearchQuery,
  saveSearchHistory,
  SEARCH_HISTORY_STORAGE_KEY,
} from '../lib/searchHistoryCore.ts';
import {
  filterPersonalizedMovies,
  rankRecentSearchMovies,
} from '../lib/searchRecommendationCore.ts';

const store = new Map();
const storage = {
  async getItem(key) {
    return store.get(key) ?? null;
  },
  async setItem(key, value) {
    store.set(key, value);
  },
};

const first = recordSearchQuery([], '  Dune   Part   Two ', 100);
assert.deepEqual(first, [{ query: 'Dune Part Two', searchedAt: 100 }]);
const updated = recordSearchQuery(first, 'dune part two', 250);
assert.deepEqual(updated, [{ query: 'dune part two', searchedAt: 250 }], 'repeat searches should update recency and deduplicate case-insensitively');
const withSecond = recordSearchQuery(updated, 'Arrival', 300);
assert.deepEqual(withSecond.map((entry) => entry.query), ['Arrival', 'dune part two'], 'most recent queries should appear first');
assert.equal(recordSearchQuery(withSecond, 'x', 400).length, 2, 'one-character input should not enter history');

await saveSearchHistory(storage, withSecond);
const reloaded = await loadSearchHistory(storage);
assert.deepEqual(reloaded, withSecond, 'search history should survive storage reload');
assert.equal(store.has(SEARCH_HISTORY_STORAGE_KEY), true, 'history should use its own local-storage key');

const malformed = parseSearchHistory(JSON.stringify([
  { query: 'A title', searchedAt: 10 },
  { query: '  a   TITLE ', searchedAt: 30 },
  { query: 'Bad timestamp', searchedAt: 'not-a-date' },
  { query: '  ', searchedAt: 40 },
  null,
]));
assert.deepEqual(malformed, [{ query: 'a TITLE', searchedAt: 30 }], 'stored history should validate and keep the newest duplicate');
assert.equal(parseSearchHistory('{broken json').length, 0, 'invalid stored JSON should recover as an empty history');
assert.deepEqual(removeSearchQuery(withSecond, 'ARRIVAL'), [withSecond[1]], 'removing one item should be case-insensitive');

const recommendationsTerms = getRecommendationSearchTerms([
  { query: 'TV', searchedAt: 500 },
  { query: 'Arrival', searchedAt: 400 },
  { query: 'Dune Part Two', searchedAt: 300 },
  { query: 'Comedy', searchedAt: 200 },
], 3);
assert.deepEqual(recommendationsTerms, ['Arrival', 'Dune Part Two', 'Comedy'], 'only recent meaningful queries should become recommendation signals');

const movie = (subjectId, title, extra = {}) => ({ subjectId, title, subjectType: 1, ...extra });
const arrival = movie('1', 'Arrival');
const dune = movie('2', 'Dune Part Two');
const comedy = movie('3', 'Comedy title');
const ranked = rankRecentSearchMovies([
  [arrival, dune],
  [dune, comedy],
]);
assert.deepEqual(ranked.map((item) => item.subjectId), ['2', '1', '3'], 'recent and repeated search matches should rank first');
assert.deepEqual(rankRecentSearchMovies([[movie('', 'No ID'), movie('4', '')]]), [], 'invalid catalog rows should not become recommendations');

const safe = movie('safe', 'Safe title');
const watched = movie('watched', 'Already watched');
const hidden = movie('hidden', 'Hidden title');
const adult = movie('adult', 'Restricted title', { isAdult: true });
const filtered = filterPersonalizedMovies(
  [safe, watched, hidden, adult, safe],
  {
    watchedIds: new Set(['watched']),
    hiddenIds: new Set(['hidden']),
    parentalControlsEnabled: true,
    isAdultContent: (item) => item.isAdult === true,
  },
);
assert.deepEqual(filtered.map((item) => item.subjectId), ['safe'], 'watched, hidden, adult, and duplicate titles must remain filtered');
assert.deepEqual(
  filterPersonalizedMovies([adult], {
    watchedIds: new Set(),
    hiddenIds: new Set(),
    parentalControlsEnabled: false,
    isAdultContent: (item) => item.isAdult === true,
  }).map((item) => item.subjectId),
  ['adult'],
  'parental filtering should remain controlled by the existing preference',
);

await saveSearchHistory(storage, []);
assert.deepEqual(await loadSearchHistory(storage), [], 'clearing history should persist across reload');

const searchProvider = await readFile(new URL('../lib/SearchHistory.tsx', import.meta.url), 'utf8');
assert.match(searchProvider, /AsyncStorage/);
assert.doesNotMatch(searchProvider, /supabase|AuthContext|syncUserPreferences/i, 'search history must stay device-local');
const searchScreen = await readFile(new URL('../app/(tabs)/search.tsx', import.meta.url), 'utf8');
assert.match(searchScreen, /search-history-entry-/);
assert.match(searchScreen, /remove-search-history-/);
assert.match(searchScreen, /clear-search-history/);
assert.match(searchScreen, /onPress=\{\(\) => searchFor\(entry\.query\)\}/, 'tapping a saved query should rerun it');
assert.match(searchScreen, /onPress=\{clear\}/, 'clear all should call the local history clear action');
assert.match(searchScreen, /record\(query\)/, 'submitting a query should update local history');
assert.match(searchScreen, /refetchOnReconnect:\s*true/, 'live search should refresh when connectivity returns');
assert.match(searchScreen, /refetchOnMount:\s*'always'/, 'cached live results should refresh when the search screen opens');
assert.doesNotMatch(searchScreen, /TRENDING_SEARCHES|results\.error\.message/, 'do not show invented trend data or raw provider errors');
assert.match(searchScreen, /useInfiniteQuery/, 'search should request provider results page by page');
assert.match(searchScreen, /findMoviesPage\(\s*term,\s*pageParam/, 'each live search page should use the active query');
assert.match(searchScreen, /getNextPageParam:\s*\(lastPage\)\s*=>\s*lastPage\.hasMore/, 'pagination should stop when the provider reports no more results');
assert.match(searchScreen, /search-load-more/, 'viewers should have an explicit load-more action');
assert.match(searchScreen, /isFetchNextPageError/, 'failed later pages should offer a retry state');
assert.match(searchScreen, /search-end-of-results/, 'viewers should be told when results end');
assert.match(searchScreen, /removeQueries\(\{[\s\S]*searchQueryKey\(query\)/, 'rerunning a recent search should discard cached pages before fetching fresh results');
assert.match(searchScreen, /seenResultIds\.has\(id\)/, 'titles repeated across pages should only appear once');
const homeScreen = await readFile(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');
assert.match(homeScreen, /personalized-search/);
assert.match(homeScreen, /rankRecentSearchMovies/);
assert.match(homeScreen, /filterPersonalizedMovies/);

console.log('Search checks passed: local history, query reruns, pagination, deduplication, retry/end states, recommendation ranking, safety filters, and reconnect refresh.');
