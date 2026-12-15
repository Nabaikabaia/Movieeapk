import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';
import {
  createNovelOfflineRepository,
  type SavedNovel,
} from './novelsOfflineCore';

const INDEX_KEY = 'moviehub-offline-novels-v1';
const WEB_CHAPTER_KEY = 'moviehub-offline-novel-chapter:';
const NOVEL_DIRECTORY = 'moviehub-novels/';

function chapterUri(chapterId: string): string {
  if (!FileSystem.documentDirectory) throw new Error('Offline reading storage is unavailable.');
  return `${FileSystem.documentDirectory}${NOVEL_DIRECTORY}${encodeURIComponent(chapterId)}.json`;
}

const repository = createNovelOfflineRepository({
  readIndex: () => AsyncStorage.getItem(INDEX_KEY),
  writeIndex: (value) => AsyncStorage.setItem(INDEX_KEY, value),
  async readChapter(chapterId) {
    if (Platform.OS === 'web') return AsyncStorage.getItem(`${WEB_CHAPTER_KEY}${chapterId}`);
    try {
      const uri = chapterUri(chapterId);
      const info = await FileSystem.getInfoAsync(uri);
      return info.exists ? await FileSystem.readAsStringAsync(uri) : null;
    } catch {
      return AsyncStorage.getItem(`${WEB_CHAPTER_KEY}${chapterId}`);
    }
  },
  async writeChapter(chapterId, value) {
    if (Platform.OS === 'web') {
      await AsyncStorage.setItem(`${WEB_CHAPTER_KEY}${chapterId}`, value);
      return;
    }
    try {
      const directory = `${FileSystem.documentDirectory || ''}${NOVEL_DIRECTORY}`;
      await FileSystem.makeDirectoryAsync(directory, { intermediates: true });
      await FileSystem.writeAsStringAsync(chapterUri(chapterId), value, {
        encoding: FileSystem.EncodingType.UTF8,
      });
    } catch {
      throw new Error('Could not save this chapter on the device. Check available storage and try again.');
    }
  },
  async deleteChapters(chapterIds) {
    if (Platform.OS === 'web') {
      await AsyncStorage.multiRemove(chapterIds.map((id) => `${WEB_CHAPTER_KEY}${id}`));
      return;
    }
    await Promise.all(chapterIds.map(async (chapterId) => {
      await AsyncStorage.removeItem(`${WEB_CHAPTER_KEY}${chapterId}`);
      try {
        await FileSystem.deleteAsync(chapterUri(chapterId), { idempotent: true });
      } catch {
        // A missing chapter file should not prevent removal of the remaining saved chapters.
      }
    }));
  },
});

export type NovelReaderTheme = 'dark' | 'sepia' | 'light';
export type NovelReaderFont = 'serif' | 'sans';
export interface NovelReaderSettings {
  theme: NovelReaderTheme;
  font: NovelReaderFont;
  fontSize: number;
  lineHeight: number;
}

const READER_SETTINGS_KEY = 'moviehub-novel-reader-settings-v1';
export const DEFAULT_NOVEL_READER_SETTINGS: NovelReaderSettings = {
  theme: 'dark',
  font: 'serif',
  fontSize: 19,
  lineHeight: 1.8,
};

export const listOfflineNovels = (): Promise<SavedNovel[]> => repository.list();
export const getOfflineNovelByDetailPath = (detailPath: string) => repository.getByDetailPath(detailPath);
export const getOfflineNovelById = (novelId: string) => repository.getByNovelId(novelId);
export const getOfflineChapter = (chapterId: string) => repository.getChapter(chapterId);
export const saveOfflineNovelChapter = repository.saveChapter;
export const removeOfflineNovel = (novelId: string) => repository.removeNovel(novelId);

export async function loadNovelReaderSettings(): Promise<NovelReaderSettings> {
  try {
    const raw = await AsyncStorage.getItem(READER_SETTINGS_KEY);
    if (!raw) return DEFAULT_NOVEL_READER_SETTINGS;
    const value = JSON.parse(raw);
    return {
      theme: ['dark', 'sepia', 'light'].includes(value.theme) ? value.theme : DEFAULT_NOVEL_READER_SETTINGS.theme,
      font: ['serif', 'sans'].includes(value.font) ? value.font : DEFAULT_NOVEL_READER_SETTINGS.font,
      fontSize: Number.isFinite(value.fontSize) ? Math.max(15, Math.min(30, value.fontSize)) : DEFAULT_NOVEL_READER_SETTINGS.fontSize,
      lineHeight: Number.isFinite(value.lineHeight) ? Math.max(1.45, Math.min(2.2, value.lineHeight)) : DEFAULT_NOVEL_READER_SETTINGS.lineHeight,
    };
  } catch {
    return DEFAULT_NOVEL_READER_SETTINGS;
  }
}

export async function saveNovelReaderSettings(settings: NovelReaderSettings): Promise<void> {
  await AsyncStorage.setItem(READER_SETTINGS_KEY, JSON.stringify(settings));
}

