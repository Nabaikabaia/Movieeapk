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

  const stalledPlayer = mockPlayer({ initialStatus: 'loading' });
  const stalledExtract = createThumbnailExtractor(() => stalledPlayer, 'android', 5);
  assert.equal(await stalledExtract('file:///stalled.mp4'), null, 'a player that never becomes ready should time out to the fallback state');
  assert.ok(stalledPlayer.calls.some(([name]) => name === 'remove-listener'), 'timed-out status listeners should be removed');
  assert.ok(stalledPlayer.calls.some(([name]) => name === 'release'), 'timed-out players should be released');

  let webPlayerCreated = false;
  const webExtract = createThumbnailExtractor(() => {
    webPlayerCreated = true;
    throw new Error('native players are unavailable on web');
  }, 'web');
  assert.equal(await webExtract('file:///movie.mp4'), null, 'web preview should use the no-thumbnail fallback');
  assert.equal(webPlayerCreated, false, 'web should not create a native video player');

  const librarySource = readFileSync(path.join(projectDir, 'app', '(tabs)', 'library.tsx'), 'utf8');
  assert.match(
    librarySource,
    /thumbnail\?<Image[\s\S]*?:<><Ionicons name="film-outline"[\s\S]*?loading\?'Loading…':'No preview'/,
    'a failed or missing thumbnail should leave the visible film icon and No preview fallback',
  );
  assert.match(librarySource, /<VideoPreview[\s\S]*?onPress=\{\(\)=>open\(video\)\}/, 'the preview play button should open the selected local video');
  assert.match(librarySource, /<Pressable onPress=\{\(\)=>open\(video\)\} style=\{\{flex:1\}\}/, 'the local video row should remain playable independently of its thumbnail');
  assert.match(librarySource, /const open=\(video:LocalVideo\)=>r\.push\(\{pathname:'\/player',params:\{title:video\.name,url:video\.uri,local:'1'\}\}\)/);
  const playerSource = readFileSync(path.join(projectDir, 'app', 'player.tsx'), 'utf8');
  assert.match(playerSource, /const isLocal = params\.local === '1'/, 'local rows should route into local-file playback');

  console.log('Local video preview checks passed: thumbnail success, missing/short files, extraction errors, visible fallback, and playback navigation.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
