import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import ts from 'typescript';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'moviehub-moviebox-tests-'));
const config = {
  MOVIEBOX_BFF_BASE_URL: 'https://moviebox-bff.example.test/api',
  MOVIEBOX_BFF_HOST: 'moviebox.ph',
  MOVIEBOX_STREAM_HEADERS: { 'User-Agent': 'Moviehub Android test UA' },
  MOVIEBOX_STREAM_SOURCE_ENDPOINTS: [
    'https://api2.example.test/moviebox/sources',
    'https://api1.example.test/moviebox/sources',
  ],
  MOVIEBOX_SUBTITLES_ENDPOINTS: [
    'https://api2.example.test/moviebox/subtitles',
    'https://api1.example.test/moviebox/subtitles',
  ],
  MOVIEBOX_WEB_ORIGIN: 'https://moviebox.ph',
  PLUTO_API_BASES: [],
  SUPABASE_PUBLISHABLE_KEY: '',
  SUPABASE_URL: '',
};

try {
  const source = readFileSync(path.join(projectDir, 'lib', 'providers.ts'), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const filename = path.join(tempDir, 'providers.cjs');
  const require = createRequire(import.meta.url);
  const Module = require('node:module');
  const loaded = new Module(filename);
  loaded.filename = filename;
  loaded.paths = Module._nodeModulePaths(projectDir);
  const originalRequire = loaded.require.bind(loaded);
  loaded.require = (request) => {
    if (request === './config') return config;
    if (request === './plutoChannelFavorites') {
      return { getPlutoPlaybackTarget: () => undefined, isTrustedPlutoMediaUrl: () => false };
    }
    if (request === './userErrors') {
      return { userSafeErrorMessage: (_error, fallback) => fallback };
    }
    return originalRequire(request);
  };
  loaded._compile(compiled, filename);
  const { getStreams, getSubtitles } = loaded.exports;

  const movie = { subjectId: 'movie-42', subjectType: 1, title: 'Test Movie', detailPath: '/test-movie' };
  const makeResponse = (payload, status = 200, headers = {}) => ({
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(headers),
    json: async () => payload,
  });
  const directStream = {
    id: 'direct-stream',
    url: 'https://cdn.example.test/direct.mp4',
    quality: '720p',
    format: 'MP4',
  };
  const fallbackStream = {
    id: 'fallback-stream',
    url: 'https://cdn.example.test/fallback.mp4',
    quality: '480p',
    format: 'MP4',
  };

  const requests = [];
  let homeRequests = 0;
  let playRequests = 0;
  globalThis.fetch = async (url, init = {}) => {
    const parsed = new URL(String(url));
    requests.push({ url: parsed, init });
    if (parsed.pathname.endsWith('/home')) {
      homeRequests += 1;
      const token = homeRequests === 1 ? 'expired-guest-token' : 'fresh-guest-token';
      return makeResponse({}, 200, { 'x-user': JSON.stringify({ token }) });
    }
    if (parsed.pathname.endsWith('/subject/play')) {
      playRequests += 1;
      assert.equal(parsed.searchParams.get('host'), 'moviebox.ph');
      assert.equal(parsed.searchParams.get('subjectId'), movie.subjectId);
      assert.equal(parsed.searchParams.get('se'), '0');
      assert.equal(parsed.searchParams.get('ep'), '0');
      assert.equal(init.headers.Accept, 'application/json');
      if (playRequests === 1) {
        assert.equal(init.headers.Authorization, 'Bearer expired-guest-token');
        return makeResponse({ message: 'Token expired' }, 401);
      }
      assert.equal(init.headers.Authorization, 'Bearer fresh-guest-token');
      assert.equal(init.headers.Cookie, 'token=fresh-guest-token');
      return makeResponse({ data: { streams: [directStream], hls: [], dash: [], hasResource: true } });
    }
    throw new Error(`Unexpected request ${parsed.pathname}`);
  };

  const direct = await getStreams(movie);
  assert.equal(direct.length, 1, 'MovieBox streams should be preferred when present');
  assert.equal(direct[0].sourceKind, 'moviebox');
  assert.equal(homeRequests, 2, 'an expired guest token should be refreshed once');
  assert.equal(playRequests, 2, 'play should retry once after an authentication failure');
  assert.equal(requests.filter((request) => request.url.hostname.endsWith('example.test') && request.url.pathname.endsWith('/sources')).length, 0,
    'fallback stream APIs must not run when MovieBox has sources');

  globalThis.fetch = async (url) => {
    const parsed = new URL(String(url));
    requests.push({ url: parsed, init: {} });
    if (parsed.pathname.endsWith('/subject/caption')) {
      assert.equal(parsed.searchParams.get('streamId'), directStream.id);
      return makeResponse({ data: { subtitles: [{ language_name: 'English', url: 'https://cdn.example.test/direct.vtt' }] } });
    }
    throw new Error(`Unexpected direct-caption request ${parsed.pathname}`);
  };
  const directCaptions = await getSubtitles(movie, direct[0]);
  assert.equal(directCaptions.length, 1, 'direct MovieBox captions should load');
  assert.equal(directCaptions[0].language, 'English');

  let emptyCaptionFallbackCalled = false;
  globalThis.fetch = async (url) => {
    const parsed = new URL(String(url));
    if (parsed.pathname.endsWith('/subject/caption')) return makeResponse({ data: { subtitles: [] } });
    if (parsed.pathname.endsWith('/subtitles')) emptyCaptionFallbackCalled = true;
    throw new Error(`Unexpected request ${parsed.pathname}`);
  };
  assert.deepEqual(await getSubtitles(movie, direct[0]), [],
    'an empty caption list should not activate service fallbacks when MovieBox has a playable stream');
  assert.equal(emptyCaptionFallbackCalled, false);

  const fallbackCalls = [];
  globalThis.fetch = async (url) => {
    const parsed = new URL(String(url));
    fallbackCalls.push(parsed);
    if (parsed.pathname.endsWith('/subject/play')) {
      return makeResponse({ data: { streams: [], hls: [], dash: [], hasResource: false } });
    }
    if (parsed.hostname === 'api2.example.test' && parsed.pathname.endsWith('/sources')) {
      return makeResponse({ streams: [fallbackStream] });
    }
    throw new Error(`Unexpected fallback source request ${parsed.hostname}${parsed.pathname}`);
  };
  const fallback = await getStreams(movie);
  assert.equal(fallback.length, 1, 'an empty or unavailable region response should use the fallback');
  assert.equal(fallback[0].sourceKind, 'fallback');
  assert.deepEqual(
    fallbackCalls.filter((url) => url.pathname.endsWith('/sources')).map((url) => url.hostname),
    ['api2.example.test'],
    'API2 should be tried first and stop after returning a stream',
  );

  const sourceOrderCalls = [];
  globalThis.fetch = async (url) => {
    const parsed = new URL(String(url));
    sourceOrderCalls.push(parsed);
    if (parsed.pathname.endsWith('/subject/play')) {
      return makeResponse({ data: { streams: [], hls: [], dash: [], hasResource: true } });
    }
    if (parsed.hostname === 'api2.example.test' && parsed.pathname.endsWith('/sources')) {
      return makeResponse({ streams: [] });
    }
    if (parsed.hostname === 'api1.example.test' && parsed.pathname.endsWith('/sources')) {
      return makeResponse({ streams: [fallbackStream] });
    }
    throw new Error(`Unexpected source order request ${parsed.pathname}`);
  };
  assert.equal((await getStreams(movie))[0].sourceKind, 'fallback');
  assert.deepEqual(sourceOrderCalls.filter((url) => url.pathname.endsWith('/sources')).map((url) => url.hostname),
    ['api2.example.test', 'api1.example.test'],
    'API1 should be tried only when API2 returns no streams');

  const subtitleCalls = [];
  globalThis.fetch = async (url) => {
    const parsed = new URL(String(url));
    subtitleCalls.push(parsed);
    if (parsed.pathname.endsWith('/subtitles') && parsed.hostname === 'api2.example.test') {
      return makeResponse({ subtitles: [] });
    }
    if (parsed.pathname.endsWith('/subtitles') && parsed.hostname === 'api1.example.test') {
      assert.equal(parsed.searchParams.get('streamId'), fallbackStream.id);
      return makeResponse({ subtitles: [{ language_name: 'French', url: 'https://cdn.example.test/french.srt' }] });
    }
    throw new Error(`Unexpected fallback caption request ${parsed.pathname}`);
  };
  const fallbackCaptions = await getSubtitles(movie, fallback[0]);
  assert.equal(fallbackCaptions[0].language, 'French');
  assert.deepEqual(subtitleCalls.map((url) => url.hostname), ['api2.example.test', 'api1.example.test'],
    'caption fallback should use API2, then API1');

  const regionalCaptionCalls = [];
  globalThis.fetch = async (url) => {
    const parsed = new URL(String(url));
    regionalCaptionCalls.push(parsed);
    if (parsed.pathname.endsWith('/subject/caption')) return makeResponse({ message: 'Captions not available in this region' }, 451);
    if (parsed.hostname === 'api2.example.test' && parsed.pathname.endsWith('/subtitles')) {
      return makeResponse({ subtitles: [{ language_name: 'English', url: 'https://cdn.example.test/region-fallback.vtt' }] });
    }
    throw new Error(`Unexpected regional caption request ${parsed.pathname}`);
  };
  const regionalCaptions = await getSubtitles(movie, direct[0]);
  assert.equal(regionalCaptions[0].language, 'English',
    'regional caption restrictions should use the fallback service');
  assert.deepEqual(regionalCaptionCalls.filter((url) => url.pathname.endsWith('/subtitles')).map((url) => url.hostname),
    ['api2.example.test']);

  const regionalCalls = [];
  globalThis.fetch = async (url) => {
    const parsed = new URL(String(url));
    regionalCalls.push(parsed);
    if (parsed.pathname.endsWith('/subject/play')) return makeResponse({ message: 'Not available in this region' }, 403);
    if (parsed.hostname === 'api2.example.test' && parsed.pathname.endsWith('/sources')) {
      return makeResponse({ streams: [fallbackStream] });
    }
    throw new Error(`Unexpected regional fallback ${parsed.pathname}`);
  };
  assert.equal((await getStreams(movie))[0].sourceKind, 'fallback',
    'a regional restriction should activate the fallback');

  const failedCalls = [];
  globalThis.fetch = async (url) => {
    const parsed = new URL(String(url));
    failedCalls.push(parsed);
    if (parsed.pathname.endsWith('/subject/play')) return makeResponse({ message: 'Temporary upstream failure' }, 500);
    throw new Error(`Fallback must not run for a generic upstream failure: ${parsed.pathname}`);
  };
  await assert.rejects(getStreams(movie), /Could not load playback sources/,
    'generic failures should surface safely instead of activating regional fallbacks');
  assert.equal(failedCalls.some((url) => url.pathname.endsWith('/sources')), false);

  const forbiddenCalls = [];
  globalThis.fetch = async (url) => {
    const parsed = new URL(String(url));
    forbiddenCalls.push(parsed);
    if (parsed.pathname.endsWith('/subject/play')) return makeResponse({ message: 'Forbidden' }, 403);
    throw new Error(`Generic 403 must not activate fallback: ${parsed.pathname}`);
  };
  await assert.rejects(getStreams(movie), /Could not load playback sources/,
    'a generic permission error should not be treated as a regional restriction');
  assert.equal(forbiddenCalls.some((url) => url.pathname.endsWith('/sources')), false);

  console.log('MovieBox checks passed: direct-first playback, regional/empty-only fallback, API2→API1 order, and caption routing.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
