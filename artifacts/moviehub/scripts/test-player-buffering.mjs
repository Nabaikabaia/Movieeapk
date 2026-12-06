import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'moviehub-player-buffering-'));

try {
  const source = readFileSync(path.join(projectDir, 'lib', 'playerBuffering.ts'), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const outputPath = path.join(tempDir, 'playerBuffering.cjs');
  writeFileSync(outputPath, compiled);
  const { shouldShowBufferingIndicator } = createRequire(outputPath)(outputPath);
  const loading = {
    url: 'file:///movie.mp4',
    status: 'loading',
    failure: '',
    playing: false,
    currentTime: 0,
    duration: 0,
  };

  assert.equal(shouldShowBufferingIndicator(loading), true, 'an uninitialized player should show its loading indicator');
  assert.equal(shouldShowBufferingIndicator({ ...loading, duration: 12 }), false,
    'the loading overlay should clear once media metadata is available');
  assert.equal(shouldShowBufferingIndicator({ ...loading, currentTime: 1 }), false,
    'the loading overlay should clear once playback has advanced');
  assert.equal(shouldShowBufferingIndicator({ ...loading, playing: true }), false,
    'active playback should never be covered by the loading overlay');
  assert.equal(shouldShowBufferingIndicator({ ...loading, status: 'readyToPlay' }), false);
  assert.equal(shouldShowBufferingIndicator({ ...loading, status: 'error' }), false);
  assert.equal(shouldShowBufferingIndicator({ ...loading, url: '' }), false);
  assert.equal(shouldShowBufferingIndicator({ ...loading, failure: 'No stream available' }), false);

  const playerSource = readFileSync(path.join(projectDir, 'app', 'player.tsx'), 'utf8');
  assert.match(playerSource, /shouldShowBufferingIndicator\(\{[\s\S]*?duration,[\s\S]*?\}\)/,
    'the player should gate its loading overlay on actual playback readiness');
  console.log('Player buffering checks passed: loading, metadata-ready, started playback, failure, and missing-source states.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
