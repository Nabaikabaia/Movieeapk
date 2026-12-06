import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'moviehub-daily-picks-'));

function loadTypeScriptModule(filename) {
  const source = readFileSync(path.join(projectDir, 'lib', filename), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const moduleDir = path.join(tempDir, 'lib');
  mkdirSync(moduleDir, { recursive: true });
  const outputPath = path.join(moduleDir, filename.replace(/\.ts$/, '.js'));
  writeFileSync(outputPath, compiled);
  return createRequire(outputPath)(outputPath);
}

try {
  const {
    DAILY_RECOMMENDATION_NOTIFICATION_CHANNEL,
    DAILY_RECOMMENDATION_NOTIFICATION_HOUR,
    DAILY_RECOMMENDATION_NOTIFICATION_MINUTE,
    DAILY_RECOMMENDATION_PICKS_STORAGE_KEY,
    getDailyRecommendationIndex,
    getDailyRecommendationNotificationCopy,
    normalizeDailyRecommendationPicks,
    selectDailyRecommendationForDay,
  } = loadTypeScriptModule('dailyRecommendationNotificationCore.ts');
  loadTypeScriptModule('catalog.ts');
  loadTypeScriptModule('searchRecommendationCore.ts');
  const { selectDailyMovie } = loadTypeScriptModule('personalizedRecommendations.ts');

  const candidates = [
    {
      subjectId: 'movie-1',
      subjectType: 1,
      title: '  <b>Moonrise</b>   City ',
      description: 'A quiet story. https://api.example/private',
      cover: { url: 'https://images.example/moonrise.jpg' },
      detailPath: '/moonrise',
      releaseDate: '2025-04-12',
      imdbRatingValue: '8.1',
    },
    {
      subjectId: 'series-2',
      subjectType: 2,
      title: 'Blue Harbour',
      postTitle: 'A family returns home.',
      cover: { url: 'http://images.example/insecure.jpg' },
    },
    { subjectId: 'movie-1', title: 'Duplicate title', cover: { url: 'https://images.example/duplicate.jpg' } },
    { subjectId: 'missing-title', title: ' ' },
  ];
  const picks = normalizeDailyRecommendationPicks(candidates);

  assert.equal(picks.length, 2, 'picks should remove duplicate IDs and incomplete movie records');
  assert.equal(picks[0].title, 'Moonrise City', 'titles should be normalized for notifications');
  assert.equal(picks[0].description, 'A quiet story.', 'notification text must not expose URLs');
  assert.equal(picks[0].imageUrl, 'https://images.example/moonrise.jpg');
  assert.equal(picks[1].imageUrl, '', 'non-HTTPS poster URLs should not be used in notifications');
  assert.equal(picks[1].subjectType, 2, 'series entries should retain their media type');

  const firstDay = selectDailyRecommendationForDay(picks, '2026-12-06');
  const nextDay = selectDailyRecommendationForDay(picks, '2026-12-07');
  assert.ok(firstDay && nextDay, 'a daily pick should be selected when candidates exist');
  assert.notEqual(firstDay.subjectId, nextDay.subjectId, 'the featured movie should rotate by local calendar day');
  assert.equal(
    selectDailyMovie(candidates, '2026-12-06', new Set())?.subjectId,
    firstDay.subjectId,
    'the Home recommendation and notification should select the same daily movie',
  );
  assert.equal(getDailyRecommendationIndex('2026-12-06', 0), -1);
  assert.equal(getDailyRecommendationIndex('not-a-date', 3) >= 0, true);

  const notification = getDailyRecommendationNotificationCopy(picks[0]);
  assert.equal(notification.title, 'Moonrise City');
  assert.equal(notification.body, 'A quiet story.');
  assert.equal(notification.imageUrl, picks[0].imageUrl);
  assert.equal(notification.data.screen, 'daily-picks');
  assert.equal(DAILY_RECOMMENDATION_NOTIFICATION_CHANNEL, 'daily-recommendations');
  assert.equal(DAILY_RECOMMENDATION_NOTIFICATION_HOUR, 9);
  assert.equal(DAILY_RECOMMENDATION_NOTIFICATION_MINUTE, 0);
  assert.equal(DAILY_RECOMMENDATION_PICKS_STORAGE_KEY, 'moviehub-daily-recommendation-picks-v1');

  const home = readFileSync(path.join(projectDir, 'app/(tabs)/index.tsx'), 'utf8');
  const settings = readFileSync(path.join(projectDir, 'app/(tabs)/me.tsx'), 'utf8');
  const picksScreen = readFileSync(path.join(projectDir, 'app/daily-picks.tsx'), 'utf8');
  const notificationStore = readFileSync(path.join(projectDir, 'lib/dailyRecommendationNotifications.ts'), 'utf8');
  const native = readFileSync(path.join(projectDir, 'modules/download-foreground/android/src/main/java/online/nabees/moviehub/DailyRecommendationNotificationReceiver.kt'), 'utf8');
  const plugin = readFileSync(path.join(projectDir, 'plugins/withDownloadForegroundService.js'), 'utf8');
  assert.match(home, /syncDailyRecommendationNotification\(dailyCandidates,\s*true\)/);
  assert.match(settings, /testID="daily-recommendation-notification-toggle"/);
  assert.match(notificationStore, /DAILY_RECOMMENDATION_PICKS_STORAGE_KEY/);
  assert.match(notificationStore, /const cachedPicks = await loadDailyRecommendationPicks\(\)/);
  assert.match(picksScreen, /loadDailyRecommendationPicks/);
  assert.match(picksScreen, /testID=\{`daily-pick-\$\{pick\.subjectId\}`\}/);
  assert.match(native, /NotificationCompat\.BigPictureStyle\(\)/);
  assert.match(native, /moviehub:\/\/daily-picks/);
  assert.match(native, /ACTION_TIMEZONE_CHANGED/);
  assert.match(plugin, /DailyRecommendationNotificationPackage/);
  assert.match(plugin, /DailyRecommendationBootReceiver/);

  console.log('Daily recommendation notification checks passed: personalized pick rotation, sanitized poster payloads, opt-in, large-image style, reboot recovery, and tap routing.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
