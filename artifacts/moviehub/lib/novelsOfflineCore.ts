import type { Novel, NovelChapter, NovelChapterContent } from './novelsApi';

export interface SavedNovel {
  novel: Novel;
  chapters: NovelChapter[];
  savedAt: number;
}

export interface SavedChapter {
  novel: Novel;
  chapter: NovelChapterContent;
  savedAt: number;
}

export interface NovelOfflineStorage {
  readIndex(): Promise<string | null>;
  writeIndex(value: string): Promise<void>;
  readChapter(chapterId: string): Promise<string | null>;
  writeChapter(chapterId: string, value: string): Promise<void>;
  deleteChapters(chapterIds: string[]): Promise<void>;
}

export interface NovelOfflineRepository {
  list(): Promise<SavedNovel[]>;
  getByDetailPath(detailPath: string): Promise<SavedNovel | undefined>;
  getByNovelId(novelId: string): Promise<SavedNovel | undefined>;
  getChapter(chapterId: string): Promise<SavedChapter | undefined>;
  saveChapter(novel: Novel, chapter: NovelChapterContent): Promise<SavedNovel>;
  removeNovel(novelId: string): Promise<void>;
}

function parseIndex(raw: string | null): SavedNovel[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((entry): entry is SavedNovel => (
      entry
      && typeof entry === 'object'
      && entry.novel
      && typeof entry.novel.novelId === 'string'
      && Array.isArray(entry.chapters)
    ));
  } catch {
    return [];
  }
}

export function createNovelOfflineRepository(storage: NovelOfflineStorage): NovelOfflineRepository {
  let writeQueue: Promise<void> = Promise.resolve();

  const list = async () => parseIndex(await storage.readIndex());
  const updateIndex = async (update: (current: SavedNovel[]) => SavedNovel[]) => {
    let result: SavedNovel[] = [];
    const write = writeQueue.catch(() => undefined).then(async () => {
      result = update(await list());
      await storage.writeIndex(JSON.stringify(result));
    });
    writeQueue = write.catch(() => undefined);
    await write;
    return result;
  };

  return {
    list,
    async getByDetailPath(detailPath) {
      return (await list()).find((entry) => entry.novel.detailPath === detailPath);
    },
    async getByNovelId(novelId) {
      return (await list()).find((entry) => entry.novel.novelId === novelId);
    },
    async getChapter(chapterId) {
      const raw = await storage.readChapter(chapterId);
      if (!raw) return undefined;
      try {
        const parsed = JSON.parse(raw) as SavedChapter;
        if (parsed?.chapter?.chapterId !== chapterId || typeof parsed.chapter.content !== 'string') return undefined;
        return parsed;
      } catch {
        return undefined;
      }
    },
    async saveChapter(novel, chapter) {
      if (!chapter.chapterId || typeof chapter.content !== 'string' || !chapter.content.trim()) {
        throw new Error('This chapter has no readable text to save.');
      }
      const savedAt = Date.now();
      await storage.writeChapter(chapter.chapterId, JSON.stringify({ novel, chapter, savedAt } satisfies SavedChapter));
      const [saved] = await updateIndex((current) => {
        const existing = current.find((entry) => entry.novel.novelId === novel.novelId);
        const chapterMeta: NovelChapter = {
          chapterId: chapter.chapterId,
          chapterName: chapter.chapterName,
          seq: chapter.seq,
          totalWords: chapter.totalWords || chapter.content.trim().split(/\s+/).length,
          novelId: chapter.novelId || novel.novelId,
        };
        const chapters = [
          ...(existing?.chapters || []).filter((item) => item.chapterId !== chapter.chapterId),
          chapterMeta,
        ].sort((a, b) => a.seq - b.seq);
        const next: SavedNovel = { novel, chapters, savedAt };
        return [next, ...current.filter((entry) => entry.novel.novelId !== novel.novelId)];
      });
      return saved;
    },
    async removeNovel(novelId) {
      const current = await list();
      const target = current.find((entry) => entry.novel.novelId === novelId);
      if (!target) return;
      await storage.deleteChapters(target.chapters.map((chapter) => chapter.chapterId));
      await updateIndex((entries) => entries.filter((entry) => entry.novel.novelId !== novelId));
    },
  };
}

