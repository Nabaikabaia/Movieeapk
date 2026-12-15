import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'moviehub-download-selection-'));

function loadTypeScriptModule(relativePath) {
  const source = readFileSync(path.join(projectDir, relativePath), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const outputPath = path.join(tempDir, path.basename(relativePath).replace(/\.ts$/, '.js'));
  mkdirSync(path.dirname(outputPath), { recursive: true });
  writeFileSync(outputPath, compiled);
  return createRequire(outputPath)(outputPath);
}

try {
  const {
    toggleDownloadSelection,
    selectAllDownloadIds,
    getSelectedDownloadItems,
  } = loadTypeScriptModule('lib/downloadSelection.ts');
  const {
    getCompletedLocalFileUri,
    getCompletedLocalFileUris,
      buildExportFilename,
  } = loadTypeScriptModule('lib/downloadSharing.ts');

  assert.deepEqual(toggleDownloadSelection([], ['a', 'b']), ['a', 'b']);
  assert.deepEqual(toggleDownloadSelection(['a', 'b'], ['a', 'b']), []);
  assert.deepEqual(toggleDownloadSelection(['a'], ['a', 'b']), ['a', 'b']);
  assert.deepEqual(toggleDownloadSelection(['other'], ['a']), ['other', 'a']);
  assert.deepEqual(selectAllDownloadIds(['already'], ['a', 'a', 'b']), ['already', 'a', 'b']);

  const downloads = [
    { id: 'movie', title: 'Movie', state: 'complete', localUri: 'file:///app/movie.mp4' },
    { id: 'episode', title: 'Episode', state: 'complete', localUri: 'file:///app/episode.mp4' },
    { id: 'partial', title: 'Partial', state: 'downloading', localUri: 'file:///app/partial.mp4' },
    { id: 'remote', title: 'Remote', state: 'complete', localUri: 'https://example.invalid/video.mp4' },
  ];
  assert.deepEqual(
    getSelectedDownloadItems(downloads, ['episode', 'missing', 'movie']).map((item) => item.id),
    ['movie', 'episode'],
    'selection should preserve the download list order and ignore stale IDs',
  );
  assert.equal(getCompletedLocalFileUri(downloads[2], 'android'), null);
  assert.equal(getCompletedLocalFileUri(downloads[0], 'web'), null);
  assert.deepEqual(getCompletedLocalFileUris(downloads, 'android'), [
    'file:///app/movie.mp4',
    'file:///app/episode.mp4',
  ]);
  assert.deepEqual(getCompletedLocalFileUris(downloads, 'ios'), []);
  assert.equal(buildExportFilename({
    state: 'complete',
    title: 'The Calm: Film',
    baseTitle: 'The Calm: Film',
    resolution: '1080',
    audioVariantKey: 'english',
    audioLabel: 'English',
    sourceKind: 'fallback',
    localUri: 'file:///app/original-title.mp4',
  }), 'The_Calm_Film_1080p_English_Audio_Backup.mp4');
  assert.equal(buildExportFilename({
    state: 'complete',
    title: 'Show S1 E2 · The Long Road · English · 720p',
    baseTitle: 'Show S1 E2 · The Long Road',
    seriesKey: 'show-1',
    seriesTitle: 'Show',
    season: 1,
    episode: 2,
    episodeTitle: 'The Long Road',
    resolution: '720p',
    audioVariantKey: 'auto',
    sourceKind: 'moviebox',
    localUri: 'file:///app/internal-name.mp4',
  }), 'Show_S01E02_The_Long_Road_720p_MovieBox.mp4');
  assert.equal(downloads[0].title, 'Movie', 'export naming must not alter the in-app download title');

  const screen = readFileSync(path.join(projectDir, 'components/DownloadsScreen.tsx'), 'utf8');
  const seriesScreen = readFileSync(path.join(projectDir, 'app/download-series.tsx'), 'utf8');
  const sheet = readFileSync(path.join(projectDir, 'components/DownloadSelectionSheet.tsx'), 'utf8');
  const itemSheet = readFileSync(path.join(projectDir, 'components/DownloadActionSheet.tsx'), 'utf8');
  const store = readFileSync(path.join(projectDir, 'lib/Downloads.tsx'), 'utf8');
  const exportHelper = readFileSync(path.join(projectDir, 'lib/downloadExport.ts'), 'utf8');
  const native = readFileSync(path.join(projectDir, 'modules/download-foreground/android/src/main/java/online/nabees/moviehub/MoviehubDownloadShareModule.kt'), 'utf8');
  const plugin = readFileSync(path.join(projectDir, 'plugins/withDownloadForegroundService.js'), 'utf8');
  const sharePaths = readFileSync(path.join(projectDir, 'modules/download-foreground/android/src/main/res/xml/moviehub_download_share_paths.xml'), 'utf8');

  assert.match(screen, /testID="downloads-toggle-selection"/);
  assert.match(screen, /testID="downloads-select-all"/);
  assert.match(screen, /testID=\{`select-download-\$\{item\.id\}`\}/);
  assert.match(seriesScreen, /testID="series-toggle-selection"/);
  assert.match(seriesScreen, /testID="series-select-all"/);
  assert.match(seriesScreen, /testID=\{`series-select-\$\{item\.id\}`\}/);
  assert.match(sheet, /incompleteCount/);
  assert.match(sheet, /cannot be exported or shared yet/);
  assert.match(sheet, /onExport: \(\) => void/);
  assert.match(sheet, /testID="bulk-export-downloads"/);
  assert.match(sheet, /testID="confirm-delete-selected-downloads"/);
  assert.match(sheet, /testID="keep-selected-downloads"/);
  assert.match(itemSheet, /testID="action-share-download"/);
  assert.match(exportHelper, /reservedExportUris\.has\(targetUri\)/);
  assert.match(exportHelper, /FS\.getInfoAsync\(targetUri\)/);
  assert.match(exportHelper, /addCollisionSuffix\(filename, suffix\)/);
  assert.match(store, /for\(const id of \[\.\.\.new Set\(ids\)\]\)/);
  assert.match(store, /failures\.push\(id\)/);
  assert.match(screen, /shareModule\.shareFiles/);
  assert.match(seriesScreen, /shareModule\.shareFiles/);
  assert.match(native, /Intent\.ACTION_SEND_MULTIPLE/);
  assert.match(native, /FileProvider\.getUriForFile/);
  assert.match(native, /FLAG_GRANT_READ_URI_PERMISSION/);
  assert.match(native, /canonicalFile/);
  assert.match(plugin, /MoviehubDownloadSharePackage/);
  assert.match(plugin, /moviehub\.downloadshare/);
  assert.match(plugin, /moviehub_download_share_paths\.xml/);
  assert.match(sharePaths, /<files-path/);

  console.log('Download selection checks passed: deliberate selection, export/share wiring, safe names and collisions, complete-file filtering, and confirmed deletion.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
