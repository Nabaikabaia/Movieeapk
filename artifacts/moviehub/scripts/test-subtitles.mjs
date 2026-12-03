import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const projectDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tempDir = mkdtempSync(path.join(os.tmpdir(), 'moviehub-subtitle-tests-'));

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
  const {
    adjustSubtitleFontSize,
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
  const providerSelection = selected;

  selected = selectLocalSubtitles('00:00:01,000 --> 00:00:03,000\nLocal caption', 'captions.srt');
  assert.equal(selected.source, 'local');
  assert.equal(getActiveCaption(selected, [cue], 2, providerSelection), undefined, 'provider cues must disappear as soon as a local file is selected');
  assert.equal(getActiveCaption(selected, [cue], 2, selected), cue.text, 'local cues should display for their selected file');
  const localSelection = selected;

  selected = selectUrlSubtitles('https://captions.example/movie.vtt', 'captions.example');
  assert.equal(selected.source, 'url');
  assert.equal(getActiveCaption(selected, [cue], 2, localSelection), undefined, 'local cues must disappear as soon as a URL is selected');
  assert.equal(getActiveCaption(selected, [cue], 2, selected), cue.text, 'URL cues should display after loading');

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
  assert.deepEqual(SUBTITLE_COLORS.map(({ value }) => value), ['#ffffff', '#ffe66d', '#8be9fd']);
  assert.deepEqual(SUBTITLE_POSITIONS, ['bottom', 'middle', 'top']);

  const playerSource = readFileSync(path.join(projectDir, 'app', 'player.tsx'), 'utf8');
  for (const helper of [
    'selectNativeSubtitles',
    'selectProviderSubtitles',
    'selectLocalSubtitles',
    'selectUrlSubtitles',
    'selectSubtitlesOff',
    'getActiveCaption',
    'adjustSubtitleFontSize',
  ]) {
    assert.match(playerSource, new RegExp(`\\b${helper}\\(`), `player should use the tested ${helper} behavior`);
  }
  assert.match(playerSource, /SUBTITLE_COLORS\.map/);
  assert.match(playerSource, /SUBTITLE_POSITIONS\.map/);

  console.log('Subtitle checks passed: SRT/WebVTT parsing, malformed and empty files, exclusive source selection, stale-caption suppression, and supported style values.');
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
