import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { existsSync, readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'moviehub-episode-tests-'));

function loadTypeScriptModule(filename) {
  const source = readFileSync(path.join(projectDir, 'lib', filename), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const outputPath = path.join(tempDir, filename.replace(/\.ts$/, '.js'));
  writeFileSync(outputPath, compiled);
  return createRequire(outputPath)(outputPath);
}

try {
  const { episodeBelongsToSeries, getEpisodeIdentity, groupEpisodesBySeries, sortEpisodesNumerically } =
    loadTypeScriptModule('downloadEpisodes.ts');
  const { findMatchingDownloadVariant, getDownloadAudioLabel, getDownloadAudioVariantKey } =
    loadTypeScriptModule('downloadVariants.ts');
  const { findNextDownloadedEpisode, isAutoplayEpisodeLoadFailure } = loadTypeScriptModule('nextDownloadedEpisode.ts');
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

  const currentEpisode = {
    seriesKey: 'catalog-42',
    seriesTitle: 'North Shore',
    season: 2,
    episode: 3,
    audioVariantKey: 'auto',
    resolution: '1080p',
  };
  const nextDownloaded = findNextDownloadedEpisode([
    episode('later-season', 'North Shore S3 E1 · New Start', {
      state: 'complete', seriesKey: 'catalog-42', seriesTitle: 'North Shore', season: 3, episode: 1,
    }),
    episode('next-partial', 'North Shore S2 E4 · The Crossing', {
      state: 'downloading', seriesKey: 'catalog-42', seriesTitle: 'North Shore', season: 2, episode: 4,
    }),
    episode('wrong-series', 'Other Show S2 E4 · The Crossing', {
      state: 'complete', seriesKey: 'catalog-99', seriesTitle: 'Other Show', season: 2, episode: 4,
    }),
    episode('next-dub', 'North Shore S2 E4 · The Crossing · French · 720p', {
      state: 'complete', seriesKey: 'catalog-42', seriesTitle: 'North Shore', season: 2, episode: 4,
      audioVariantKey: 'dub:fr', resolution: '720',
    }),
    episode('next-auto-720', 'North Shore S2 E4 · The Crossing · 720p', {
      state: 'complete', seriesKey: 'catalog-42', seriesTitle: 'North Shore', season: 2, episode: 4,
      audioVariantKey: 'auto', resolution: '720',
    }),
    episode('next-auto-1080', 'North Shore S2 E4 · The Crossing · 1080p', {
      state: 'complete', seriesKey: 'catalog-42', seriesTitle: 'North Shore', season: 2, episode: 4,
      audioVariantKey: 'auto', resolution: '1080',
    }),
  ], currentEpisode);
  assert.equal(nextDownloaded?.id, 'next-auto-1080',
    'autoplay should choose the next complete episode and preserve the current audio and resolution when possible');
  assert.equal(findNextDownloadedEpisode([
    episode('same-season-earlier', 'North Shore S2 E2 · Earlier', {
      state: 'complete', seriesKey: 'catalog-42', seriesTitle: 'North Shore', season: 2, episode: 2,
    }),
  ], currentEpisode), undefined, 'autoplay must not loop back to earlier episodes');
  assert.equal(findNextDownloadedEpisode([
    episode('partial-only', 'North Shore S2 E4 · The Crossing', {
      state: 'paused', seriesKey: 'catalog-42', seriesTitle: 'North Shore', season: 2, episode: 4,
    }),
  ], currentEpisode), undefined, 'autoplay must ignore episodes that are not fully downloaded');
  assert.equal(findNextDownloadedEpisode([
    episode('gap-later-season', 'North Shore S3 E1 · New Start', {
      state: 'complete', seriesKey: 'catalog-42', seriesTitle: 'North Shore', season: 3, episode: 1,
    }),
    episode('gap-next-partial', 'North Shore S2 E4 · The Crossing', {
      state: 'paused', seriesKey: 'catalog-42', seriesTitle: 'North Shore', season: 2, episode: 4,
    }),
  ], currentEpisode)?.id, 'gap-later-season',
  'autoplay should continue to the next fully downloaded episode even when the immediate episode is missing');
  const removedEpisodePath = path.join(tempDir, 'removed-autoplay-episode.mp4');
  writeFileSync(removedEpisodePath, 'video fixture');
  const removedEpisodeUri = pathToFileURL(removedEpisodePath).href;
  rmSync(removedEpisodePath);
  assert.equal(existsSync(removedEpisodePath), false, 'the autoplay failure fixture must be a removed local file');
  assert.equal(
    isAutoplayEpisodeLoadFailure(removedEpisodeUri, removedEpisodeUri, ''),
    true,
    'a player error for a removed autoplay target must enter the downloaded-episode recovery flow',
  );
  assert.equal(
    isAutoplayEpisodeLoadFailure(removedEpisodeUri, '', removedEpisodeUri),
    true,
    'retrying a still-unavailable autoplay target must keep the recovery flow active',
  );
  assert.equal(
    isAutoplayEpisodeLoadFailure('file:///another-episode.mp4', removedEpisodeUri, removedEpisodeUri),
    false,
    'an unrelated local file error must not be mislabeled as the autoplay target failure',
  );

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

  const movieVariant = {
    sourceSubjectId: 'movie-17',
    sourceDetailPath: '/movie/17',
    baseTitle: 'A Film',
    audioVariantKey: 'auto',
    audioLabel: 'Auto',
    resolution: '1080',
  };
  const savedMovie = episode('movie-1080', 'A Film · 1080p', {
    state: 'complete',
    ...movieVariant,
  });
  assert.equal(findMatchingDownloadVariant([savedMovie], { kind: 'movie', ...movieVariant }), savedMovie);
  assert.equal(
    findMatchingDownloadVariant([savedMovie], { kind: 'movie', ...movieVariant, resolution: '720p' }),
    undefined,
    'a saved resolution must not block a different resolution',
  );
  assert.equal(
    findMatchingDownloadVariant([savedMovie], { kind: 'movie', ...movieVariant, audioVariantKey: 'dub:fr', audioLabel: 'French' }),
    undefined,
    'a saved audio track must not block another audio track',
  );
  assert.equal(
    findMatchingDownloadVariant([savedMovie], { kind: 'movie', ...movieVariant, sourceSubjectId: 'movie-99' }),
    undefined,
    'a matching title must not make a different provider subject look downloaded',
  );
  assert.equal(
    findMatchingDownloadVariant([{ ...savedMovie, state: 'cancelled' }], { kind: 'movie', ...movieVariant }),
    undefined,
    'cancelled downloads must not block a retry',
  );
  const legacyMovie = episode('legacy-movie', 'A Film · Français · 720p', { state: 'complete' });
  assert.equal(
    findMatchingDownloadVariant([legacyMovie], {
      kind: 'movie',
      ...movieVariant,
      audioVariantKey: 'track:fr',
      audioLabel: 'Français',
      resolution: '720',
    }),
    legacyMovie,
    'legacy title suffixes must identify their saved audio and resolution when possible',
  );

  const seriesVariant = {
    sourceSubjectId: 'series-dub-fr',
    sourceDetailPath: '/series/dub-fr',
    seriesKey: 'catalog-42',
    seriesTitle: 'North Shore',
    season: 2,
    episode: 3,
    baseTitle: 'North Shore S2 E3 · The Crossing',
    audioVariantKey: 'dub:series-dub-fr',
    audioLabel: 'French',
    resolution: '1080',
  };
  const savedEpisode = episode('series-episode', `${seriesVariant.baseTitle} · French · 1080p`, {
    state: 'complete',
    ...seriesVariant,
  });
  assert.equal(
    findMatchingDownloadVariant([savedEpisode], { kind: 'episode', ...seriesVariant }),
    savedEpisode,
    'the exact episode, audio, and resolution must be recognized',
  );
  assert.equal(
    findMatchingDownloadVariant([savedEpisode], { kind: 'episode', ...seriesVariant, episode: 4 }),
    undefined,
    'a different episode must remain available',
  );
  assert.equal(
    findMatchingDownloadVariant([savedEpisode], { kind: 'episode', ...seriesVariant, resolution: '720' }),
    undefined,
    'an alternate resolution must remain available',
  );
  assert.equal(
    findMatchingDownloadVariant([savedEpisode], { kind: 'episode', ...seriesVariant, audioVariantKey: 'auto', audioLabel: 'Auto' }),
    undefined,
    'an alternate audio track must remain available',
  );
  const dubTrack = { id: 'dub:series-dub-fr', language: 'French', code: 'fr', label: 'French', kind: 'dub', sourceSubjectId: 'series-dub-fr' };
  assert.equal(getDownloadAudioVariantKey(dubTrack.id, [dubTrack]), 'dub:series-dub-fr');
  assert.equal(getDownloadAudioLabel(dubTrack.id, [dubTrack]), 'French');

  const routes = [];
  const action = createViewDownloadsAction((route) => routes.push(route));
  assert.equal(action.text, 'View Downloads');
  action.onPress();
  assert.deepEqual(routes, [{
    pathname: '/(tabs)/downloads',
    params: { tab: 'downloading' },
  }], 'the confirmation action must open the Downloading tab');

  const movieSource = readFileSync(path.join(projectDir, 'app', 'movie.tsx'), 'utf8');
  const seriesSource = readFileSync(path.join(projectDir, 'app', 'download-series.tsx'), 'utf8');
  const playerSource = readFileSync(path.join(projectDir, 'app', 'player.tsx'), 'utf8');
  const confirmationSource = readFileSync(path.join(projectDir, 'components', 'DownloadStartedSheet.tsx'), 'utf8');
  assert.match(movieSource, /<DownloadStartedSheet/,
    'movie and episode downloads should use the branded confirmation sheet');
  assert.match(seriesSource, /<DownloadStartedSheet/,
    'series downloads should use the same branded confirmation sheet');
  assert.match(playerSource, /<DownloadStartedSheet/,
    'downloads started from the player should use the branded confirmation sheet');
  assert.match(confirmationSource, /download-success-view-downloads/);
  assert.match(confirmationSource, /download-success-keep-browsing/);
  assert.doesNotMatch(movieSource, /Alert\.alert\(\s*['"]Download/i,
    'successful downloads should not use the native alert dialog');
  const downloadsSource = readFileSync(path.join(projectDir, 'components', 'DownloadsScreen.tsx'), 'utf8');
  assert.match(downloadsSource, /groupEpisodesBySeries\(visibleItems\)/, 'Downloads must use the tested series grouping');
  assert.match(downloadsSource, /detailPath\s*=\s*group\.items\.find/, 'series navigation must carry provider detail identity');
  assert.match(seriesSource, /episodeBelongsToSeries\(item, seriesKey, seriesTitle\)/, 'series details must use the tested series matching rule');
  assert.match(seriesSource, /sortEpisodesNumerically\(items\.filter/, 'series details must use the tested numeric ordering');
  assert.match(seriesSource, /testID="series-download-more"/, 'series folders must expose a Download more action');
  assert.match(seriesSource, /<PlaybackOptionsPanel/, 'series folders must reuse the live details picker');
  assert.match(seriesSource, /findMovies\(String\(seriesTitle \|\| ''\)/, 'legacy folders must resolve series details from the live provider');
  assert.match(seriesSource, /getStreams\(playbackSubject, season, episodeNumber\)/, 'series episode downloads must request live sources');
  assert.match(seriesSource, /normalizeDownloadResolution\(item\.quality\) === selectedResolution/, 'series episode downloads must use the selected resolution without fallback');
  const downloadsContextSource = readFileSync(path.join(projectDir, 'lib', 'Downloads.tsx'), 'utf8');
  assert.match(downloadsContextSource, /findMatchingDownloadVariant/, 'the download manager must reject exact duplicate variants');
  assert.match(downloadsContextSource, /metadata\.audioVariantKey/, 'download identity must persist audio selection');
  assert.match(downloadsContextSource, /metadata\.resolution/, 'download identity must persist selected resolution');
  const panelSource = readFileSync(path.join(projectDir, 'components', 'PlaybackOptionsPanel.tsx'), 'utf8');
  assert.match(panelSource, /alreadyDownloadedEpisodes/, 'saved exact episode variants must be displayed and disabled');
  assert.match(panelSource, /downloadAlreadyExists/, 'a saved exact movie variant must not be offered twice');
  assert.match(playerSource, /player\.addListener\('playToEnd'/,
    'the player should start the next downloaded series episode when playback finishes');
  assert.match(playerSource, /autoplayAfterLoadRef\.current\s*=\s*nextUrl/,
    'downloaded episode autoplay should wait for the replacement file to load');
  assert.match(playerSource, /event\.status\s*===\s*'readyToPlay'[\s\S]*?player\.play\(\)/,
    'downloaded episode autoplay should resume after the replacement file is ready');
  assert.match(playerSource, /findNextDownloadedEpisode\(context\.items, context\.current\)/,
    'player autoplay must select from completed downloads rather than requesting a new stream');
  assert.match(playerSource, /The next downloaded episode could not be opened/,
    'the player must explain when an autoplayed local episode cannot be opened');
  assert.match(playerSource, /Retry downloaded episode/,
    'the player must offer a retry for the failed downloaded episode');
  assert.match(playerSource, /testID="player-stop-autoplay"/,
    'the player must let viewers stop autoplay after a local episode failure');
  assert.match(playerSource, /setAutoplayNextDownloadedEpisode\(false\)/,
    'stopping autoplay after a local episode failure must save the preference as off');
  assert.match(playerSource, /autoplayCompletionRef\.current === context\.completionKey/,
    'an episode completion must be handled only once so failed transitions cannot loop');
  assert.match(playerSource, /enabled: preferences\.autoplayNextDownloadedEpisode\s*&&/,
    'the saved playback preference must gate downloaded episode autoplay immediately');
  assert.match(playerSource, /findPreferredSubtitle\(files, preferences\.preferredSubtitleLanguage\)/,
    'the next downloaded episode should automatically load its saved preferred-language subtitle');
  assert.match(movieSource, /seriesKey:\s*isSeries\s*\?\s*String\(subject\.subjectId\)/,
    'streaming episodes must carry stable series identity for matching downloaded episodes');

  console.log('Download checks passed: episode grouping, exact variant matching, next-download autoplay selection, and series-folder picker wiring.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
