import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'moviehub-download-variant-labels-'));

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
  const { getDownloadVariantLabels } = loadTypeScriptModule('downloadVariants.ts');
  const base = { id: 'saved', title: 'Saved title', uri: 'file:///saved.mp4', sourceUrl: 'https://example.com/saved.mp4', bytes: 10, total: 10, state: 'complete' };

  assert.deepEqual(
    getDownloadVariantLabels({ ...base, audioLabel: 'Auto', resolution: '1080' }),
    ['Audio · Auto', '1080p'],
    'saved movies must show known audio and resolution',
  );
  assert.deepEqual(
    getDownloadVariantLabels({ ...base, seriesKey: 'series-1', season: 2, episode: 3, audioLabel: 'French', resolution: '720p' }),
    ['Audio · French', '720p'],
    'saved series episodes must show known audio and resolution',
  );
  assert.deepEqual(
    getDownloadVariantLabels(base),
    [],
    'older saves without variant metadata must not receive guessed labels',
  );
  assert.deepEqual(
    getDownloadVariantLabels({ ...base, audioLabel: 'French' }),
    ['Audio · French'],
    'known audio must remain visible when resolution metadata is absent',
  );
  assert.deepEqual(
    getDownloadVariantLabels({ ...base, audioLabel: 'Selected audio' }),
    [],
    'a generic unknown-audio placeholder must not be presented as the saved choice',
  );

  const downloadsSource = readFileSync(path.join(projectDir, 'components', 'DownloadsScreen.tsx'), 'utf8');
  assert.match(downloadsSource, /item\.state === 'complete' \? getDownloadVariantLabels\(item\) : \[\]/, 'movie and episode cards must show labels only after completion');
  assert.match(downloadsSource, /download-variant-badges-\$\{item\.id\}/, 'saved cards must render their metadata badges');

  const seriesSource = readFileSync(path.join(projectDir, 'app', 'download-series.tsx'), 'utf8');
  assert.match(seriesSource, /item\.state === 'complete' \? getDownloadVariantLabels\(item\) : \[\]/, 'series rows must show labels only after completion');
  assert.match(seriesSource, /series-variant-badges-\$\{item\.id\}/, 'series rows must render their metadata badges');

  console.log('Download variant label checks passed: movie, series episode, legacy save, and partial metadata.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
