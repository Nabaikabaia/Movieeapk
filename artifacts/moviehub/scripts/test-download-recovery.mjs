import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'moviehub-download-recovery-'));

function loadTypeScriptModule(filename) {
  const source = readFileSync(path.join(projectDir, 'lib', filename), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const outputPath = path.join(tempDir, filename.replace(/\.ts$/, '.cjs'));
  writeFileSync(outputPath, compiled);
  return createRequire(outputPath)(outputPath);
}

try {
  const {
    checkByteRangeSupport,
    DOWNLOAD_STORAGE_CRITICAL_BYTES,
    DOWNLOAD_STORAGE_WARNING_BYTES,
    getDownloadStorageGate,
    getDownloadStorageLevel,
    getDownloadNetworkCondition,
    getDownloadPauseMessage,
    getNetworkAvailability,
    isValidRangeResponse,
    restoreDownloadCheckpoint,
    shouldAutoResumeDownload,
  } = loadTypeScriptModule('downloadRecovery.ts');
  const { userSafeErrorMessage } = loadTypeScriptModule('userErrors.ts');

  assert.equal(getNetworkAvailability({ type: 'NONE', isConnected: false }), 'offline');
  assert.equal(getNetworkAvailability({ type: 'WIFI', isConnected: true, isInternetReachable: true }), 'online');
  assert.equal(getDownloadNetworkCondition(
    { type: 'CELLULAR', isConnected: true, isInternetReachable: true },
    'wifi',
  ), 'restricted');
  assert.equal(getDownloadNetworkCondition(
    { type: 'CELLULAR', isConnected: true, isInternetReachable: true },
    'any',
  ), 'online');
  assert.equal(getDownloadNetworkCondition({ type: 'NONE', isConnected: false }, 'any'), 'offline');
  assert.equal(getDownloadPauseMessage('offline', 'any'), 'No internet connection');
  assert.equal(getDownloadPauseMessage('restricted', 'wifi'), 'Waiting for Wi-Fi');
  assert.equal(getDownloadPauseMessage('restricted', 'cellular'), 'Waiting for mobile data');

  assert.equal(getDownloadStorageLevel(DOWNLOAD_STORAGE_WARNING_BYTES - 1), 'low');
  assert.equal(getDownloadStorageLevel(DOWNLOAD_STORAGE_CRITICAL_BYTES), 'critical');
  assert.equal(getDownloadStorageLevel(Number.NaN), 'unknown');
  assert.equal(getDownloadStorageGate(DOWNLOAD_STORAGE_WARNING_BYTES - 1), 'warn',
    'low available storage must require an explicit warning confirmation');
  assert.equal(getDownloadStorageGate(DOWNLOAD_STORAGE_WARNING_BYTES - 1, true), 'allow',
    'a confirmed low-space warning may proceed while storage is not critical');
  assert.equal(getDownloadStorageGate(DOWNLOAD_STORAGE_CRITICAL_BYTES), 'block',
    'critically low storage must block new and resumed transfers');
  assert.equal(getDownloadStorageGate(Number.NaN), 'block',
    'unknown free space must fail closed before a transfer starts');

  assert.equal(shouldAutoResumeDownload({ state: 'paused', pauseReason: 'network' }), true);
  assert.equal(shouldAutoResumeDownload({ state: 'paused', pauseReason: 'policy' }), true);
  assert.equal(shouldAutoResumeDownload({ state: 'paused', pauseReason: 'user' }), false);
  assert.equal(shouldAutoResumeDownload({ state: 'paused', pauseReason: 'network', resumeUnsupported: true }), false);

  const restoredAndroid = restoreDownloadCheckpoint({
    id: 'movie-1', state: 'downloading', bytes: 100, uri: 'file:///movie.mp4',
  }, 'android', 128);
  assert.equal(restoredAndroid.state, 'paused');
  assert.equal(restoredAndroid.pauseReason, 'interrupted');
  assert.equal(restoredAndroid.bytes, 128);
  assert.equal(restoredAndroid.resumeData, '128',
    'Android should rebuild the byte offset from its partial file after an app restart');
  assert.equal(restoredAndroid.resumeUnsupported, false);
  const restoredStorageStop = restoreDownloadCheckpoint({
    id: 'movie-storage', state: 'paused', bytes: 128, uri: 'file:///movie-storage.mp4',
    pauseReason: 'storage', error: 'Your phone is almost out of space.',
  }, 'android', 128);
  assert.equal(restoredStorageStop.state, 'paused');
  assert.equal(restoredStorageStop.pauseReason, 'storage');
  assert.equal(restoredStorageStop.resumeData, '128',
    'a storage-interrupted Android partial must retain its byte offset for safe recovery');
  assert.equal(restoredStorageStop.resumeUnsupported, false,
    'a valid Android partial should remain resumable after a storage stop');
  const restoredIos = restoreDownloadCheckpoint({
    id: 'movie-2', state: 'downloading', bytes: 128, uri: 'file:///movie.mp4',
  }, 'ios', 128);
  assert.equal(restoredIos.state, 'paused');
  assert.equal(restoredIos.resumeUnsupported, true,
    'a partial file without native resume data must not be falsely marked resumable');

  assert.equal(isValidRangeResponse(206, 'bytes 128-128/2048', 128), true);
  assert.equal(isValidRangeResponse(200, 'bytes 128-128/2048', 128), false);
  assert.equal(isValidRangeResponse(206, 'bytes 127-127/2048', 128), false);
  assert.equal(isValidRangeResponse(206, 'bytes 0-0/2048', 0), false);

  let capturedInit;
  let probeBodyCancelled = false;
  const supported = await checkByteRangeSupport(
    'https://media.example.test/video.mp4',
    { Referer: 'https://catalog.example.test/' },
    128,
    async (_url, init) => {
      capturedInit = init;
      return {
        status: 206,
        headers: { get: (name) => name.toLowerCase() === 'content-range' ? 'bytes 128-128/2048' : null },
        body: { cancel: async () => { probeBodyCancelled = true; } },
      };
    },
  );
  assert.equal(supported, true);
  assert.equal(capturedInit.headers.Range, 'bytes=128-128');
  assert.equal(capturedInit.headers.Referer, 'https://catalog.example.test/');
  assert.equal(capturedInit.signal.aborted, true, 'the probe should stop after validating response headers');
  assert.equal(probeBodyCancelled, true, 'the one-byte range probe body should be cancelled');

  let unsupportedBodyCancelled = false;
  const unsupported = await checkByteRangeSupport(
    'https://media.example.test/video.mp4',
    undefined,
    128,
    async () => ({
      status: 200,
      headers: { get: () => null },
      body: { cancel: async () => { unsupportedBodyCancelled = true; } },
    }),
  );
  assert.equal(unsupported, false, 'a server that ignores Range must not be resumed into an existing file');
  assert.equal(unsupportedBodyCancelled, true);

  const safeMessage = userSafeErrorMessage(
    new Error('Network request failed: https://movieapi1.nabeestech.com/private/path'),
    'No internet connection',
  );
  assert.equal(safeMessage, 'No internet connection');
  assert.doesNotMatch(safeMessage, /movieapi1|https?:\/\//i);

  const downloadsSource = readFileSync(path.join(projectDir, 'lib', 'Downloads.tsx'), 'utf8');
  const downloadsScreen = readFileSync(path.join(projectDir, 'components', 'DownloadsScreen.tsx'), 'utf8');
  const seriesScreen = readFileSync(path.join(projectDir, 'app', 'download-series.tsx'), 'utf8');
  const sheetSource = readFileSync(path.join(projectDir, 'components', 'DownloadActionSheet.tsx'), 'utf8');
  assert.match(downloadsSource, /Network\.addNetworkStateListener/,
    'downloads should observe connection loss even when network restrictions are set to any');
  assert.match(downloadsSource, /pausing\.current\.has\(item\.id\)\|\|errorText\.includes\('cancel'\)/,
    'intentional Expo pause cancellation must not be reported as a download failure');
  assert.match(downloadsSource, /checkByteRangeSupport/,
    'resuming a partial file must verify byte-range support first');
  assert.match(downloadsSource, /FS\.getFreeDiskStorageAsync/,
    'storage must be checked before starting and during active downloads');
  assert.match(downloadsSource, /DOWNLOAD_STORAGE_CRITICAL_MESSAGE/,
    'a critically low storage stop must show a clear URL-free message');
  assert.match(downloadsSource, /lowStorageConfirmedUntil/,
    'viewers must explicitly confirm a low-space warning before starting');
  assert.match(downloadsSource, /pause\(item\.id,'storage'\)/,
    'active transfers must pause safely when storage becomes critical');
  assert.match(downloadsSource, /getDownloadStorageGate\(freeBytes,confirmed\)/,
    'new and resumed transfers must be blocked when storage is critically low');
  assert.match(downloadsSource, /No internet connection/);
  assert.match(downloadsSource, /restoreDownloadCheckpoint/,
    'partial progress should be restored after reopening the app');
  assert.doesNotMatch(downloadsSource, /error:\s*e\?\.message/,
    'raw download errors must not leak provider addresses into stored UI state');
  assert.match(downloadsScreen, /<DownloadActionSheet/);
  assert.match(seriesScreen, /<DownloadActionSheet/);
  assert.match(downloadsScreen, /item\.state === 'paused' && !item\.resumeUnsupported/,
    'a partial file that cannot resume should not show a Resume action');
  assert.match(seriesScreen, /item\.state === 'paused' && !item\.resumeUnsupported/,
    'series folders should not claim an unsafe partial can resume');
  assert.doesNotMatch(downloadsScreen, /Alert\.alert\(\s*'Delete download\?/);
  assert.doesNotMatch(seriesScreen, /Alert\.alert\(\s*'Delete download\?/);
  assert.match(sheetSource, /<Modal/);
  assert.match(sheetSource, /'confirm-delete-download'/);
  assert.match(sheetSource, /testID="keep-download"/);
  assert.match(sheetSource, /Delete this download\?/);
  assert.match(sheetSource, /testID="action-cancel-download"/);
  assert.match(sheetSource, /'confirm-cancel-download'/);

  console.log('Download recovery checks passed: storage warnings and gates, storage-interrupted partial recovery, offline state, app-restart checkpoints, byte-range safety, URL-free errors, and custom delete confirmation.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
