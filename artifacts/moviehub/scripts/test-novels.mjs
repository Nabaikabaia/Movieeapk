import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createNovelOfflineRepository } from '../lib/novelsOfflineCore.ts';

const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (file) => readFileSync(path.join(appRoot, file), 'utf8');

const api = read('lib/novelsApi.ts');
const offlineStorage = read('lib/novelsOffline.ts');
const discovery = read('app/(tabs)/novels.tsx');
const detail = read('app/novel/[detailPath].tsx');
const reader = read('app/novel-reader/[chapterId].tsx');
const more = read('components/MoreQuickPanel.tsx');
const tabLayout = read('app/(tabs)/_layout.tsx');

for (const endpoint of ['/search?', '/novel/', '/chapters?', '/chapter/', '/recommend?', '/featured?', '/rankings?', '/genre/', '/operation/content?', '/health']) {
  assert.ok(api.includes(endpoint), `missing source API endpoint ${endpoint}`);
}
assert.match(api, /novel-api\.nabaikabaiaguo\.workers\.dev/);
assert.match(api, /SAFE_API_ERROR/);
assert.doesNotMatch(api, /console\.(log|error)\([^)]*url/i, 'API errors must not print service URLs');
assert.match(api, /genre\.title \|\| genre\.name \|\| genre\.genreId/,
  'genre labels should use the live response name when title is absent');
for (const method of ['health(', 'getFeatured(', 'getRankings(', 'getGenre(', 'getCurated(', 'search(']) {
  assert.ok(discovery.includes(`novelsApi.${method}`), `discovery should use ${method}`);
}
for (const method of ['getNovel(', 'getChapters(', 'getRecommendations(', 'getChapter(']) {
  assert.ok(detail.includes(`novelsApi.${method}`), `novel details should use ${method}`);
}
assert.match(more, /destination: 'novels', label: 'Novels'/);
assert.match(tabLayout, /Tabs\.Screen name="novels"/);
assert.match(offlineStorage, /AsyncStorage/);
assert.match(offlineStorage, /writeAsStringAsync/);
assert.match(detail, /Save full novel/);
assert.match(detail, /if \(!response\.pager\)/,
  'chapter responses without pagination metadata should be treated safely');
assert.match(detail, /expectedTotal > chapters\.length/,
  'full novel downloads should not silently accept an incomplete chapter list');
assert.match(detail, /Save \{selectedChapterIds\.size \|\| ''\} selected/);
assert.match(reader, /getOfflineChapter\(chapterId\)/);
assert.match(reader, /loadNovelReaderSettings/);
assert.match(reader, /saveNovelReaderSettings/);
assert.match(offlineStorage, /saveNovelReadingProgress/);
assert.match(offlineStorage, /getNovelReadingProgress/);
assert.match(reader, /persistReadingPosition/);
assert.match(reader, /savedProgress\.scrollY/);
assert.match(detail, /novel-continue-reading/);
assert.match(discovery, /continue-novel-/);
assert.match(reader, /Chapter unavailable/);
assert.doesNotMatch(discovery, /Damaged Like Us|chapter 1|sample novel/i, 'discovery must not ship sample story content');

const backing = { index: null, chapters: new Map() };
const storage = {
  readIndex: async () => backing.index,
  writeIndex: async (value) => { backing.index = value; },
  readChapter: async (id) => backing.chapters.get(id) || null,
  writeChapter: async (id, value) => { backing.chapters.set(id, value); },
  deleteChapters: async (ids) => ids.forEach((id) => backing.chapters.delete(id)),
};
const novel = { novelId: 'test-novel-id', detailPath: 'test-detail', title: 'Offline persistence test' };
const chapter = { novelId: novel.novelId, chapterId: 'test-chapter-id', chapterName: 'Persistence check', seq: 1, totalWords: 3, content: 'One two three.' };
const firstRepository = createNovelOfflineRepository(storage);
await firstRepository.saveChapter(novel, chapter);
assert.equal((await firstRepository.list())[0].chapters[0].chapterId, chapter.chapterId);
assert.equal((await firstRepository.getChapter(chapter.chapterId)).chapter.content, chapter.content);

const reopenedRepository = createNovelOfflineRepository(storage);
assert.equal((await reopenedRepository.getChapter(chapter.chapterId)).chapter.content, chapter.content,
  'chapter content should survive a repository restart');
await reopenedRepository.removeNovel(novel.novelId);
assert.equal((await reopenedRepository.list()).length, 0);
assert.equal(await reopenedRepository.getChapter(chapter.chapterId), undefined);

console.log('Novel checks passed: live API coverage, More navigation, offline chapter persistence, and reading settings.');
