import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'moviehub-downloads-test-'));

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
  const { createDownloadNotificationManager, enableDownloadNotifications } =
    loadTypeScriptModule('downloadNotifications.ts');
  const { getCompletedLocalFileUri } = loadTypeScriptModule('downloadSharing.ts');
  const calls = [];
  const activeNotifications = new Map();
  let nextId = 0;
  const notificationApi = {
    AndroidImportance: { LOW: 'low', DEFAULT: 'default' },
    AndroidNotificationPriority: { MIN: 'min' },
    async getPermissionsAsync() { calls.push('get-permission'); return { granted: true }; },
    async requestPermissionsAsync() { calls.push('request-permission'); return { granted: false }; },
    async setNotificationChannelAsync(id, config) { calls.push(['channel', id, config]); },
    async scheduleNotificationAsync(request) {
      const id = `notification-${++nextId}`;
      calls.push(['schedule', id, request]);
      activeNotifications.set(id, request);
      return id;
    },
    async dismissNotificationAsync(id) {
      calls.push(['dismiss', id]);
      activeNotifications.delete(id);
    },
  };

  const deniedCalls = [];
  const denied = await enableDownloadNotifications({
    ...notificationApi,
    async getPermissionsAsync() { deniedCalls.push('get'); return { granted: false }; },
    async requestPermissionsAsync() { deniedCalls.push('request'); return { granted: false }; },
    async setNotificationChannelAsync() { deniedCalls.push('channel'); },
  }, 'android');
  assert.equal(denied, false, 'denied permission must not enable notifications');
  assert.deepEqual(deniedCalls, ['get', 'request'], 'denial must keep Android settings recovery available without configuring channels');

  const meSource = readFileSync(path.join(projectDir, 'app', '(tabs)', 'me.tsx'), 'utf8');
  assert.ok(/if \(!permissionGranted\)[\s\S]*setShowNotificationSettings\(true\)/.test(meSource), 'permission denial must expose settings recovery');
  assert.ok(/onPress=\{\(\) => void Linking\.openSettings\(\)\}[\s\S]*testID="open-notification-settings"/.test(meSource), 'the recovery action must open Android settings');
  assert.ok(/onValueChange=\{\(enabled\) => \{ void setNotifications\(enabled\); \}\}/.test(meSource), 'the Android notification switch must request permission');

  let isEnabled = true;
  const manager = createDownloadNotificationManager({
    platform: 'android',
    isEnabled: () => isEnabled,
    loadNotifications: async () => notificationApi,
  });
  const progress = (bytes) => manager.progress({ id: 'movie-1', title: 'Movie', bytes, total: 100 });
  await Promise.all([progress(25), progress(26)]);
  assert.equal(activeNotifications.size, 1, 'duplicate callbacks at one milestone must leave one progress notification');
  const firstProgress = [...activeNotifications.values()][0];
  assert.equal(firstProgress.content.priority, 'min');
  assert.equal(firstProgress.content.sound, false);
  assert.equal(firstProgress.content.title, 'Download in progress');
  const progressChannel = calls.find((call) => Array.isArray(call) && call[0] === 'channel' && call[1] === 'download-progress');
  assert.equal(progressChannel[2].importance, 'low');
  assert.equal(progressChannel[2].enableVibrate, false);

  await progress(50);
  assert.equal(activeNotifications.size, 1, 'a later milestone must replace the existing progress notification');
  assert.equal([...activeNotifications.values()][0].content.body, 'Movie · 50% downloaded');
  assert.equal(calls.filter((call) => Array.isArray(call) && call[0] === 'dismiss').length, 1);

  await manager.complete('Movie', 'movie-1');
  assert.equal(activeNotifications.size, 1, 'completion must replace the progress notification');
  assert.equal([...activeNotifications.values()][0].content.title, 'Download complete');
  assert.equal([...activeNotifications.values()][0].content.data.tab, 'downloaded');

  const deniedManager = createDownloadNotificationManager({
    platform: 'android',
    isEnabled: () => true,
    loadNotifications: async () => ({
      ...notificationApi,
      async getPermissionsAsync() { return { granted: false }; },
    }),
  });
  await deniedManager.progress({ id: 'denied-movie', title: 'Denied Movie', bytes: 25, total: 100 });
  await deniedManager.complete('Denied Movie', 'denied-movie');
  assert.equal([...activeNotifications.values()].some((request) => request.content.data.downloadId === 'denied-movie'), false);

  isEnabled = false;
  await progress(75);
  assert.equal(activeNotifications.size, 1, 'disabled notifications must not add progress alerts');

  assert.equal(getCompletedLocalFileUri({ state: 'downloading', localUri: 'file:///movie.mp4' }, 'android'), null);
  assert.equal(getCompletedLocalFileUri({ state: 'complete', localUri: 'https://example.com/movie.mp4' }, 'android'), null);
  assert.equal(getCompletedLocalFileUri({ state: 'complete', localUri: 'file:///movie.mp4' }, 'web'), null);
  assert.equal(getCompletedLocalFileUri({ state: 'complete', localUri: 'file:///movie.mp4' }, 'android'), 'file:///movie.mp4');

  const screenSource = readFileSync(path.join(projectDir, 'components', 'DownloadsScreen.tsx'), 'utf8');
  const actionSheetSource = readFileSync(path.join(projectDir, 'components', 'DownloadActionSheet.tsx'), 'utf8');
  assert.ok(/getCompletedLocalFileUri\(item, Platform\.OS\)/.test(screenSource), 'share handler must require an eligible local file');
  assert.ok(/Sharing\.shareAsync\(uri,/.test(screenSource), 'share sheet must receive the guarded URI');
  assert.ok(/item\.state === 'complete' && Platform\.OS === 'android' && onShare/.test(actionSheetSource), 'active downloads must not expose the share action');
  assert.ok(/Share local video/.test(actionSheetSource), 'completed downloads should expose sharing through the custom action sheet');

  console.log('Android download checks passed: denied permission and settings recovery, quiet single-notification progress, completion replacement, and completed local-file sharing.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
