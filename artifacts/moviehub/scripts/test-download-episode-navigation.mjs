import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'moviehub-episode-tests-'));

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
  const { episodeBelongsToSeries, getEpisodeIdentity, groupEpisodesBySeries, sortEpisodesNumerically } =
    loadTypeScriptModule('downloadEpisodes.ts');
  const { createViewDownloadsAction } = loadTypeScriptModule('downloadNavigation.ts');

  const episode = (id, title, metadata = {}) => ({
    id,
    title,
    uri: `file:///${id}.mp4`,
    sourceUrl: `https://example.com/${id}.mp4`,
    bytes: 0,
    total: 0,
    state: 'downloading',
    ...metadata,
  });

  const outOfOrder = [
    episode('s10e2', 'North Shore S10 E2 · The Return'),
    episode('s2e10', 'North Shore S2 E10 · The Storm'),
    episode('s2e2', 'North Shore S2 E2 · The Crossing'),
    episode('s1e9', 'North Shore S1 E9 · The Signal'),
  ];
  assert.deepEqual(
    sortEpisodesNumerically(outOfOrder).map((item) => item.id),
    ['s1e9', 's2e2', 's2e10', 's10e2'],
    'seasons and episodes must sort numerically, not lexicographically',
  );

  const explicit = episode('explicit-1', 'Ignored display title', {
    seriesKey: 'catalog-42',
    seriesTitle: 'North Shore',
    season: 2,
    episode: 3,
    episodeTitle: 'The Crossing',
  });
  const legacyOne = episode('legacy-1', 'North Shore S1 E2 · Old Harbor');
  const legacyTwo = episode('legacy-2', 'North Shore S1 E1 · First Light');
  assert.deepEqual(getEpisodeIdentity(explicit), {
    seriesKey: 'catalog-42',
    seriesTitle: 'North Shore',
    season: 2,
    episode: 3,
    episodeTitle: 'The Crossing',
  });
  assert.deepEqual(getEpisodeIdentity(legacyOne), {
    seriesKey: 'legacy:north shore',
    seriesTitle: 'North Shore',
    season: 1,
    episode: 2,
    episodeTitle: 'Old Harbor',
  });
  const grouped = groupEpisodesBySeries([explicit, legacyOne, legacyTwo, episode('film', 'A feature film')]);
  assert.deepEqual(
    grouped.groups.map((group) => [group.key, group.title, group.items.map((item) => item.id)]),
    [
      ['catalog-42', 'North Shore', ['explicit-1']],
      ['legacy:north shore', 'North Shore', ['legacy-1', 'legacy-2']],
    ],
    'explicit metadata and legacy title metadata must each group under the expected series identity',
  );
  assert.deepEqual(grouped.movies.map((item) => item.id), ['film']);

  const sameTitleDifferentSeries = episode('explicit-2', 'Another ignored title', {
    seriesKey: 'catalog-99',
    seriesTitle: 'North Shore',
    season: 1,
    episode: 1,
    episodeTitle: 'A Different Beginning',
  });
  assert.equal(
    episodeBelongsToSeries(explicit, 'catalog-42', 'North Shore'),
    true,
    'an explicitly identified episode must remain in its own series',
  );
  assert.equal(
    episodeBelongsToSeries(sameTitleDifferentSeries, 'catalog-42', 'North Shore'),
    false,
    'a different explicit series must not match by display title',
  );
  assert.equal(
    episodeBelongsToSeries(legacyOne, 'catalog-42', 'North Shore'),
    true,
    'legacy title-only episodes must remain available to a matching identified series',
  );
  assert.equal(
    episodeBelongsToSeries(explicit, 'legacy:north shore', 'North Shore'),
    false,
    'a legacy title group must not absorb an explicitly identified same-title series',
  );
  assert.equal(
    episodeBelongsToSeries(legacyTwo, 'legacy:north shore', 'North Shore'),
    true,
    'legacy title-only episodes must remain in their own title-based group',
  );

  const routes = [];
  const action = createViewDownloadsAction((route) => routes.push(route));
  assert.equal(action.text, 'View Downloads');
  action.onPress();
  assert.deepEqual(routes, [{
    pathname: '/(tabs)/downloads',
    params: { tab: 'downloading' },
  }], 'the confirmation action must open the Downloading tab');

  const movieSource = readFileSync(path.join(projectDir, 'app', 'movie.tsx'), 'utf8');
  assert.equal(
    (movieSource.match(/createViewDownloadsAction\(\(route\) => router\.push\(route as never\)\)/g) || []).length,
    2,
    'both single-title and episode download confirmations must use the tested Downloads action',
  );
  const downloadsSource = readFileSync(path.join(projectDir, 'components', 'DownloadsScreen.tsx'), 'utf8');
  assert.match(downloadsSource, /groupEpisodesBySeries\(visibleItems\)/, 'Downloads must use the tested series grouping');
  const seriesSource = readFileSync(path.join(projectDir, 'app', 'download-series.tsx'), 'utf8');
  assert.match(seriesSource, /episodeBelongsToSeries\(item, seriesKey, seriesTitle\)/, 'series details must use the tested series matching rule');
  assert.match(seriesSource, /sortEpisodesNumerically\(items\.filter/, 'series details must use the tested numeric ordering');

  console.log('Episode and Downloads checks passed: numeric ordering, explicit and legacy grouping, and movie/episode confirmation navigation.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
