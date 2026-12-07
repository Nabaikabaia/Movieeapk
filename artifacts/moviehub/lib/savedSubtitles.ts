import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FS from 'expo-file-system/legacy';
import {
  clampSubtitleOffset,
  detectSubtitleFormat,
  parseCaptions,
  type SubtitleFileFormat,
} from './subtitles';

const STORAGE_KEY = 'moviehub-saved-subtitles-v1';
const TIMING_STORAGE_KEY = 'moviehub-subtitle-timing-v1';
const MAX_SUBTITLE_BYTES = 5 * 1024 * 1024;

type SubtitleTimingEntry = { mediaKey: string; trackKey: string; offsetSeconds: number };
let subtitleTimingWriteQueue: Promise<void> = Promise.resolve();

export type SavedSubtitleFile = {
  id: string;
  mediaKey: string;
  mediaTitle: string;
  language: string;
  code: string;
  format: SubtitleFileFormat;
  localUri: string;
  createdAt: number;
};

function parseSubtitleTimingEntries(value: string | null): SubtitleTimingEntry[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is SubtitleTimingEntry => (
      entry
      && typeof entry.mediaKey === 'string'
      && typeof entry.trackKey === 'string'
      && typeof entry.offsetSeconds === 'number'
      && Number.isFinite(entry.offsetSeconds)
    )).map((entry) => ({
      ...entry,
      offsetSeconds: clampSubtitleOffset(entry.offsetSeconds),
    }));
  } catch {
    return [];
  }
}

export async function getSubtitleTimingOffset(mediaKey: string, trackKey: string): Promise<number> {
  if (!mediaKey || !trackKey) return 0;
  await subtitleTimingWriteQueue;
  const entries = parseSubtitleTimingEntries(await AsyncStorage.getItem(TIMING_STORAGE_KEY));
  return entries.find((entry) => entry.mediaKey === mediaKey && entry.trackKey === trackKey)?.offsetSeconds || 0;
}

function updateSubtitleTimingEntries(
  update: (entries: SubtitleTimingEntry[]) => SubtitleTimingEntry[],
): Promise<void> {
  const operation = subtitleTimingWriteQueue.then(async () => {
    const entries = parseSubtitleTimingEntries(await AsyncStorage.getItem(TIMING_STORAGE_KEY));
    const next = update(entries);
    if (next.length) {
      await AsyncStorage.setItem(TIMING_STORAGE_KEY, JSON.stringify(next));
    } else {
      await AsyncStorage.removeItem(TIMING_STORAGE_KEY);
    }
  });
  subtitleTimingWriteQueue = operation.catch(() => undefined);
  return operation;
}

export function saveSubtitleTimingOffset(
  mediaKey: string,
  trackKey: string,
  offsetSeconds: number,
): Promise<void> {
  if (!mediaKey || !trackKey) return Promise.resolve();
  const offset = clampSubtitleOffset(offsetSeconds);
  return updateSubtitleTimingEntries((entries) => [
    ...entries.filter((entry) => !(entry.mediaKey === mediaKey && entry.trackKey === trackKey)),
    { mediaKey, trackKey, offsetSeconds: offset },
  ]);
}

export function removeSubtitleTimingOffset(mediaKey: string, trackKey: string): Promise<void> {
  if (!mediaKey || !trackKey) return Promise.resolve();
  return updateSubtitleTimingEntries((entries) => (
    entries.filter((entry) => !(entry.mediaKey === mediaKey && entry.trackKey === trackKey))
  ));
}

type DownloadSubtitleInput = {
  mediaKey: string;
  mediaTitle: string;
  language: string;
  code?: string;
  sourceUrl: string;
};

async function readIndex(): Promise<SavedSubtitleFile[]> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const value = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.filter((item): item is SavedSubtitleFile => (
      item
      && typeof item.id === 'string'
      && typeof item.mediaKey === 'string'
      && typeof item.localUri === 'string'
      && typeof item.language === 'string'
      && (item.format === 'srt' || item.format === 'vtt')
    ));
  } catch {
    return [];
  }
}

export async function getSavedSubtitleFiles(mediaKey: string): Promise<SavedSubtitleFile[]> {
  if (!mediaKey) return [];
  return (await readIndex())
    .filter((item) => item.mediaKey === mediaKey)
    .sort((left, right) => right.createdAt - left.createdAt);
}

export async function readSavedSubtitleText(file: SavedSubtitleFile): Promise<string> {
  try {
    return await FS.readAsStringAsync(file.localUri);
  } catch {
    throw new Error('This saved subtitle file is no longer available on this device.');
  }
}

export async function saveProviderSubtitle(
  input: DownloadSubtitleInput,
): Promise<{ file: SavedSubtitleFile; content: string }> {
  if (!input.mediaKey) throw new Error('This subtitle cannot be linked to a movie or episode.');
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(input.sourceUrl);
  } catch {
    throw new Error('The provider subtitle address is invalid.');
  }
  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw new Error('The provider subtitle format is not supported.');
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  let content = '';
  try {
    const response = await fetch(input.sourceUrl, { signal: controller.signal });
    if (!response.ok) throw new Error('The subtitle could not be downloaded. Check your connection and retry.');
    const contentLength = Number(response.headers.get('content-length') || 0);
    if (contentLength > MAX_SUBTITLE_BYTES) {
      throw new Error('Subtitle files must be smaller than 5 MB.');
    }
    content = await response.text();
  } catch (error) {
    if (error instanceof Error && error.message.includes('smaller than 5 MB')) throw error;
    throw new Error('The subtitle could not be downloaded. Check your connection and retry.');
  } finally {
    clearTimeout(timeout);
  }

  if (content.length > MAX_SUBTITLE_BYTES) throw new Error('Subtitle files must be smaller than 5 MB.');
  if (!parseCaptions(content).length) {
    throw new Error('No supported SRT or WebVTT captions were found in that track.');
  }
  const format = detectSubtitleFormat(content, input.sourceUrl);
  if (!format) throw new Error('Only SRT and WebVTT subtitles can be saved.');
  if (!FS.documentDirectory) throw new Error('Subtitle storage is not available on this device.');

  const directory = `${FS.documentDirectory}moviehub-subtitles/`;
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const localUri = `${directory}${id}.${format}`;
  try {
    await FS.makeDirectoryAsync(directory, { intermediates: true });
  } catch {
    const existing = await FS.getInfoAsync(directory).catch(() => ({ exists: false }));
    if (!existing.exists) throw new Error('Subtitle storage is not available on this device.');
  }
  await FS.writeAsStringAsync(localUri, content, { encoding: 'utf8' });

  const file: SavedSubtitleFile = {
    id,
    mediaKey: input.mediaKey,
    mediaTitle: input.mediaTitle,
    language: input.language || 'Subtitle',
    code: input.code || '',
    format,
    localUri,
    createdAt: Date.now(),
  };
  try {
    const current = await readIndex();
    const replaced = current.filter((item) => !(
      item.mediaKey === file.mediaKey
      && item.language.toLocaleLowerCase() === file.language.toLocaleLowerCase()
      && item.code.toLocaleLowerCase() === file.code.toLocaleLowerCase()
    ));
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify([file, ...replaced]));
    await Promise.all(current
      .filter((item) => item.mediaKey === file.mediaKey
        && item.language.toLocaleLowerCase() === file.language.toLocaleLowerCase()
        && item.code.toLocaleLowerCase() === file.code.toLocaleLowerCase())
      .map((item) => FS.deleteAsync(item.localUri, { idempotent: true }).catch(() => undefined)));
  } catch {
    await FS.deleteAsync(localUri, { idempotent: true }).catch(() => undefined);
    throw new Error('The subtitle could not be saved on this device.');
  }
  return { file, content };
}

export async function removeSavedSubtitleFile(id: string): Promise<void> {
  const current = await readIndex();
  const target = current.find((item) => item.id === id);
  if (!target) return;
  const next = current.filter((item) => item.id !== id);
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  await FS.deleteAsync(target.localUri, { idempotent: true }).catch(() => undefined);
}
