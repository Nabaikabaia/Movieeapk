import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import Module from 'node:module';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'moviehub-subtitle-tests-'));

function loadTypeScriptModule(filename, mocks = {}) {
  const source = readFileSync(path.join(projectDir, 'lib', filename), 'utf8');
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const outputPath = path.join(tempDir, filename.replace(/\.ts$/, '.js'));
  writeFileSync(outputPath, compiled);
  const originalLoad = Module._load;
  Module._load = function loadWithMocks(request, parent, isMain) {
    if (Object.hasOwn(mocks, request)) return mocks[request];
    return originalLoad.call(this, request, parent, isMain);
  };
  try {
    return createRequire(outputPath)(outputPath);
  } finally {
    Module._load = originalLoad;
  }
}

try {
  const {
    adjustSubtitleFontSize,
    adjustSubtitleOffset,
    clampSubtitleOffset,
    detectSubtitleFormat,
    findPreferredSubtitle,
    getSubtitleMediaKey,
    getSubtitleTimingTrackKey,
    getActiveCaption,
    parseCaptions,
    selectLocalSubtitles,
    selectNativeSubtitles,
    selectProviderSubtitles,
    selectSubtitlesOff,
    selectUrlSubtitles,
    SUBTITLE_COLORS,
    SUBTITLE_FONT_SIZE_MAX,
    SUBTITLE_FONT_SIZE_MIN,
    SUBTITLE_POSITIONS,
  } = loadTypeScriptModule('subtitles.ts');

  const sampleVideoPath = path.join(projectDir, 'qa-media', 'moviehub-qa-subtitle-sample.mp4');
  const sampleSubtitlePath = path.join(projectDir, 'qa-media', 'moviehub-qa-subtitle-sample.srt');
  const sampleVideoSize = readFileSync(sampleVideoPath).byteLength;
  assert.ok(sampleVideoSize > 0 && sampleVideoSize < 1024 * 1024, 'the QA video should exist and remain under 1 MB');
  const sampleCues = parseCaptions(readFileSync(sampleSubtitlePath, 'utf8'));
  assert.deepEqual(sampleCues, [
    { start: 1, end: 3, text: 'Caption one: white text at the bottom.' },
    { start: 4, end: 6, text: 'Caption two appears after a one-second gap.' },
    { start: 7, end: 9, text: 'Check size, contrast, and line wrapping.' },
    { start: 10, end: 12, text: 'End of subtitle QA sample.' },
  ], 'the QA SRT should preserve its documented cue timing');

  const srt = '\uFEFF1\r\n00:00:01,250 --> 00:00:03,500\r\n<b>Hello</b> &amp; welcome\r\n\r\n2\r\n00:00:04,000 --> 00:00:05,000\r\nSecond cue';
  assert.deepEqual(parseCaptions(srt), [
    { start: 1.25, end: 3.5, text: 'Hello & welcome' },
    { start: 4, end: 5, text: 'Second cue' },
  ], 'SRT should parse comma milliseconds, CRLF, cue numbering, markup, and entities');

  const vtt = 'WEBVTT - sample\r\n\r\nopening\r\n00:01.250 --> 00:03.500 align:start\r\n<v Speaker>Welcome &lt;viewers&gt;</v>\r\n\r\n00:04:00.000 --> 00:04:02.250\r\nEnd card';
  assert.deepEqual(parseCaptions(vtt), [
    { start: 1.25, end: 3.5, text: 'Welcome <viewers>' },
    { start: 240, end: 242.25, text: 'End card' },
  ], 'WebVTT should parse optional hours, cue identifiers/settings, and timestamp order');

  for (const emptyInput of ['', ' \n\t ', 'WEBVTT\n\n', '1\n00:00:01,000 --> 00:00:02,000\n']) {
    assert.deepEqual(parseCaptions(emptyInput), [], 'empty caption files should return no cues');
  }
  assert.deepEqual(parseCaptions([
    '00:00:xx,000 --> 00:00:02,000',
    'Invalid start',
    '',
    '00:00:03,000 --> 00:00:02,000',
    'Reversed cue',
    '',
    '00:60:03,000 --> 00:61:04,000',
    'Out-of-range timestamp',
    '',
    '00:00:04,000 --> 00:00:05,000',
    'Valid cue',
  ].join('\n')), [
    { start: 4, end: 5, text: 'Valid cue' },
  ], 'malformed timestamps and non-positive cue durations should be ignored');

  const cue = { start: 1, end: 3, text: 'Current caption' };
  const native = selectNativeSubtitles('native-en', 'English');
  assert.equal(native.source, 'native');
  assert.equal(getActiveCaption(native, [cue], 2, native), undefined, 'native tracks must not display imported caption data');

  let selected = selectProviderSubtitles('https://provider.example/en.vtt', 'English');
  assert.equal(selected.source, 'provider');
  assert.equal(getActiveCaption(selected, [cue], 2, selected), cue.text);
  assert.equal(getActiveCaption(selected, [cue], 0.5, selected, -0.5), cue.text, 'live provider captions should respond to earlier timing adjustments');
  const providerSelection = selected;

  selected = selectLocalSubtitles('00:00:01,000 --> 00:00:03,000\nLocal caption', 'captions.srt');
  assert.equal(selected.source, 'local');
  assert.equal(getActiveCaption(selected, [cue], 2, providerSelection), undefined, 'provider cues must disappear as soon as a local file is selected');
  assert.equal(getActiveCaption(selected, [cue], 2, selected), cue.text, 'local cues should display for their selected file');
  assert.equal(getActiveCaption(selected, [cue], 3.5, selected, 0.5), cue.text, 'saved and imported SRT/WebVTT captions should respond to later timing adjustments');
  const localSelection = selected;

  selected = selectUrlSubtitles('https://captions.example/movie.vtt', 'captions.example');
  assert.equal(selected.source, 'url');
  assert.equal(getActiveCaption(selected, [cue], 2, localSelection), undefined, 'local cues must disappear as soon as a URL is selected');
  assert.equal(getActiveCaption(selected, [cue], 2, selected), cue.text, 'URL cues should display after loading');
  assert.equal(getActiveCaption(selected, [cue], 0.5, selected, -0.5), cue.text, 'negative offsets should show captions earlier');
  assert.equal(getActiveCaption(selected, [cue], 3.5, selected, 0.5), cue.text, 'positive offsets should show captions later');
  assert.equal(getActiveCaption(selected, [cue], 2, localSelection, 1), undefined, 'timing changes must not reveal stale captions from a previous selection');

  selected = selectSubtitlesOff();
  assert.deepEqual(selected, { source: 'off' });
  assert.equal(getActiveCaption(selected, [cue], 2, localSelection), undefined, 'disabling captions must immediately hide any previously loaded cues');
  assert.equal(getActiveCaption(native, [cue], 2, selected), undefined, 'native selection must not inherit stale URL or file cues');

  assert.equal(SUBTITLE_FONT_SIZE_MIN, 12);
  assert.equal(SUBTITLE_FONT_SIZE_MAX, 28);
  assert.equal(adjustSubtitleFontSize(12, -1), 12, 'decreasing at the minimum must stay within the supported range');
  assert.equal(adjustSubtitleFontSize(28, 1), 28, 'increasing at the maximum must stay within the supported range');
  assert.equal(adjustSubtitleFontSize(17, -1), 16);
  assert.equal(adjustSubtitleFontSize(17, 1), 18);
  assert.equal(adjustSubtitleOffset(0, -1), -0.5);
  assert.equal(adjustSubtitleOffset(0, 1), 0.5);
  assert.equal(adjustSubtitleOffset(10, 1), 10, 'subtitle timing must stay within the positive bound');
  assert.equal(adjustSubtitleOffset(-10, -1), -10, 'subtitle timing must stay within the negative bound');
  assert.equal(adjustSubtitleOffset(Number.NaN, 1), 0.5, 'invalid timing values should recover from zero');
  assert.equal(clampSubtitleOffset(15), 10, 'loaded timing corrections should stay within the positive bound');
  assert.equal(clampSubtitleOffset(-15), -10, 'loaded timing corrections should stay within the negative bound');
  assert.equal(clampSubtitleOffset(Number.NaN), 0, 'invalid saved timing corrections should recover from zero');
  assert.equal(
    getSubtitleTimingTrackKey(selectProviderSubtitles('https://provider.example/en.vtt', 'English')),
    getSubtitleTimingTrackKey(selectLocalSubtitles('caption content', 'English')),
    'a downloaded language track should keep the same timing correction when played offline',
  );
  assert.notEqual(
    getSubtitleTimingTrackKey(selectProviderSubtitles('https://provider.example/fr.vtt', 'French')),
    getSubtitleTimingTrackKey(selectProviderSubtitles('https://provider.example/en.vtt', 'English')),
    'different subtitle languages should keep separate timing corrections',
  );
  const timingStorage = new Map();
  const asyncStorageMock = {
    getItem: async (key) => timingStorage.get(key) ?? null,
    setItem: async (key, value) => { timingStorage.set(key, value); },
    removeItem: async (key) => { timingStorage.delete(key); },
  };
  const subtitleTimingStore = loadTypeScriptModule('savedSubtitles.ts', {
    '@react-native-async-storage/async-storage': { __esModule: true, default: asyncStorageMock },
    'expo-file-system/legacy': {},
  });
  await subtitleTimingStore.saveSubtitleTimingOffset('movie:one', 'language:english', 12);
  await subtitleTimingStore.saveSubtitleTimingOffset('movie:one', 'language:french', -2.5);
  assert.equal(
    await subtitleTimingStore.getSubtitleTimingOffset('movie:one', 'language:english'),
    10,
    'the on-device store should clamp saved offsets to the supported range',
  );
  assert.equal(
    await subtitleTimingStore.getSubtitleTimingOffset('movie:one', 'language:french'),
    -2.5,
    'the on-device store should keep independent offsets for each track',
  );
  await subtitleTimingStore.removeSubtitleTimingOffset('movie:one', 'language:english');
  assert.equal(
    await subtitleTimingStore.getSubtitleTimingOffset('movie:one', 'language:english'),
    0,
    'reset should remove the saved correction',
  );
  assert.equal(
    await subtitleTimingStore.getSubtitleTimingOffset('movie:one', 'language:french'),
    -2.5,
    'resetting one track should preserve the other track correction',
  );
  assert.deepEqual(SUBTITLE_COLORS.map(({ value }) => value), ['#ffffff', '#ffe66d', '#8be9fd']);
  assert.deepEqual(SUBTITLE_POSITIONS, ['bottom', 'middle', 'top']);
  assert.equal(getSubtitleMediaKey('movie-42', 'movie', 0, 0), 'movie:movie-42');
  assert.equal(getSubtitleMediaKey('series-42', 'series', 2, 7), 'series:series-42:s2:e7');
  assert.equal(getSubtitleMediaKey('', 'movie', 0, 0, 'download-4'), 'download:download-4');
  assert.equal(findPreferredSubtitle([
    { language: 'French', code: 'fr' },
    { language: 'English', code: 'en' },
  ], 'en')?.language, 'English');
  assert.equal(findPreferredSubtitle([{ language: 'Portuguese (Brazil)', code: 'pt-BR' }], 'Portuguese')?.code, 'pt-BR');
  assert.equal(detectSubtitleFormat(srt, 'https://subtitles.invalid/file'), 'srt');
  assert.equal(detectSubtitleFormat(vtt, 'https://subtitles.invalid/file'), 'vtt');
  assert.equal(detectSubtitleFormat('not a caption file', 'https://subtitles.invalid/file.srt'), 'srt');
  assert.equal(detectSubtitleFormat('not a caption file', 'https://subtitles.invalid/file'), null);

  const playerSource = readFileSync(path.join(projectDir, 'app', 'player.tsx'), 'utf8');
  for (const helper of [
    'selectNativeSubtitles',
    'selectProviderSubtitles',
    'selectLocalSubtitles',
    'selectUrlSubtitles',
    'selectSubtitlesOff',
    'getActiveCaption',
    'adjustSubtitleOffset',
    'adjustSubtitleFontSize',
  ]) {
    assert.match(playerSource, new RegExp(`\\b${helper}\\(`), `player should use the tested ${helper} behavior`);
  }
  assert.match(playerSource, /SUBTITLE_COLORS\.map/);
  assert.match(playerSource, /SUBTITLE_POSITIONS\.map/);
  assert.match(playerSource, /testID="player-subtitles"/, 'the player should expose a direct subtitle control');
  assert.match(playerSource, /testID="subtitle-timing-earlier"/);
  assert.match(playerSource, /testID="subtitle-timing-later"/);
  assert.match(playerSource, /testID="subtitle-timing-reset"/);
  assert.match(playerSource, /getSubtitleTimingOffset\(subtitleMediaKey,\s*subtitleTimingTrackKey\)/, 'the selected title and subtitle track should restore their saved correction');
  assert.match(playerSource, /removeSubtitleTimingOffset\(subtitleMediaKey,\s*subtitleTimingTrackKey\)/, 'reset should remove the saved correction for only the selected track');
  assert.match(playerSource, /effectiveSubtitleOffsetSeconds,\s*\)/, 'caption timing should be updated during rendering without replacing the video');
  assert.match(playerSource, /testID={`save-subtitle-\$\{index\}`}/, 'provider tracks should be downloadable from the player');
  assert.match(playerSource, /testID={`saved-subtitle-\$\{file\.id\}`}/, 'saved tracks should remain selectable offline');
  assert.match(playerSource, /setPreferredSubtitleLanguage\(language\)/, 'subtitle language preference should persist for future downloads');
  assert.match(playerSource, /selectLocalSubtitles\(result\.content, result\.file\.language\)/, 'a downloaded subtitle should apply to the current playback without replacing the video');
  assert.match(playerSource, /getSavedSubtitleFiles\(subtitleMediaKey\)/, 'saved tracks should be loaded for the current movie or episode');
  assert.match(playerSource, /findPreferredSubtitle\(files,\s*preferences\.preferredSubtitleLanguage\)/, 'the saved preferred-language subtitle should be located during playback startup');
  assert.match(playerSource, /current\.source === 'off' \? selectLocalSubtitles\(content, preferred\.language\) : current/, 'saved preferred-language captions should auto-appear without overriding a manual choice');
  assert.match(playerSource, /setSubtitleSelection\(selectLocalSubtitles\(savedSubtitle\.content,\s*savedSubtitle\.file\.language\)\)/, 'a subtitle saved from the player should immediately render in the player');

  const savedSubtitleSource = readFileSync(path.join(projectDir, 'lib', 'savedSubtitles.ts'), 'utf8');
  assert.match(savedSubtitleSource, /MAX_SUBTITLE_BYTES\s*=\s*5\s*\*\s*1024\s*\*\s*1024/);
  assert.match(savedSubtitleSource, /parseCaptions\(content\)/, 'only valid SRT or WebVTT content should be saved');
  assert.match(savedSubtitleSource, /STORAGE_KEY/);
  assert.match(savedSubtitleSource, /getSubtitleTimingOffset/);
  assert.match(savedSubtitleSource, /saveSubtitleTimingOffset/);
  assert.match(savedSubtitleSource, /removeSubtitleTimingOffset/);
  assert.match(savedSubtitleSource, /clampSubtitleOffset/, 'saved timing values should remain bounded');
  assert.doesNotMatch(savedSubtitleSource, /sourceUrl:\s*input\.sourceUrl/, 'provider URLs should not be persisted in the saved subtitle index');
  const detailsSource = readFileSync(path.join(projectDir, 'app', 'movie.tsx'), 'utf8');
  assert.match(detailsSource, /savePreferredSubtitleForMedia/);
  assert.match(detailsSource, /preferences\.preferredSubtitleLanguage/);
  assert.match(detailsSource, /seriesKey:\s*String\(subject\.subjectId\)/, 'a directly downloaded episode should keep its series identity');
  assert.match(detailsSource, /episode:\s*sourceEpisode/, 'a directly downloaded episode should keep its episode number');
  assert.match(detailsSource, /baseTitle:\s*mediaTitle/, 'offline subtitle lookup should use the actual downloaded episode title');
  const seriesSource = readFileSync(path.join(projectDir, 'app', 'download-series.tsx'), 'utf8');
  assert.match(seriesSource, /preferences\.preferredSubtitleLanguage/);

  console.log('Subtitle checks passed: SRT/WebVTT parsing, offline association, provider downloads, timing adjustment, preferred-language matching, and in-place playback switching.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
