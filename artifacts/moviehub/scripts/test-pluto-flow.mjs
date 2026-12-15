import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import ts from 'typescript';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'moviehub-pluto-tests-'));
const providerConfig = readFileSync(path.join(projectDir, 'lib', 'config.ts'), 'utf8');
const plutoScreen = readFileSync(path.join(projectDir, 'app', '(tabs)', 'pluto.tsx'), 'utf8');
const player = readFileSync(path.join(projectDir, 'app', 'player.tsx'), 'utf8');
const webPlayback = readFileSync(path.join(projectDir, 'lib', 'plutoWebPlayback.web.ts'), 'utf8');
assert.match(
  providerConfig,
  /PLUTO_API_BASES\s*=\s*\[\s*'https:\/\/movieapi1\.nabeestech\.com\/pluto',\s*'https:\/\/movieapi2\.nabeestech\.com\/pluto',\s*'https:\/\/movieapi\.freesrv\.com\/pluto',?\s*\]/,
  'Moviehub should prefer the requested Pluto servers before the reference resolver fallback',
);
assert.match(providerConfig, /PLUTO_WEB_STREAM_PROXY_URL/);
assert.match(player, /attachPlutoWebPlayback/);
assert.match(webPlayback, /manifestLoadingMaxRetry:\s*6/);
assert.match(webPlayback, /fragLoadingMaxRetry:\s*8/);
assert.match(webPlayback, /startLoad\(\)/);
assert.match(webPlayback, /recoverMediaError\(\)/);
assert.match(plutoScreen, /const CHANNELS_PER_BATCH\s*=\s*10/);
assert.match(plutoScreen, /data=\{visibleBatch\}/);
assert.match(plutoScreen, /onEndReached=\{\(\)\s*=>\s*\{\s*setVisibleCount/);
assert.match(plutoScreen, /visible\.length > current[\s\S]*Math\.min\(current \+ CHANNELS_PER_BATCH/);
assert.match(plutoScreen, /onEndReachedThreshold=\{0\.45\}/);
assert.match(plutoScreen, /visible\.slice\(0,\s*visibleCount\)/);
const require = createRequire(import.meta.url);
const Module = require('node:module');
const config = {
  MOVIEBOX_STREAM_SOURCE_ENDPOINTS: [],
  MOVIEBOX_SUBTITLES_API: '',
  PLUTO_API_BASES: [
    'https://pluto-primary.example.test',
    'https://pluto-fallback.example.test',
    'https://pluto-reference.example.test',
  ],
  SUPABASE_PUBLISHABLE_KEY: '',
  SUPABASE_URL: '',
};
const providersSource = readFileSync(path.join(projectDir, 'lib/providers.ts'), 'utf8');
const compiled = ts.transpileModule(providersSource, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const filename = path.join(tempDir, 'providers.cjs');
const loaded = new Module(filename);
loaded.filename = filename;
loaded.paths = Module._nodeModulePaths(projectDir);
const originalRequire = loaded.require.bind(loaded);
loaded.require = (request) => {
  if (request === './config') return config;
  if (request === './plutoChannelFavorites') {
    return {
      getPlutoPlaybackTarget: (channel) => channel?.id ? { channelId: String(channel.id) } : undefined,
      isTrustedPlutoMediaUrl: (value) => typeof value === 'string'
        && /^https:\/\/(?:[^/]+\.)?(?:pluto\.tv|plutotv\.net)\/.+\.m3u8(?:\?.*)?$/i.test(value),
    };
  }
  if (request === './userErrors') {
    return { userSafeErrorMessage: (error, fallback) => error?.message || fallback };
  }
  return originalRequire(request);
};
loaded._compile(compiled, filename);
const { getPluto, getPlutoCategories, getPlutoCategory, getPlutoGuide, verifyPluto } = loaded.exports;

const favoritesPath = path.join(projectDir, 'lib', 'plutoChannelFavorites.ts');
const favoritesCompiled = ts.transpileModule(readFileSync(favoritesPath, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const favoritesFilename = path.join(tempDir, 'plutoChannelFavorites.cjs');
const favoritesModule = new Module(favoritesFilename);
favoritesModule.filename = favoritesFilename;
favoritesModule.paths = Module._nodeModulePaths(projectDir);
favoritesModule._compile(favoritesCompiled, favoritesFilename);
const {
  getPlutoChannelKey,
  getPlutoPlaybackId,
  getPlutoPlaybackTarget,
  getPlutoPlaybackUrl,
  isTrustedPlutoMediaUrl,
  loadPlutoFavoriteIds,
  parsePlutoFavoriteIds,
  PLUTO_CHANNEL_FAVORITES_KEY,
  savePlutoFavoriteIds,
  togglePlutoFavoriteIds,
} = favoritesModule.exports;

const response = (payload, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => payload,
});
const mediaResponse = (text, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => text,
});

try {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => response({
      data: {
        channels: [
          { id: 'clean', name: 'News', category: 'World' },
          { id: 'closed', name: 'Closed', status: 'closed' },
          { id: 'nsfw-flag', name: 'Adult', is_nsfw: true },
          { id: 'adult-genre', name: 'Late Night', genres: ['Drama', 'Erotic'] },
          { id: 'adult-rating', name: 'After Dark (+18)', category: '18+' },
          { id: 'inactive', name: 'Inactive', disabled: 'true' },
        ],
      },
    });
    assert.deepEqual((await getPluto()).map(({ id }) => id), ['clean'],
      'nested channel results should omit closed, unavailable, and adult entries');

    const fallbackCalls = [];
    globalThis.fetch = async (url) => {
      fallbackCalls.push(String(url));
      return String(url).includes('pluto-primary.example.test')
        ? response({}, 502)
        : response({ channels: [{ id: 'fallback-live', name: 'Fallback channel', category: 'News' }] });
    };
    assert.deepEqual((await getPluto()).map(({ id }) => id), ['fallback-live'],
      'the second Pluto server should supply channels when the primary is unavailable');
    assert.match(fallbackCalls[0], /pluto-primary\.example\.test\/channels$/);
    assert.match(fallbackCalls[1], /pluto-fallback\.example\.test\/channels$/);

    const playableFallbackCalls = [];
    globalThis.fetch = async (url) => {
      const requestUrl = String(url);
      playableFallbackCalls.push(requestUrl);
      if (requestUrl.includes('/channels')) {
        return requestUrl.includes('pluto-reference.example.test')
          ? response({ channels: [{ id: 'reference-live', name: 'Verified channel', category: 'News' }] })
          : response({ channels: [{ name: 'Stale channel', slug: 'stale-channel', category: 'News' }] });
      }
      return response({}, 404);
    };
    assert.deepEqual((await getPluto()).map(({ id }) => id), ['reference-live'],
      'non-playable catalogs should be skipped in favor of the reference resolver');
    assert.deepEqual(playableFallbackCalls.map((url) => new URL(url).hostname), [
      'pluto-primary.example.test',
      'pluto-fallback.example.test',
      'pluto-reference.example.test',
    ]);

    const now = Date.now();
    globalThis.fetch = async (url) => {
      assert.match(String(url), /\/guide\?hours=6$/);
      return response({
        channels: [{
          name: 'World News',
          slug: 'world-news',
          timelines: [
            { title: 'Current Bulletin', start: new Date(now - 15 * 60_000).toISOString(), stop: new Date(now + 15 * 60_000).toISOString() },
            { title: 'Evening Report', start: new Date(now + 15 * 60_000).toISOString(), stop: new Date(now + 45 * 60_000).toISOString() },
          ],
        }],
      });
    };
    const guide = await getPlutoGuide();
    assert.equal(guide['world-news'].current.title, 'Current Bulletin',
      'the guide should identify the programme airing now');
    assert.equal(guide['world-news'].upcoming.title, 'Evening Report',
      'the guide should identify the next programme');
    assert.equal(guide['world news'].upcoming.title, 'Evening Report',
      'the guide should also support matching by channel name');

    const guideFallbackCalls = [];
    globalThis.fetch = async (url) => {
      guideFallbackCalls.push(String(url));
      return String(url).includes('pluto-primary.example.test')
        ? response({}, 502)
        : response({ channels: [{ slug: 'fallback-guide', timelines: [
          { title: 'Fallback Show', start: new Date(now - 60_000).toISOString(), stop: new Date(now + 60_000).toISOString() },
        ] }] });
    };
    assert.equal((await getPlutoGuide())['fallback-guide'].current.title, 'Fallback Show',
      'guide data should retry against the fallback server');
    assert.match(guideFallbackCalls[0], /pluto-primary\.example\.test\/guide\?hours=6$/);
    assert.match(guideFallbackCalls[1], /pluto-fallback\.example\.test\/guide\?hours=6$/);

    globalThis.fetch = async () => { throw new Error('guide unavailable'); };
    assert.deepEqual(await getPlutoGuide(), {},
      'an unavailable optional guide should return no guide entries rather than throw');

    globalThis.fetch = async (url) => {
      assert.match(String(url), /verify\?id=channel(?:%20|\+)one$/);
      return response({ ok: true, m3u8: 'https://cdn.pluto.tv/live/live.m3u8' });
    };
    assert.equal(await verifyPluto('channel one'), 'https://cdn.pluto.tv/live/live.m3u8');

    const verifyFallbackCalls = [];
    globalThis.fetch = async (url) => {
      verifyFallbackCalls.push(String(url));
      const requestUrl = String(url);
      if (requestUrl.includes('pluto-primary.example.test')) return response({}, 502);
      if (requestUrl.includes('/verify?')) return response({ ok: true, m3u8: 'https://cdn.pluto.tv/live/fallback.m3u8' });
      return response({}, 404);
    };
    assert.equal(await verifyPluto('provider-id'), 'https://cdn.pluto.tv/live/fallback.m3u8',
      'a live channel should retry verification against the fallback server');
    assert.match(verifyFallbackCalls[0], /pluto-primary\.example\.test\/verify\?id=provider-id$/);
    assert.match(verifyFallbackCalls[1], /pluto-fallback\.example\.test\/verify\?id=provider-id$/);
    assert.match(verifyFallbackCalls[2], /pluto-reference\.example\.test\/verify\?id=provider-id$/);

    const directStreamCalls = [];
    globalThis.fetch = async (url) => {
      const requestUrl = String(url);
      directStreamCalls.push(requestUrl);
      if (requestUrl.endsWith('/direct.m3u8')) return mediaResponse('#EXTM3U\n#EXT-X-VERSION:3\n');
      return requestUrl.includes('/verify?')
        ? response({ ok: false, m3u8: '' })
        : response({ m3u8: 'https://cdn.pluto.tv/live/direct.m3u8' });
    };
    assert.equal(await verifyPluto('direct-id'), 'https://cdn.pluto.tv/live/direct.m3u8',
      'a channel with a direct HLS source should play when the verifier has no stream');
    assert.match(directStreamCalls[0], /\/verify\?id=direct-id$/);
    assert.match(directStreamCalls[3], /\/stream\?id=direct-id$/);
    assert.ok(directStreamCalls.includes('https://cdn.pluto.tv/live/direct.m3u8'),
      'direct sources should be probed before playback');

    globalThis.fetch = async (url) => String(url).includes('/verify?')
      ? response({ ok: false, m3u8: '' })
      : response({ m3u8: 'https://untrusted.example.test/live.m3u8' });
    await assert.rejects(verifyPluto('untrusted'), /temporarily offline/i,
      'streams outside trusted Pluto CDN hosts should be rejected');

    globalThis.fetch = async () => response({ ok: false, m3u8: '' });
    await assert.rejects(verifyPluto('offline'), /temporarily offline/i);

    const categoryCalls = [];
    globalThis.fetch = async (url) => {
      categoryCalls.push(String(url));
      if (String(url).endsWith('/categories')) {
        return response({ categories: [
          { id: 'sports', name: 'Sports', channelCount: 2 },
          { id: 'movies', name: 'Movies', channelCount: 4 },
        ] });
      }
      return String(url).includes('pluto-primary.example.test')
        ? response({}, 502)
        : response({ category: 'Sports', total: 1, channels: [{ id: 'sports-1', name: 'Live Game', category: 'Sports' }] });
    };
    assert.deepEqual((await getPlutoCategories()).map(({ name }) => name), ['Movies', 'Sports'],
      'category labels should come from the live Pluto categories endpoint');
    assert.deepEqual((await getPlutoCategory('Sports')).map(({ id }) => id), ['sports-1'],
      'category channels should retry against the fallback server');
    assert.match(categoryCalls[0], /pluto-primary\.example\.test\/categories$/);
    assert.match(categoryCalls[1], /pluto-primary\.example\.test\/category\?name=Sports$/);
    assert.match(categoryCalls[2], /pluto-fallback\.example\.test\/category\?name=Sports$/);

    globalThis.fetch = async () => response({ category: 'Movies', total: 0, channels: [] });
    assert.deepEqual(await getPlutoCategory('Movies'), [],
      'an empty category response should remain empty rather than inventing channels');

    globalThis.fetch = async () => response({}, 502);
    await assert.rejects(getPluto(), /channels could not be loaded/i);
    await assert.rejects(verifyPluto('unreachable'), /temporarily offline/i);
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(getPlutoChannelKey({ id: 42, slug: 'news' }), '42', 'channel ids should remain stable when the API uses numeric ids');
  assert.equal(getPlutoChannelKey({ name: 'World News' }), 'World News', 'channel names should be the last stable-key fallback');
  assert.equal(getPlutoPlaybackId({ id: 'provider-id', slug: 'news' }), 'provider-id',
    'playback must use the stream API id');
  assert.equal(getPlutoPlaybackId({ slug: 'news', name: 'World News' }), '',
    'a channel without a stream API id should not be routed using its display slug');
  assert.equal(getPlutoPlaybackId({ id: 'undefined', slug: 'news' }), '',
    'placeholder ids should never be sent to the stream API');
  assert.equal(getPlutoPlaybackId({ streamUrl: 'https://provider.example.test/play?id=valid-id' }), 'valid-id',
    'a real id in the live feed playback URL should be accepted');
  assert.equal(getPlutoPlaybackId({ streamUrl: 'https://provider.example.test/play?id=undefined', slug: 'news' }), '',
    'placeholder ids in generated stream URLs should still be rejected');
  assert.deepEqual(getPlutoPlaybackTarget({ streamUrl: 'https://provider.example.test/play?id=valid-id' }), { channelId: 'valid-id' },
    'provider playback URLs with real ids should route through verification');
  assert.equal(getPlutoPlaybackUrl({ playUrl: 'https://cdn.pluto.tv/live/master.m3u8' }), 'https://cdn.pluto.tv/live/master.m3u8',
    'a direct provider media URL should be accepted without inventing an id');
  assert.deepEqual(getPlutoPlaybackTarget({ playUrl: 'https://cdn.pluto.tv/live/master.m3u8' }), { url: 'https://cdn.pluto.tv/live/master.m3u8' },
    'direct media URLs should open in the player');
  assert.equal(isTrustedPlutoMediaUrl('https://cdn.plutotv.net/live/master.m3u8'), true,
    'the trusted Pluto TV media host family should be accepted');
  assert.equal(isTrustedPlutoMediaUrl('http://cdn.pluto.tv/live/master.m3u8'), false,
    'unencrypted media should not be played');
  assert.equal(isTrustedPlutoMediaUrl('https://cdn.example.test/live/master.m3u8'), false,
    'untrusted stream hosts should not be played');
  assert.equal(getPlutoPlaybackUrl({ streamUrl: 'https://provider.example.test/play?id=undefined' }), '',
    'a provider URL with a placeholder id must not be treated as a direct stream');
  assert.equal(getPlutoPlaybackTarget({ streamUrl: 'https://provider.example.test/play?id=undefined', slug: 'news' }), undefined,
    'a placeholder provider URL and a display slug must not create a playable target');
  assert.equal(PLUTO_CHANNEL_FAVORITES_KEY, 'moviehub-pluto-channel-favorites-v1');
  assert.deepEqual(parsePlutoFavoriteIds(JSON.stringify(['news', 'sports', 'news', 7])), ['news', 'sports'],
    'saved ids should reload as unique string keys');
  assert.deepEqual(togglePlutoFavoriteIds(['news'], 'sports'), ['sports', 'news'],
    'saving a channel should place it first');
  assert.deepEqual(togglePlutoFavoriteIds(['news', 'sports'], 'news'), ['sports'],
    'unsaving a channel should remove only that id');
  assert.deepEqual(parsePlutoFavoriteIds('invalid storage'), [], 'corrupt favorite storage should not crash Pluto browsing');
  const persistedValues = new Map();
  const favoriteStorage = {
    getItem: async (key) => persistedValues.get(key) ?? null,
    setItem: async (key, value) => { persistedValues.set(key, value); },
  };
  const firstLoad = await loadPlutoFavoriteIds(favoriteStorage);
  await savePlutoFavoriteIds(favoriteStorage, togglePlutoFavoriteIds(firstLoad, 'news'));
  await savePlutoFavoriteIds(favoriteStorage, togglePlutoFavoriteIds(
    await loadPlutoFavoriteIds(favoriteStorage),
    'sports',
  ));
  assert.deepEqual(await loadPlutoFavoriteIds(favoriteStorage), ['sports', 'news'],
    'saved channel ids should survive a simulated app restart');
  await savePlutoFavoriteIds(favoriteStorage, togglePlutoFavoriteIds(
    await loadPlutoFavoriteIds(favoriteStorage),
    'news',
  ));
  assert.deepEqual(await loadPlutoFavoriteIds(favoriteStorage), ['sports'],
    'removing a channel should persist across a simulated restart');

  const plutoScreen = readFileSync(path.join(projectDir, 'app/(tabs)/pluto.tsx'), 'utf8');
  const player = readFileSync(path.join(projectDir, 'app/player.tsx'), 'utf8');
  const tabsLayout = readFileSync(path.join(projectDir, 'app/(tabs)/_layout.tsx'), 'utf8');
  assert.match(plutoScreen, /getPlutoCategories/);
  assert.match(plutoScreen, /getPlutoCategory/);
  assert.match(plutoScreen, /pluto-category-/);
  assert.match(plutoScreen, /params: \{[\s\S]*?title: channel\.name \|\| channel\.title \|\| 'Pluto TV',[\s\S]*?\.\.\.playback,[\s\S]*?channelKey: getPlutoChannelKey\(channel\),[\s\S]*?kind: 'pluto',[\s\S]*?live: '1'/,
    'selecting a channel should route its provider ID or direct URL to the live player');
  assert.match(plutoScreen, /channelKey: getPlutoChannelKey\(channel\)/,
    'the player should keep a stable channel key so it can refresh direct URLs');
  assert.match(player, /if \(channelId\) return verifyPluto\(channelId\)/,
    'the live player should verify the channel before playback');
  assert.match(player, /setPlutoRetry\(\(attempt\) => attempt \+ 1\)/,
    'retrying a failed live stream should request a fresh feed');
  assert.match(player, /refreshPlaybackLink[\s\S]*?PLUTO_LINK_REFRESH_INTERVAL_MS/,
    'the player should refresh stream links in the background while playing');
  const refreshEffect = player.match(/const refreshPlaybackLink = async \(\) => \{([\s\S]*?)const timer = setInterval/);
  assert.ok(refreshEffect, 'the player should have a dedicated background refresh callback');
  assert.doesNotMatch(refreshEffect[1], /setUrl\(/,
    'background URL refreshes must not replace or restart a healthy stream');
  assert.match(player, /getFreshPlutoPlaybackUrl\(plutoLatestPlaybackRef\.current\)/,
    'real recovery should use a recently refreshed URL before requesting another one');
  assert.match(player, /PLUTO_MAX_RECOVERY_ATTEMPTS/,
    'failed stream recovery should stop after a bounded number of attempts');
  assert.match(player, /plutoRetryAttemptsRef\.current >= PLUTO_MAX_RECOVERY_ATTEMPTS/,
    'recovery should stop retrying when the configured attempt limit is reached');
  assert.match(player, /This live channel stopped responding\. Try again or choose another channel\./,
    'exhausted recovery should show clear guidance without exposing provider details');
  assert.match(player, /queuePlutoReconnectRef\.current\(\)/,
    'Pluto player errors and stalls should start a silent reconnect');
  assert.match(player, /getPluto\(\)/,
    'direct Pluto streams should refresh their channel URL from the live feed');
  assert.match(player, /\{!!url && !isSportsEmbed && controlsVisible/,
    'player controls should not emit empty text nodes while the stream is reconnecting');
  assert.match(player, /!isSportsContent && !isLive/,
    'live channels should not show movie download actions');
  assert.match(player, /Reconnecting to Pluto TV/,
    'the player should show a quiet reconnect state instead of an error during retries');
  assert.match(player, /This live channel could not be played/,
    'failed playback should show a readable message instead of stream details');
  assert.doesNotMatch(player, /\{streamHost\}/,
    'the player UI should not reveal a provider hostname');
  assert.match(plutoScreen, /loadPlutoFavoriteIds\(AsyncStorage\)/,
    'saved channels should load from persistent local storage');
  assert.match(plutoScreen, /savePlutoFavoriteIds\(AsyncStorage, next\)/,
    'saving and removing channels should persist locally');
  assert.match(plutoScreen, /favoriteIds\.includes\(getPlutoChannelKey\(channel\)\)/,
    'the saved-only filter should use stable API channel ids');
  assert.match(plutoScreen, /getPlutoPlaybackTarget\(channel\)/,
    'playback should require a target supplied by the channel service');
  assert.doesNotMatch(plutoScreen, /categoriesQuery\.data \|\| \[\]\)\.filter\(\(category\) => category\.channelCount > 0\)/,
    'API-provided categories should remain visible when the provider reports zero counts');
  assert.match(plutoScreen, /queryKey: \['pluto', 'guide'\],[\s\S]*?queryFn: getPlutoGuide/,
    'guide loading should be independent from channel loading');
  assert.match(plutoScreen, /<FlatList/,
    'large Pluto feeds should use a virtualized channel list');
  assert.match(plutoScreen, /initialNumToRender=\{8\}[\s\S]*maxToRenderPerBatch=\{CHANNELS_PER_BATCH\}/,
    'channel rendering should stay bounded while scrolling');
  assert.match(plutoScreen, /queryFn: getPluto,[\s\S]*retry: false/,
    'a slow Pluto request should not trigger multiple full fallback cycles');
  assert.match(plutoScreen, /refetchOnMount: 'always'/,
    'reopening Pluto should refresh the live channel list');
  const floatingTabItems = tabsLayout.match(/const tabItems = \[([\s\S]*?)\] as const;/)?.[1] || '';
  assert.doesNotMatch(floatingTabItems, /route:\s*'search'/,
    'Search should not appear as a button in the floating bottom bar');
  assert.match(plutoScreen, /Now · /,
    'channel cards should display the currently airing programme when available');
  assert.match(plutoScreen, /Up next · /,
    'channel cards should display the upcoming programme when available');
  assert.match(plutoScreen, /Stream unavailable/,
    'channels without a valid stream id should not look playable');
  assert.match(plutoScreen, /no valid playback IDs or direct media URLs/,
    'the channel list should explain when the provider omits all usable playback targets');
  assert.match(plutoScreen, /accessibilityLabel=\{`\$\{isFavorite \? 'Remove' : 'Save'\}/,
    'favorite controls should explain their current action to assistive technology');

  console.log('Pluto checks passed: live channel filtering, dynamic categories, player routing and retry, and saved-channel persistence.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
