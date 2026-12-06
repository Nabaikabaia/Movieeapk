import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'moviehub-download-background-'));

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
  const { mergeForegroundDownloadState } = loadTypeScriptModule('downloadTransferState.ts');
  const starting = {
    id: 'film-1',
    title: 'Film',
    uri: 'file:///moviehub/film-1.mp4',
    state: 'downloading',
    bytes: 900,
    total: 5000,
    resumeData: '900',
    pauseReason: undefined,
    resumeUnsupported: false,
    error: undefined,
  };
  const afterBackgroundProgress = mergeForegroundDownloadState(starting, {
    id: 'film-1',
    state: 'downloading',
    bytes: 2400,
    total: 5000,
  });
  assert.equal(afterBackgroundProgress.bytes, 2400, 'background progress should update the existing item');
  assert.equal(afterBackgroundProgress.uri, starting.uri, 'returning to the app must keep the same destination file');

  const afterAppReopen = mergeForegroundDownloadState(starting, {
    id: 'film-1',
    state: 'paused',
    bytes: 3100,
    total: 5000,
    pauseReason: 'interrupted',
    error: 'Download paused when Moviehub stopped. Resume it to continue.',
  });
  assert.equal(afterAppReopen.state, 'paused');
  assert.equal(afterAppReopen.bytes, 3100);
  assert.equal(afterAppReopen.resumeData, '3100');
  assert.equal(afterAppReopen.pauseReason, 'interrupted');

  const complete = mergeForegroundDownloadState(starting, {
    id: 'film-1',
    state: 'complete',
    bytes: 5000,
    total: 5000,
  });
  assert.equal(complete.state, 'complete');
  assert.equal(complete.localUri, starting.uri);

  const pluginService = readFileSync(path.join(projectDir, 'modules/download-foreground/android/src/main/java/online/nabees/moviehub/DownloadForegroundService.kt'), 'utf8');
  const pluginModule = readFileSync(path.join(projectDir, 'modules/download-foreground/android/src/main/java/online/nabees/moviehub/DownloadForegroundModule.kt'), 'utf8');
  const configPlugin = readFileSync(path.join(projectDir, 'plugins/withDownloadForegroundService.js'), 'utf8');
  const appManifest = JSON.parse(readFileSync(path.join(projectDir, 'app.json'), 'utf8'));
  const screen = readFileSync(path.join(projectDir, 'components/DownloadsScreen.tsx'), 'utf8');
  const downloads = readFileSync(path.join(projectDir, 'lib/Downloads.tsx'), 'utf8');

  assert.ok(appManifest.expo.android.permissions.includes('android.permission.POST_NOTIFICATIONS'));
  assert.ok(appManifest.expo.android.permissions.includes('android.permission.ACCESS_NETWORK_STATE'));
  assert.ok(appManifest.expo.android.permissions.includes('android.permission.FOREGROUND_SERVICE_DATA_SYNC'));
  assert.match(pluginService, /startForeground\(NOTIFICATION_ID/);
  assert.match(pluginService, /notification\.addAction\(0, "Pause"/, 'the persistent notification should pause the active transfer');
  assert.match(pluginService, /notification\.addAction\(0, "Cancel"/, 'the persistent notification should cancel the active transfer');
  assert.match(pluginService, /Content-Range/);
  assert.match(pluginService, /status != HttpURLConnection\.HTTP_PARTIAL/, 'background resume must reject a server that ignores Range');
  assert.match(pluginService, /rangeTotal <= rangeEnd/, 'background resume must validate the complete Content-Range before appending');
  assert.match(pluginService, /currentNetworkReason/, 'background transfers must keep enforcing the selected network');
  assert.match(pluginService, /usableSpace/, 'background transfers must monitor free device storage');
  assert.match(pluginService, /STORAGE_CRITICAL_BYTES/, 'background transfers must stop before storage is exhausted');
  assert.match(pluginService, /"storage" -> "Your phone is almost out of space/, 'storage stops must report a clear URL-free recovery message');
  assert.match(pluginService, /DownloadTransferStore\.save/, 'native progress must survive JavaScript suspension');
  assert.match(pluginModule, /!DownloadForegroundService\.isRunning/, 'a transfer left behind by a stopped process must restore as paused');
  assert.match(screen, /Android notifications are off/);
  assert.match(screen, /Open Android settings/);
  assert.match(downloads, /startForegroundDownload/);
  assert.match(configPlugin, /DownloadForegroundPackage\(\)/, 'prebuild should register the native Android package');
  assert.match(configPlugin, /foregroundServiceType.*dataSync/, 'prebuild should declare the foreground service type');
  assert.match(configPlugin, /FOREGROUND_SERVICE_DATA_SYNC/, 'prebuild should add the Android data-sync service permission');
  assert.match(configPlugin, /ACCESS_NETWORK_STATE/, 'prebuild should allow the service to enforce the selected network');

  console.log('Background download checks passed: progress and resume reconciliation, notification actions, Android notification-denial messaging, and safe range validation.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
