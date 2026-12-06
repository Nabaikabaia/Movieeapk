import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'moviehub-local-preview-'));

function loadTypeScriptModule(filename) {
  const source = readFileSync(path.join(projectDir, 'lib', filename), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const outputPath = path.join(tempDir, filename.replace(/\.ts$/, '.cjs'));
  writeFileSync(outputPath, compiled);
  return createRequire(outputPath)(outputPath);
}

function mockPlayer({
  status = 'readyToPlay',
  thumbnails = [{ uri: 'file:///thumbnail.jpg' }],
  extractionError,
  initialStatus = status,
} = {}) {
  let listener;
  const calls = [];
  const player = {
    status: initialStatus,
    addListener(event, callback) {
      calls.push(['listen', event]);
      listener = callback;
      return { remove() { calls.push(['remove-listener']); } };
    },
    async generateThumbnailsAsync(times, options) {
      calls.push(['generate', times, options]);
      if (extractionError) throw extractionError;
      return thumbnails;
    },
    release() { calls.push(['release']); },
    emit(nextStatus) {
      player.status = nextStatus;
      listener?.({ status: nextStatus });
    },
    calls,
  };
  return player;
}

try {
  const { createThumbnailExtractor } = loadTypeScriptModule('localVideoPreview.ts');
  const { getEpisodeIdentity, groupLocalVideos } = loadTypeScriptModule('localVideoLibrary.ts');

  const groupedVideos = groupLocalVideos([
    { id: 'e2', name: 'North.Shore.S01E02.mkv', uri: 'content://video/2', modifiedAt: 20, source: 'device', folder: 'Downloads' },
    { id: 'movie', name: 'The Movie.mp4', uri: 'content://video/3', modifiedAt: 30, source: 'device', folder: 'Movies' },
    { id: 'e1', name: 'North.Shore.S01E01.mkv', uri: 'content://video/1', modifiedAt: 10, source: 'device', folder: 'Downloads' },
    { id: 'clip', name: 'Family clip.mp4', uri: 'content://video/4', modifiedAt: 40, source: 'device', folder: 'Downloads' },
  ], { sort: 'name' });
  assert.deepEqual(groupedVideos.map((group) => group.folder), ['Downloads', 'Movies'], 'device media should be grouped into their actual folders');
  assert.equal(groupedVideos[0].other[0].id, 'clip', 'non-series videos should stay within their folder group');
  assert.deepEqual(groupedVideos[0].series[0].videos.map((video) => video.id), ['e1', 'e2'], 'episodes should be sorted by season and episode inside each folder');
  assert.deepEqual(groupLocalVideos([
    { id: 'new', name: 'New.mp4', uri: 'file://new', modifiedAt: 40, source: 'device', folder: 'Downloads' },
    { id: 'old', name: 'Old.mp4', uri: 'file://old', modifiedAt: 10, source: 'device', folder: 'Movies' },
  ], { sort: 'oldest' }).map((group) => group.folder), ['Movies', 'Downloads'], 'folder sections should follow the selected date sort');
  assert.equal(groupLocalVideos([
    { id: 'e1', name: 'North Shore S01E01.mkv', uri: 'file://e1', modifiedAt: 0, source: 'device', folder: 'Downloads' },
    { id: 'movie', name: 'North Shore feature.mp4', uri: 'file://movie', modifiedAt: 0, source: 'device', folder: 'Movies' },
  ], { category: 'series' }).reduce((sum, group) => sum + group.count, 0), 1, 'series filtering should preserve only parsed episodes');
  assert.equal(groupLocalVideos([
    { id: 'movie', name: 'Movie.mp4', uri: 'file://movie', modifiedAt: 0, source: 'device', folder: 'Movies' },
  ], { search: 'movies' })[0].folder, 'Movies', 'search should match folder names');
  assert.deepEqual(getEpisodeIdentity('North.Shore.S01E03.mkv'), { series: 'North Shore', season: 1, episode: 3 });

  const successfulPlayer = mockPlayer({ initialStatus: 'loading' });
  const successfulExtract = createThumbnailExtractor(() => successfulPlayer, 'android');
  const success = successfulExtract('file:///movie.mp4');
  successfulPlayer.emit('readyToPlay');
  assert.deepEqual(await success, { uri: 'file:///thumbnail.jpg' }, 'ready videos should produce and return a thumbnail');
  assert.deepEqual(successfulPlayer.calls.find(([name]) => name === 'generate'), [
    'generate',
    [1],
    { maxWidth: 144, maxHeight: 108 },
  ]);
  assert.ok(successfulPlayer.calls.some(([name]) => name === 'remove-listener'), 'status listeners should be removed after readiness');
  assert.ok(successfulPlayer.calls.some(([name]) => name === 'release'), 'players should be released after extraction');

  const missingFilePlayer = mockPlayer({ status: 'error' });
  let missingFileExtractionCalls = 0;
  const missingFileExtract = createThumbnailExtractor(() => {
    missingFileExtractionCalls++;
    return missingFilePlayer;
  }, 'android');
  assert.equal(await missingFileExtract('file:///missing.mp4'), null, 'missing or unreadable files should fail gracefully');
  assert.equal(missingFileExtractionCalls, 1);
  assert.equal(missingFilePlayer.calls.some(([name]) => name === 'generate'), false, 'an errored player must not attempt thumbnail extraction');
  assert.ok(missingFilePlayer.calls.some(([name]) => name === 'release'), 'failed players should still be released');

  const shortFilePlayer = mockPlayer({ thumbnails: [] });
  const shortFileExtract = createThumbnailExtractor(() => shortFilePlayer, 'android');
  assert.equal(await shortFileExtract('file:///too-short.mp4'), null, 'very short videos with no extractable frame should return the fallback state');

  const extractionFailurePlayer = mockPlayer({ extractionError: new Error('unsupported video') });
  const extractionFailureExtract = createThumbnailExtractor(() => extractionFailurePlayer, 'android');
  assert.equal(await extractionFailureExtract('file:///unsupported.mp4'), null, 'thumbnail generation errors should not reject or remove a video');
  assert.ok(extractionFailurePlayer.calls.some(([name]) => name === 'release'), 'players should be released after generation errors');

  const retryPlayers = [];
  let retryPlayerCount = 0;
  const retryExtract = createThumbnailExtractor(() => {
    retryPlayerCount++;
    const player = mockPlayer({
      thumbnails: retryPlayerCount === 1 ? [] : [{ uri: 'file:///retry-thumbnail.jpg' }],
    });
    retryPlayers.push(player);
    return player;
  }, 'android');
  assert.equal(await retryExtract('file:///retryable.mp4'), null, 'the first failed attempt should keep the no-preview fallback');
  assert.deepEqual(await retryExtract('file:///retryable.mp4'), { uri: 'file:///retry-thumbnail.jpg' }, 'a later extraction attempt should return a recovered thumbnail');
  assert.equal(retryPlayerCount, 2, 'retrying should create a fresh thumbnail extraction player');
  assert.ok(retryPlayers.every((player) => player.calls.some(([name]) => name === 'release')), 'each retry player should be released');

  const stalledPlayer = mockPlayer({ initialStatus: 'loading' });
  const stalledExtract = createThumbnailExtractor(() => stalledPlayer, 'android', 5);
  assert.equal(await stalledExtract('file:///stalled.mp4'), null, 'a player that never becomes ready should time out to the fallback state');
  assert.ok(stalledPlayer.calls.some(([name]) => name === 'remove-listener'), 'timed-out status listeners should be removed');
  assert.ok(stalledPlayer.calls.some(([name]) => name === 'release'), 'timed-out players should be released');

  const started = [];
  const gates = new Map();
  const players = [];
  let activeExtractions = 0;
  let maxActiveExtractions = 0;
  let activePlayers = 0;
  let maxActivePlayers = 0;
  const concurrentExtract = createThumbnailExtractor((uri) => {
    activePlayers++;
    maxActivePlayers = Math.max(maxActivePlayers, activePlayers);
    const player = mockPlayer();
    const releasePlayer = player.release;
    player.release = () => {
      releasePlayer();
      activePlayers--;
    };
    player.generateThumbnailsAsync = () => {
      started.push(uri);
      activeExtractions++;
      maxActiveExtractions = Math.max(maxActiveExtractions, activeExtractions);
      return new Promise((resolve, reject) => {
        gates.set(uri, (error) => {
          activeExtractions--;
          if (error) reject(error);
          else resolve([{ uri: `file:///thumb-${started.indexOf(uri)}.jpg` }]);
        });
      });
    };
    players.push(player);
    return player;
  }, 'android');
  const concurrentUris = ['file:///queue-1.mp4', 'file:///queue-2.mp4', 'file:///queue-3.mp4', 'file:///queue-4.mp4'];
  const concurrentResults = concurrentUris.map(concurrentExtract);
  const nextTurn = () => new Promise((resolve) => setImmediate(resolve));
  await nextTurn();
  assert.deepEqual(started, concurrentUris.slice(0, 2), 'only two thumbnail players should start before a slot is released');
  assert.equal(players.length, 2, 'queued requests should not create additional native players');
  gates.get(concurrentUris[0])(new Error('first extraction failed'));
  await nextTurn();
  await nextTurn();
  assert.deepEqual(started, concurrentUris.slice(0, 3), 'a queued preview should start when an active extraction fails');
  assert.equal(players.length, 3, 'a queued player should be created after a failed extraction releases its slot');
  gates.get(concurrentUris[1])();
  await nextTurn();
  await nextTurn();
  assert.deepEqual(started, concurrentUris, 'remaining queued previews should continue in order');
  assert.equal(players.length, 4, 'the next queued player should be created after a successful extraction releases its slot');
  gates.get(concurrentUris[2])();
  gates.get(concurrentUris[3])();
  const concurrentValues = await Promise.all(concurrentResults);
  assert.equal(maxActiveExtractions, 2, 'the native-player limit should never be exceeded');
  assert.equal(activeExtractions, 0, 'all extraction slots should be released');
  assert.equal(maxActivePlayers, 2, 'no more than two native players should be alive at once');
  assert.equal(activePlayers, 0, 'all native players should be released');
  assert.equal(concurrentValues[0], null, 'a failed queued preview should use the fallback state');
  assert.ok(concurrentValues.slice(1).every(Boolean), 'queued previews should complete after another job fails');
  assert.ok(players.every((player) => player.calls.some(([name]) => name === 'release')), 'every queued player should be released');

  let webPlayerCreated = false;
  const webExtract = createThumbnailExtractor(() => {
    webPlayerCreated = true;
    throw new Error('native players are unavailable on web');
  }, 'web');
  assert.equal(await webExtract('file:///movie.mp4'), null, 'web preview should use the no-thumbnail fallback');
  assert.equal(webPlayerCreated, false, 'web should not create a native video player');

  const librarySource = readFileSync(path.join(projectDir, 'app', '(tabs)', 'library.tsx'), 'utf8');
  const scannerSource = readFileSync(path.join(projectDir, 'lib', 'localDeviceVideoScanner.ts'), 'utf8');
  const rootSource = readFileSync(path.join(projectDir, 'app', '_layout.tsx'), 'utf8');
  assert.match(rootSource, /scanDeviceVideos\(\)/, 'the app should preload device videos on native startup when permission already exists');
  assert.match(rootSource, /Platform\.OS === 'web'/, 'startup preloading should skip the browser preview');
  assert.match(librarySource, /useFocusEffect\(useCallback\(\(\)=>[\s\S]*?browseDevice\(\)/, 'opening the local library should trigger a device scan automatically');
  assert.match(librarySource, /MediaLibrary\.addListener\(\(\)=>void browseDevice\(true\)\)/, 'device media changes should refresh the library while it is open');
  assert.match(scannerSource, /\.offset\(offset\)/, 'device scanning should page through every matching video instead of stopping at a fixed cap');
  assert.match(scannerSource, /mediaAsset\.getAlbums\(\)/, 'the library should use actual device albums as folder names');
  assert.match(scannerSource, /AsyncStorage\.setItem\(DEVICE_VIDEO_CACHE_KEY, JSON\.stringify\(all\)\)/, 'the last device scan should be cached for the next app launch');
  assert.match(librarySource, /useState<'saved'\|'device'>\('device'\)/, 'the device videos should be the initial library view');
  assert.match(librarySource, /Refresh videos/, 'viewers should still be able to refresh the device library manually');
  assert.match(librarySource, /<FlatList[\s\S]*?initialNumToRender=\{8\}[\s\S]*?windowSize=\{5\}/, 'large device libraries should render through a virtualized list');
  assert.match(
    librarySource,
    /thumbnail\?<Image[\s\S]*?:<><Ionicons name="film-outline"[\s\S]*?loading\?'Loading…':'No preview'/,
    'a failed or missing thumbnail should leave the visible film icon and No preview fallback',
  );
  assert.match(librarySource, /Retry preview for \$\{name\}/, 'a failed thumbnail should expose a preview retry action');
  assert.match(librarySource, /<Text style=\{\{color:'white',fontSize:9,fontFamily:'Inter_600SemiBold'\}\}>Retry<\/Text>/, 'the retry action should have a visible text label');
  assert.match(librarySource, /setAttempt\(value=>value\+1\)/, 'retrying should request a new thumbnail extraction');
  assert.match(librarySource, /<VideoPreview[\s\S]*?onPress=\{\(\)=>open\(video\)\}/, 'the preview play button should open the selected local video');
  assert.match(librarySource, /<Pressable onPress=\{\(\)=>open\(video\)\} style=\{\{flex:1\}\}/, 'the local video row should remain playable independently of its thumbnail');
  assert.match(librarySource, /const open=\(video:LocalVideo\)=>r\.push\(\{pathname:'\/player',params:\{title:video\.name,url:video\.uri,local:'1'\}\}\)/);
  const playerSource = readFileSync(path.join(projectDir, 'app', 'player.tsx'), 'utf8');
  assert.match(playerSource, /const isLocal = params\.local === '1'/, 'local rows should route into local-file playback');

  console.log('Local video library checks passed: startup preload, automatic refresh, folder grouping, full pagination, cached results, series sorting, and video preview behavior.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
