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
    isSubtitleSeekTimeUpdateCurrent,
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
  const sampleSubtitleText = readFileSync(sampleSubtitlePath, 'utf8');
  const sampleCues = parseCaptions(sampleSubtitleText);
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
  assert.equal(getActiveCaption(selected, [cue], 3.499, selected, 0.5), cue.text, 'saved and imported SRT/WebVTT captions should respond to later timing adjustments');
  const localSelection = selected;
  const boundaryCues = [
    { start: 10, end: 12, text: 'First boundary cue' },
    { start: 12, end: 13, text: 'Adjacent boundary cue' },
    { start: 14, end: 16, text: 'Cue after real gap' },
  ];
  for (const offsetSeconds of [0.5, -0.5]) {
    const playbackTimeForCaptionTime = (captionTime) => captionTime + offsetSeconds;
    const atCaptionTime = (captionTime) => getActiveCaption(
      localSelection,
      boundaryCues,
      playbackTimeForCaptionTime(captionTime),
      localSelection,
      offsetSeconds,
    );

    assert.equal(atCaptionTime(9.999), undefined, `offset ${offsetSeconds}: no caption should appear immediately before the first cue`);
    assert.equal(atCaptionTime(10), 'First boundary cue', `offset ${offsetSeconds}: the first cue should appear at its start`);
    assert.equal(atCaptionTime(10.001), 'First boundary cue', `offset ${offsetSeconds}: the first cue should remain just after its start`);
    assert.equal(atCaptionTime(11.999), 'First boundary cue', `offset ${offsetSeconds}: the first cue should remain just before its end`);
    assert.equal(atCaptionTime(12), 'Adjacent boundary cue', `offset ${offsetSeconds}: the next cue should replace it exactly at a shared boundary`);
    assert.equal(atCaptionTime(12.001), 'Adjacent boundary cue', `offset ${offsetSeconds}: the next cue should remain just after its start`);
    assert.equal(atCaptionTime(12.999), 'Adjacent boundary cue', `offset ${offsetSeconds}: the adjacent cue should remain just before its end`);
    assert.equal(atCaptionTime(13), undefined, `offset ${offsetSeconds}: no caption should remain at the start of a real gap`);
    assert.equal(atCaptionTime(13.999), undefined, `offset ${offsetSeconds}: no caption should appear inside the real gap`);
    assert.equal(atCaptionTime(14), 'Cue after real gap', `offset ${offsetSeconds}: the cue after the gap should appear at its start`);
    assert.equal(atCaptionTime(14.001), 'Cue after real gap', `offset ${offsetSeconds}: the cue after the gap should remain just after its start`);
    assert.equal(atCaptionTime(15.999), 'Cue after real gap', `offset ${offsetSeconds}: the final cue should remain just before its end`);
    assert.equal(atCaptionTime(16), undefined, `offset ${offsetSeconds}: the final cue should disappear exactly at its end`);
  }

  const positiveOffset = 0.5;
  let boundarySeekTime = 11.5;
  assert.equal(
    getActiveCaption(localSelection, boundaryCues, boundarySeekTime, localSelection, positiveOffset),
    'First boundary cue',
    'a caption should be visible before seeking across the gap',
  );
  boundarySeekTime = 13.5;
  assert.equal(
    getActiveCaption(localSelection, boundaryCues, boundarySeekTime, localSelection, positiveOffset),
    undefined,
    'seeking into a real gap must immediately clear the previous cue with a positive correction',
  );
  assert.equal(
    isSubtitleSeekTimeUpdateCurrent(boundarySeekTime, 11.5),
    false,
    'a late pre-seek update must not restore the cue from before the gap',
  );
  boundarySeekTime = 14.5;
  assert.equal(
    getActiveCaption(localSelection, boundaryCues, boundarySeekTime, localSelection, positiveOffset),
    'Cue after real gap',
    'seeking across a gap to the next cue must show that cue with a positive correction',
  );

  const negativeOffset = -0.5;
  boundarySeekTime = 12.5;
  assert.equal(
    getActiveCaption(localSelection, boundaryCues, boundarySeekTime, localSelection, negativeOffset),
    undefined,
    'seeking backward into a real gap must not retain a later cue with a negative correction',
  );
  assert.equal(
    isSubtitleSeekTimeUpdateCurrent(boundarySeekTime, 14.5),
    false,
    'a late update from after the gap must not restore the later cue after seeking backward',
  );
  boundarySeekTime = 11.5;
  assert.equal(
    getActiveCaption(localSelection, boundaryCues, boundarySeekTime, localSelection, negativeOffset),
    'Adjacent boundary cue',
    'seeking backward across the gap must show the cue active at the corrected time',
  );

  const seekCues = [
    { start: 9, end: 12, text: 'Backward seek cue' },
    { start: 19, end: 22, text: 'Forward seek cue' },
    { start: 29, end: 32, text: 'Final rapid-seek cue' },
  ];
  const seekOffsetSeconds = 0.5;
  let playbackTime = 20.5;
  let pendingSeekTime = null;
  assert.equal(
    getActiveCaption(localSelection, seekCues, playbackTime, localSelection, seekOffsetSeconds),
    'Forward seek cue',
    'the starting caption should use the active nonzero correction',
  );

  pendingSeekTime = 10.5;
  playbackTime = pendingSeekTime;
  assert.equal(
    getActiveCaption(localSelection, seekCues, playbackTime, localSelection, seekOffsetSeconds),
    'Backward seek cue',
    'a backward seek should immediately show the cue at corrected playback time',
  );
  assert.equal(
    isSubtitleSeekTimeUpdateCurrent(pendingSeekTime, 20.5),
    false,
    'a late pre-seek update must not restore the old caption after seeking backward',
  );
  assert.equal(isSubtitleSeekTimeUpdateCurrent(pendingSeekTime, 10.7), true);
  pendingSeekTime = null;
  playbackTime = 11;
  assert.equal(
    getActiveCaption(localSelection, seekCues, playbackTime, localSelection, seekOffsetSeconds),
    'Backward seek cue',
    'the backward-seek caption should stay aligned as playback continues',
  );

  pendingSeekTime = 20.5;
  playbackTime = pendingSeekTime;
  assert.equal(
    getActiveCaption(localSelection, seekCues, playbackTime, localSelection, seekOffsetSeconds),
    'Forward seek cue',
    'a forward seek should immediately show the cue at corrected playback time',
  );
  assert.equal(
    isSubtitleSeekTimeUpdateCurrent(pendingSeekTime, 11),
    false,
    'a late pre-seek update must not restore the old caption after seeking forward',
  );
  assert.equal(isSubtitleSeekTimeUpdateCurrent(pendingSeekTime, 20.8), true);
  pendingSeekTime = null;
  playbackTime = 21;
  assert.equal(
    getActiveCaption(localSelection, seekCues, playbackTime, localSelection, seekOffsetSeconds),
    'Forward seek cue',
    'the forward-seek caption should stay aligned as playback continues',
  );
  assert.equal(seekOffsetSeconds, 0.5, 'seeking must not change the active caption correction');
  assert.equal(isSubtitleSeekTimeUpdateCurrent(null, 11), true, 'ordinary playback updates should be accepted after a seek settles');

  pendingSeekTime = 20.5;
  playbackTime = 10.5;
  pendingSeekTime = 10.5;
  playbackTime = 20.5;
  pendingSeekTime = 20.5;
  playbackTime = 30.5;
  pendingSeekTime = 30.5;
  assert.equal(
    getActiveCaption(localSelection, seekCues, playbackTime, localSelection, seekOffsetSeconds),
    'Final rapid-seek cue',
    'several backward and forward seeks before a time update should leave captions at the final requested position',
  );

  for (const lateSeekTime of [10.5, 20.5]) {
    assert.equal(
      isSubtitleSeekTimeUpdateCurrent(pendingSeekTime, lateSeekTime),
      false,
      'late updates from earlier rapid seeks must not replace the final seek position',
    );
  }
  assert.equal(
    isSubtitleSeekTimeUpdateCurrent(pendingSeekTime, 30.7),
    true,
    'playback updates near the final rapid-seek position should continue to be accepted',
  );
  if (isSubtitleSeekTimeUpdateCurrent(pendingSeekTime, 30.7)) pendingSeekTime = 30.7;
  playbackTime = 30.7;
  assert.equal(
    getActiveCaption(localSelection, seekCues, playbackTime, localSelection, seekOffsetSeconds),
    'Final rapid-seek cue',
    'caption synchronization should continue as playback advances after rapid seeking',
  );
  assert.equal(seekOffsetSeconds, 0.5, 'rapid seeking must preserve the active caption correction');
  assert.equal(pendingSeekTime, 30.7, 'accepted playback updates should keep the stale-update guard anchored to current playback');

  selected = selectUrlSubtitles('https://captions.example/movie.vtt', 'captions.example');
  assert.equal(selected.source, 'url');
  assert.equal(getActiveCaption(selected, [cue], 2, localSelection), undefined, 'local cues must disappear as soon as a URL is selected');
  assert.equal(getActiveCaption(selected, [cue], 2, selected), cue.text, 'URL cues should display after loading');
  assert.equal(getActiveCaption(selected, [cue], 0.5, selected, -0.5), cue.text, 'negative offsets should show captions earlier');
  assert.equal(getActiveCaption(selected, [cue], 3.499, selected, 0.5), cue.text, 'positive offsets should show captions later');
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
  const savedSubtitleFiles = new Map();
  const asyncStorageMock = {
    getItem: async (key) => timingStorage.get(key) ?? null,
    setItem: async (key, value) => { timingStorage.set(key, value); },
    removeItem: async (key) => { timingStorage.delete(key); },
  };
  const subtitleFileSystemMock = {
    documentDirectory: 'file:///moviehub/',
    makeDirectoryAsync: async () => {},
    getInfoAsync: async () => ({ exists: true }),
    writeAsStringAsync: async (uri, content) => { savedSubtitleFiles.set(uri, content); },
    readAsStringAsync: async (uri) => {
      if (!savedSubtitleFiles.has(uri)) throw new Error('Saved subtitle file not found');
      return savedSubtitleFiles.get(uri);
    },
    deleteAsync: async (uri) => { savedSubtitleFiles.delete(uri); },
  };
  const subtitleTimingStore = loadTypeScriptModule('savedSubtitles.ts', {
    '@react-native-async-storage/async-storage': { __esModule: true, default: asyncStorageMock },
    'expo-file-system/legacy': subtitleFileSystemMock,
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

  const offlineMediaKey = 'movie:offline-qa';
  const offlineProviderSelection = selectProviderSubtitles('https://provider.example/offline-qa-en.srt', 'English');
  const offlineTrackKey = getSubtitleTimingTrackKey(offlineProviderSelection);
  await subtitleTimingStore.saveSubtitleTimingOffset(offlineMediaKey, offlineTrackKey, 0.5);
  const originalFetch = globalThis.fetch;
  let providerFetches = 0;
  let offlineFetches = 0;
  try {
    globalThis.fetch = async () => {
      providerFetches += 1;
      return {
        ok: true,
        headers: { get: () => String(Buffer.byteLength(sampleSubtitleText)) },
        text: async () => sampleSubtitleText,
      };
    };
    const savedOfflineSubtitle = await subtitleTimingStore.saveProviderSubtitle({
      mediaKey: offlineMediaKey,
      mediaTitle: 'Offline QA video',
      language: 'English',
      code: 'en',
      sourceUrl: offlineProviderSelection.url,
    });
    assert.equal(providerFetches, 1, 'saving captions should fetch the provider file before going offline');
    assert.equal(savedOfflineSubtitle.content, sampleSubtitleText);
    assert.match(savedOfflineSubtitle.file.localUri, /\.srt$/, 'saved provider captions should be stored as a local SRT file');

    globalThis.fetch = async () => {
      offlineFetches += 1;
      throw new Error('Network is unavailable');
    };
    const savedFiles = await subtitleTimingStore.getSavedSubtitleFiles(offlineMediaKey);
    assert.equal(savedFiles.length, 1, 'the saved subtitle index should remain available offline');
    const restoredText = await subtitleTimingStore.readSavedSubtitleText(savedFiles[0]);
    const restoredSelection = selectLocalSubtitles(restoredText, savedFiles[0].language);
    const restoredCues = parseCaptions(restoredText);
    const restartedTimingStore = loadTypeScriptModule('savedSubtitles.ts', {
      '@react-native-async-storage/async-storage': { __esModule: true, default: asyncStorageMock },
      'expo-file-system/legacy': subtitleFileSystemMock,
    });
    const restoredOffset = await restartedTimingStore.getSubtitleTimingOffset(
      offlineMediaKey,
      getSubtitleTimingTrackKey(restoredSelection),
    );
    assert.equal(restoredOffset, 0.5, 'the selected correction should restore for the saved offline language track');
    assert.equal(
      getSubtitleTimingTrackKey(restoredSelection),
      offlineTrackKey,
      'the offline file should retain the same timing identity as its provider track',
    );

    const captionAt = (time) => getActiveCaption(restoredSelection, restoredCues, time, restoredSelection, restoredOffset);
    assert.equal(captionAt(4.5), 'Caption two appears after a one-second gap.', 'offline playback should start with the selected correction applied');
    let pendingOfflineSeek = 4.5;
    let offlinePlaybackTime = 1.5;
    pendingOfflineSeek = offlinePlaybackTime;
    assert.equal(captionAt(offlinePlaybackTime), 'Caption one: white text at the bottom.', 'backward seeking offline should show the cue at the corrected position');
    assert.equal(
      isSubtitleSeekTimeUpdateCurrent(pendingOfflineSeek, 4.5),
      false,
      'a stale pre-seek time update must not restore an old offline caption',
    );
    offlinePlaybackTime = 7.5;
    pendingOfflineSeek = offlinePlaybackTime;
    assert.equal(captionAt(offlinePlaybackTime), 'Check size, contrast, and line wrapping.', 'forward seeking offline should show the cue at the corrected position');
    assert.equal(
      isSubtitleSeekTimeUpdateCurrent(pendingOfflineSeek, 1.5),
      false,
      'a stale backward-seek update must not replace the final forward-seek caption',
    );
    assert.equal(restoredOffset, 0.5, 'backward and forward seeks must leave the saved correction unchanged');
    assert.equal(offlineFetches, 0, 'loading and seeking saved captions must not request network data');
  } finally {
    globalThis.fetch = originalFetch;
  }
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
    'selectLocalSubtitles',
    'selectUrlSubtitles',
    'selectSubtitlesOff',
    'getActiveCaption',
    'isSubtitleSeekTimeUpdateCurrent',
    'adjustSubtitleOffset',
    'adjustSubtitleFontSize',
  ]) {
    assert.match(playerSource, new RegExp(`\\b${helper}\\(`), `player should use the tested ${helper} behavior`);
  }
  const seekHandler = playerSource.match(/const seekToTime = \(targetTime: number\) => \{([\s\S]*?)\n  \};/)?.[1];
  assert.ok(seekHandler, 'the player should centralize all seek updates');
  assert.match(seekHandler, /currentTimeRef\.current = boundedTime/);
  assert.match(seekHandler, /setCurrentTime\(boundedTime\)/, 'the visible caption time should update immediately after a seek');
  assert.match(seekHandler, /activePlayer\.currentTime = boundedTime/);
  assert.doesNotMatch(
    seekHandler,
    /activePlayer\.(?:pause|play)|setSubtitleOffsetSeconds/,
    'seeking must not pause playback or change the active caption correction',
  );
  assert.match(playerSource, /isSubtitleSeekTimeUpdateCurrent\(pendingSeekTime,\s*event\.currentTime\)/);
  const timeUpdateHandler = playerSource.match(/const timeSub = player\.addListener\('timeUpdate', \(event\) => \{([\s\S]*?)\n    \}\);/)?.[1];
  assert.ok(timeUpdateHandler, 'the player should handle playback time updates');
  assert.match(
    timeUpdateHandler,
    /if \(pendingSeekTime !== null\)\s*\{\s*pendingSeekTimeRef\.current = event\.currentTime;\s*\}/,
    'accepted updates should keep the seek guard aligned with ongoing playback',
  );
  assert.doesNotMatch(
    timeUpdateHandler,
    /pendingSeekTimeRef\.current = null|clearTimeout\(pendingSeekTimer\.current\)/,
    'the first matching update must not disable protection from later stale seek updates',
  );
  assert.match(playerSource, /seekToTime\(currentTimeRef\.current - 10\)/, 'backward skip controls should use synchronized seek state');
  assert.match(playerSource, /seekToTime\(currentTimeRef\.current \+ 10\)/, 'forward skip controls should use synchronized seek state');
  assert.match(playerSource, /onPanResponderRelease: \(\) => \{[\s\S]*?seekToTime\(scrubTimeRef\.current\)/);
  assert.match(playerSource, /const timeSub = player\.addListener\('timeUpdate',/);
  assert.match(playerSource, /const playSub = player\.addListener\('playingChange', \(event\) => \{\s*setPlaying\(event\.isPlaying\)/);
  assert.match(playerSource, /SUBTITLE_COLORS\.map/);
  assert.match(playerSource, /SUBTITLE_POSITIONS\.map/);
  assert.match(playerSource, /testID="player-subtitles"/, 'the player should expose a direct subtitle control');
  assert.match(playerSource, /testID="subtitle-timing-earlier"/);
  assert.match(playerSource, /testID="subtitle-timing-later"/);
  assert.match(playerSource, /testID="subtitle-timing-reset"/);
  assert.match(
    playerSource,
    /const subtitleTimingDescription = effectiveSubtitleOffsetSeconds === 0\s*\? 'captions are in sync'\s*:\s*`captions appear \$\{Math\.abs\(effectiveSubtitleOffsetSeconds\)\} seconds \$\{effectiveSubtitleOffsetSeconds > 0 \? 'later' : 'earlier'\}`/,
    'the active correction should be spoken as in sync, earlier, or later',
  );
  assert.match(
    playerSource,
    /accessibilityLabel=\{`Current caption timing correction: \$\{subtitleTimingDescription\}\. Select a timing button to adjust it\.`\}\s*accessibilityLiveRegion="polite"/,
    'the current correction should be announced politely as it changes',
  );
  assert.match(
    playerSource,
    /accessibilityLabel="Show captions earlier"\s*accessibilityHint="Moves captions 0\.5 seconds earlier without interrupting or seeking the video\."\s*accessibilityValue=\{\{ text: `Current correction: \$\{subtitleTimingDescription\}` \}\}/,
    'the earlier button should explain its direction, step, and current correction',
  );
  assert.match(
    playerSource,
    /accessibilityLabel="Show captions later"\s*accessibilityHint="Moves captions 0\.5 seconds later without interrupting or seeking the video\."\s*accessibilityValue=\{\{ text: `Current correction: \$\{subtitleTimingDescription\}` \}\}/,
    'the later button should explain its direction, step, and current correction',
  );
  assert.match(
    playerSource,
    /accessibilityLabel="Reset caption timing to zero"\s*accessibilityHint="Clears the correction without interrupting or seeking the video\."\s*accessibilityValue=\{\{ text: `Current correction: \$\{subtitleTimingDescription\}` \}\}/,
    'reset should clearly announce its action and current correction',
  );
  assert.match(
    playerSource,
    /const canAdjustSubtitleOffset = subtitleTimingLoaded && \(subtitleSelection\.source === 'local'\s*\|\|\s*subtitleSelection\.source === 'provider'\s*\|\|\s*subtitleSelection\.source === 'url'\)/,
    'embedded native tracks must not enable caption timing controls',
  );
  assert.equal(
    (playerSource.match(/disabled=\{!canAdjustSubtitleOffset\}/g) || []).length,
    2,
    'earlier and later controls should follow the timing eligibility guard',
  );
  assert.match(
    playerSource,
    /disabled=\{!canAdjustSubtitleOffset \|\| effectiveSubtitleOffsetSeconds === 0\}/,
    'reset should be unavailable for ineligible tracks and when there is no correction',
  );
  const timingHandlers = [
    playerSource.match(/const changeSubtitleOffset = \(change: number\) => \{([\s\S]*?)\n  \};/)?.[1],
    playerSource.match(/const resetSubtitleOffset = \(\) => \{([\s\S]*?)\n  \};/)?.[1],
  ];
  for (const handler of timingHandlers) {
    assert.ok(handler, 'caption timing action should remain present');
    assert.match(handler, /if \(!canAdjustSubtitleOffset\) return/);
    assert.doesNotMatch(
      handler,
      /player\.(?:pause|play|replace|currentTime)/,
      'caption timing actions must not interrupt or seek video playback',
    );
  }
  assert.match(playerSource, /getSubtitleTimingOffset\(subtitleMediaKey,\s*subtitleTimingTrackKey\)/, 'the selected title and subtitle track should restore their saved correction');
  assert.match(playerSource, /removeSubtitleTimingOffset\(subtitleMediaKey,\s*subtitleTimingTrackKey\)/, 'reset should remove the saved correction for only the selected track');
  assert.match(playerSource, /effectiveSubtitleOffsetSeconds,\s*\)/, 'caption timing should be updated during rendering without replacing the video');
  assert.match(playerSource, /testID={`save-subtitle-\$\{index\}`}/, 'provider tracks should be downloadable from the player');
  assert.match(playerSource, /import \* as Network from 'expo-network'/, 'subtitle lookups and downloads should detect offline devices');
  assert.match(playerSource, /if \(category === 'language'\) void fetchSubtitleTracks\(\)/, 'opening audio and subtitle settings should fetch live caption tracks');
  assert.match(playerSource, /testID="subtitle-retry"/, 'users should be able to retry a failed or offline subtitle lookup');
  assert.match(playerSource, /You’re offline\. Connect to the internet and try again to load subtitles\./, 'an offline subtitle lookup should explain how to recover');
  assert.match(playerSource, /getSubtitles\(\s*media,\s*stream,\s*Number\(params\.season \|\| activeDownload\?\.season \|\| 0\),\s*Number\(params\.episode \|\| activeDownload\?\.episode \|\| 0\),\s*\)/, 'subtitle lookup should target the current movie or episode');
  assert.match(playerSource, /onPress=\{\(\) => void downloadSubtitleTrack\(subtitle\)\}/, 'selecting a provider subtitle should download and apply it');
  assert.match(playerSource, /selectLocalSubtitles\(result\.content, result\.file\.language\)/, 'downloaded provider captions should be imported into the current player');
  assert.doesNotMatch(playerSource, /chooseSubtitle\(/, 'provider captions should not be selected remotely without downloading them');
  assert.match(playerSource, /testID={`saved-subtitle-\$\{file\.id\}`}/, 'saved tracks should remain selectable offline');
  assert.match(playerSource, /const isLocal = params\.local === '1'/, 'downloaded video playback should use the local-file route');
  assert.match(playerSource, /useVideoPlayer\(url && !isPlutoHlsWeb && !isSportsHlsWeb \? playerSource\(url\) : null/, 'the local download URL should be passed to the video player');
  assert.match(playerSource, /setPreferredSubtitleLanguage\(language\)/, 'subtitle language preference should persist for future downloads');
  assert.match(playerSource, /selectLocalSubtitles\(result\.content, result\.file\.language\)/, 'a downloaded subtitle should apply to the current playback without replacing the video');
  assert.match(playerSource, /getSavedSubtitleFiles\(subtitleMediaKey\)/, 'saved tracks should be loaded for the current movie or episode');
  assert.match(playerSource, /findPreferredSubtitle\(files,\s*preferences\.preferredSubtitleLanguage\)/, 'the saved preferred-language subtitle should be located during playback startup');
  assert.match(playerSource, /current\.source === 'off' \? selectLocalSubtitles\(content, preferred\.language\) : current/, 'saved preferred-language captions should auto-appear without overriding a manual choice');
  assert.match(playerSource, /setSubtitleSelection\(selectLocalSubtitles\(savedSubtitle\.content,\s*savedSubtitle\.file\.language\)\)/, 'a subtitle saved from the player should immediately render in the player');
  const savedSubtitleImportHandler = playerSource.match(/const chooseSavedSubtitle = async \(file: SavedSubtitleFile\) => \{([\s\S]*?)\n  \};/)?.[1];
  assert.ok(savedSubtitleImportHandler, 'saved subtitle files should have an import handler');
  assert.match(savedSubtitleImportHandler, /readSavedSubtitleText\(file\)/, 'the saved SRT should be read from local device storage when imported');
  assert.match(savedSubtitleImportHandler, /setSubtitleSelection\(selectLocalSubtitles\(content,\s*file\.language\)\)/, 'importing the saved SRT should select its local captions without a provider URL');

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

  console.log('Subtitle checks passed: saved-file loading with network disabled, restored timing correction, offline backward/forward seeking, and stale-caption suppression.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
