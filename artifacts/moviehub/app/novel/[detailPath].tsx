import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import { novelsApi, type Novel, type NovelChapter, type NovelChapterContent } from '@/lib/novelsApi';
import {
  getOfflineNovelByDetailPath,
  getOfflineNovelById,
  getNovelReadingProgress,
  listOfflineNovels,
  removeOfflineNovel,
  saveOfflineNovelChapter,
} from '@/lib/novelsOffline';
import { NovelError, NovelLoading, NovelRail } from '@/components/novels/NovelComponents';

const CHAPTER_PAGE_SIZE = 60;

function nextPage(hasMore: boolean, value: string | undefined): number | undefined {
  if (!hasMore) return undefined;
  const page = Number(value);
  return Number.isFinite(page) && page > 0 ? page : undefined;
}

async function loadAllChapters(novelId: string, expectedTotal = 0): Promise<NovelChapter[]> {
  const chapters: NovelChapter[] = [];
  const visitedPages = new Set<number>();
  let page = 1;
  while (!visitedPages.has(page)) {
    visitedPages.add(page);
    const response = await novelsApi.getChapters(novelId, 'ASC', page, 100);
    chapters.push(...response.chapterList);
    if (!response.pager) {
      if (expectedTotal > chapters.length) throw new Error('The chapter list is incomplete.');
      return chapters;
    }
    if (!response.pager.hasMore) {
      if (expectedTotal > chapters.length) throw new Error('The chapter list is incomplete.');
      return chapters;
    }
    const next = nextPage(response.pager.hasMore, response.pager.nextPage);
    if (!next || visitedPages.has(next)) {
      if (expectedTotal > chapters.length) throw new Error('The chapter list is incomplete.');
      break;
    }
    page = next;
  }
  return chapters;
}

async function saveWithLimit(
  chapters: NovelChapter[],
  novel: Novel,
  alreadySaved: Set<string>,
  onProgress: (done: number, total: number) => void,
): Promise<{ saved: number; failed: number }> {
  const pending = chapters.filter((chapter) => !alreadySaved.has(chapter.chapterId));
  let index = 0;
  let done = 0;
  let saved = 0;
  let failed = 0;
  const workers = Array.from({ length: Math.min(3, pending.length) }, async () => {
    while (index < pending.length) {
      const current = pending[index];
      index += 1;
      try {
        const content: NovelChapterContent = await novelsApi.getChapter(current.chapterId);
        await saveOfflineNovelChapter(novel, content);
        saved += 1;
      } catch {
        failed += 1;
      } finally {
        done += 1;
        onProgress(done, pending.length);
      }
    }
  });
  await Promise.all(workers);
  return { saved, failed };
}

export default function NovelDetailsScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { detailPath: rawDetailPath } = useLocalSearchParams<{ detailPath?: string | string[] }>();
  const detailPath = Array.isArray(rawDetailPath) ? rawDetailPath[0] : rawDetailPath || '';
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedChapterIds, setSelectedChapterIds] = useState<Set<string>>(new Set());
  const [confirmFullDownload, setConfirmFullDownload] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<{ done: number; total: number } | null>(null);
  const [actionNotice, setActionNotice] = useState('');

  const detailQuery = useQuery({
    queryKey: ['novels', 'detail', detailPath],
    queryFn: async ({ signal }) => {
      try {
        return await novelsApi.getNovel(detailPath, signal);
      } catch (error) {
        const offline = await getOfflineNovelByDetailPath(detailPath);
        if (offline) return offline.novel;
        throw error;
      }
    },
    enabled: !!detailPath,
    staleTime: 5 * 60_000,
  });
  const novel = detailQuery.data;
  const offlineQuery = useQuery({
    queryKey: ['novels', 'offline-library'],
    queryFn: listOfflineNovels,
    staleTime: 0,
  });
  const savedNovel = offlineQuery.data?.find((item) => item.novel.novelId === novel?.novelId);
  const readingProgressQuery = useQuery({
    queryKey: ['novels', 'reading-progress', novel?.novelId],
    queryFn: () => getNovelReadingProgress(String(novel!.novelId)),
    enabled: !!novel?.novelId,
    staleTime: 0,
  });
  useFocusEffect(useCallback(() => {
    void readingProgressQuery.refetch();
  }, [readingProgressQuery.refetch]));
  const readingProgress = readingProgressQuery.data;
  const savedChapterIds = useMemo(() => new Set(savedNovel?.chapters.map((chapter) => chapter.chapterId) || []), [savedNovel?.chapters]);

  const chaptersQuery = useInfiniteQuery({
    queryKey: ['novels', 'chapters', novel?.novelId],
    initialPageParam: 1,
    queryFn: async ({ pageParam, signal }) => {
      try {
        return await novelsApi.getChapters(String(novel!.novelId), 'ASC', Number(pageParam), CHAPTER_PAGE_SIZE, signal);
      } catch (error) {
        if (Number(pageParam) === 1) {
          const saved = await getOfflineNovelById(String(novel!.novelId));
          if (saved) {
            return {
              chapterList: saved.chapters,
              pager: { hasMore: false, nextPage: '', page: '1', perPage: saved.chapters.length, totalCount: saved.chapters.length },
            };
          }
        }
        throw error;
      }
    },
    getNextPageParam: (lastPage) => nextPage(!!lastPage.pager?.hasMore, lastPage.pager?.nextPage),
    enabled: !!novel?.novelId,
    staleTime: 5 * 60_000,
  });
  const recommendationsQuery = useQuery({
    queryKey: ['novels', 'recommendations', novel?.novelId],
    queryFn: ({ signal }) => novelsApi.getRecommendations(String(novel!.novelId), 1, 10, signal),
    enabled: !!novel?.novelId,
    staleTime: 5 * 60_000,
  });
  const chapters = useMemo(
    () => chaptersQuery.data?.pages.flatMap((page) => page.chapterList) || savedNovel?.chapters || [],
    [chaptersQuery.data?.pages, savedNovel?.chapters],
  );
  const recommendations = recommendationsQuery.data?.contentList || recommendationsQuery.data?.list || [];
  const totalChapters = novel?.totalChapters || chaptersQuery.data?.pages[0]?.pager?.totalCount || chapters.length;
  const chapterListIncomplete = !!novel
    && !chaptersQuery.data?.pages[0]?.pager
    && typeof novel.totalChapters === 'number'
    && chapters.length < novel.totalChapters;

  const openReader = (chapter: NovelChapter) => router.push({
    pathname: '/novel-reader/[chapterId]',
    params: {
      chapterId: chapter.chapterId,
      novelId: String(novel?.novelId || chapter.novelId),
      novelTitle: novel?.title || '',
      detailPath,
      seq: String(chapter.seq),
    },
  } as never);
  const continueReading = () => {
    if (!readingProgress) return;
    router.push({
      pathname: '/novel-reader/[chapterId]',
      params: {
        chapterId: readingProgress.chapterId,
        novelId: readingProgress.novelId,
        novelTitle: readingProgress.novelTitle || novel?.title || '',
        detailPath: readingProgress.detailPath || detailPath,
        seq: String(readingProgress.seq),
        resume: '1',
      },
    } as never);
  };

  const toggleChapterSelection = (chapterId: string) => {
    setSelectedChapterIds((current) => {
      const next = new Set(current);
      if (next.has(chapterId)) next.delete(chapterId);
      else next.add(chapterId);
      return next;
    });
  };

  const saveChapters = async (requested: NovelChapter[]) => {
    if (!novel || downloadProgress) return;
    setActionNotice('');
    setConfirmFullDownload(false);
    setSelectionMode(false);
    setDownloadProgress({ done: 0, total: requested.filter((chapter) => !savedChapterIds.has(chapter.chapterId)).length });
    try {
      const result = await saveWithLimit(requested, novel, savedChapterIds, (done, total) => setDownloadProgress({ done, total }));
      if (result.saved === 0 && result.failed === 0) setActionNotice('All selected chapters are already saved on this device.');
      else if (result.failed > 0) setActionNotice(`Saved ${result.saved} chapters. ${result.failed} could not be saved; try again when your connection is stable.`);
      else setActionNotice(`Saved ${result.saved} ${result.saved === 1 ? 'chapter' : 'chapters'} for offline reading.`);
      await queryClient.invalidateQueries({ queryKey: ['novels', 'offline-library'] });
    } catch {
      setActionNotice('Could not load the chapter list. Check your connection and try again.');
    } finally {
      setDownloadProgress(null);
      setSelectedChapterIds(new Set());
    }
  };

  const saveSingleChapter = async (chapter: NovelChapter) => {
    if (!novel || savedChapterIds.has(chapter.chapterId) || downloadProgress) return;
    setDownloadProgress({ done: 0, total: 1 });
    setActionNotice('');
    try {
      const content = await novelsApi.getChapter(chapter.chapterId);
      await saveOfflineNovelChapter(novel, content);
      setActionNotice(`${chapter.chapterName} is saved for offline reading.`);
      await queryClient.invalidateQueries({ queryKey: ['novels', 'offline-library'] });
    } catch {
      setActionNotice('Could not save this chapter. Check your connection and device storage, then try again.');
    } finally {
      setDownloadProgress(null);
    }
  };

  const handleFullSave = async () => {
    if (!novel || downloadProgress) return;
    setConfirmFullDownload(false);
    setActionNotice('');
    setDownloadProgress({ done: 0, total: 0 });
    try {
      const all = await loadAllChapters(novel.novelId, novel.totalChapters || 0);
      if (!all.length) {
        setActionNotice('No chapters are available to save right now.');
        return;
      }
      const result = await saveWithLimit(all, novel, savedChapterIds, (done, total) => setDownloadProgress({ done, total }));
      if (result.saved === 0 && result.failed === 0) setActionNotice('All chapters are already saved on this device.');
      else if (result.failed > 0) setActionNotice(`Saved ${result.saved} chapters. ${result.failed} could not be saved; try again when your connection is stable.`);
      else setActionNotice(`Saved ${result.saved} ${result.saved === 1 ? 'chapter' : 'chapters'} for offline reading.`);
      await queryClient.invalidateQueries({ queryKey: ['novels', 'offline-library'] });
    } catch {
      setActionNotice('Could not download this novel. Check your connection and try again.');
    } finally {
      setDownloadProgress(null);
    }
  };

  const handleRemoveSaved = async () => {
    if (!novel) return;
    setConfirmRemove(false);
    try {
      await removeOfflineNovel(novel.novelId);
      await queryClient.invalidateQueries({ queryKey: ['novels', 'offline-library'] });
      setActionNotice('Saved chapters removed from this device.');
    } catch {
      setActionNotice('Could not remove the saved chapters. Try again.');
    }
  };

  if (!detailPath || (detailQuery.isLoading && !novel)) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, justifyContent: 'center' }}>
        <NovelLoading label="Opening novel details…" />
      </View>
    );
  }
  if (detailQuery.isError && !novel) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top + 10 }}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={{ paddingHorizontal: 18, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 7 }}>
          <Ionicons name="arrow-back" size={19} color={colors.foreground} />
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>Back to novels</Text>
        </Pressable>
        <NovelError message="Novel details couldn’t be loaded. If you saved this story, open it from your offline shelf." onRetry={() => void detailQuery.refetch()} />
      </View>
    );
  }
  if (!novel) return null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + 100 }}>
        <View style={{ height: 350, backgroundColor: colors.card }}>
          {novel.cover?.url ? <Image source={{ uri: novel.cover.url }} contentFit="cover" cachePolicy="disk" style={{ position: 'absolute', width: '100%', height: '100%' }} /> : null}
          <LinearGradient colors={['rgba(0,0,0,.36)', 'rgba(0,0,0,.12)', colors.background]} locations={[0, 0.38, 1]} style={{ flex: 1, paddingTop: insets.top + 7 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 17 }}>
              <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back to novels" style={{ width: 39, height: 39, borderRadius: 14, backgroundColor: 'rgba(0,0,0,.45)', alignItems: 'center', justifyContent: 'center' }}>
                <Ionicons name="arrow-back" size={19} color="#fff" />
              </Pressable>
              {savedNovel ? (
                <View style={{ paddingHorizontal: 10, paddingVertical: 7, borderRadius: 13, backgroundColor: 'rgba(0,0,0,.52)', flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <Ionicons name="cloud-done" size={14} color="#68d391" />
                  <Text style={{ color: '#fff', fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>{savedNovel.chapters.length} saved</Text>
                </View>
              ) : null}
            </View>
            <View style={{ flex: 1, justifyContent: 'flex-end', paddingHorizontal: 19, paddingBottom: 16 }}>
              <Text style={{ color: '#fff', fontFamily: 'Outfit_800ExtraBold', fontSize: 25, lineHeight: 30 }}>{novel.title}</Text>
              <Text style={{ color: 'rgba(255,255,255,.8)', fontFamily: 'Outfit_500Medium', fontSize: 12, marginTop: 5 }}>{novel.author || 'Author unavailable'}</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 7, marginTop: 11 }}>
                {!!novel.score && (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 10, backgroundColor: 'rgba(255,255,255,.15)' }}>
                    <Ionicons name="star" size={11} color="#ffc65c" />
                    <Text style={{ color: '#fff', fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>{novel.score}</Text>
                  </View>
                )}
                {!!novel.novelStatusDesc && <InfoPill text={novel.novelStatusDesc} />}
                {typeof novel.totalChapters === 'number' ? <InfoPill text={`${novel.totalChapters} chapters`} /> : null}
              </View>
            </View>
          </LinearGradient>
        </View>

        <View style={{ paddingHorizontal: 18 }}>
          {readingProgress ? (
            <Pressable
              onPress={continueReading}
              accessibilityRole="button"
              testID="novel-continue-reading"
              style={({ pressed }) => ({ height: 42, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 7, borderRadius: 14, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.card, opacity: pressed ? 0.78 : 1, marginBottom: 8 })}
            >
              <Ionicons name="play" size={15} color={colors.primary} />
              <Text numberOfLines={1} style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 10 }}>Continue reading · Chapter {readingProgress.seq}</Text>
            </Pressable>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 9, marginTop: 3 }}>
            <Pressable
              onPress={() => chapters[0] && openReader(chapters[0])}
              disabled={!chapters.length}
              accessibilityRole="button"
              testID="novel-start-reading"
              style={({ pressed }) => ({ flex: 1, height: 44, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8, borderRadius: 14, backgroundColor: colors.primary, opacity: pressed ? 0.83 : chapters.length ? 1 : 0.5 })}
            >
              <Ionicons name="book" size={17} color="#fff" />
              <Text style={{ color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 11 }}>Start reading</Text>
            </Pressable>
            <Pressable
              onPress={() => savedNovel ? setConfirmRemove(true) : setConfirmFullDownload(true)}
              disabled={!!downloadProgress}
              accessibilityRole="button"
              testID="novel-save-offline"
              style={({ pressed }) => ({ width: 49, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, opacity: pressed ? 0.75 : 1 })}
            >
              {downloadProgress ? <ActivityIndicator color={colors.primary} size="small" /> : <Ionicons name={savedNovel ? 'cloud-done' : 'cloud-download-outline'} size={19} color={savedNovel ? '#68d391' : colors.foreground} />}
            </Pressable>
            <Pressable
              onPress={() => {
                setSelectionMode((value) => !value);
                setSelectedChapterIds(new Set());
              }}
              accessibilityRole="button"
              accessibilityLabel={selectionMode ? 'Cancel chapter selection' : 'Select chapters to save'}
              testID="novel-select-chapters"
              style={({ pressed }) => ({ width: 49, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: selectionMode ? colors.primary : colors.border, backgroundColor: selectionMode ? 'rgba(228,17,17,.14)' : colors.card, opacity: pressed ? 0.75 : 1 })}
            >
              <Ionicons name={selectionMode ? 'close' : 'checkbox-outline'} size={19} color={selectionMode ? colors.primary : colors.foreground} />
            </Pressable>
          </View>
          <Text style={{ color: colors.mutedForeground, fontSize: 9, marginTop: 7, lineHeight: 14 }}>
            Save a chapter or the full story to read later without internet.
          </Text>

          {actionNotice ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 10, padding: 10, borderRadius: 12, backgroundColor: 'rgba(104,211,145,.1)' }}>
              <Ionicons name="checkmark-circle-outline" size={15} color="#68d391" />
              <Text style={{ flex: 1, color: colors.foreground, fontSize: 9, lineHeight: 14 }}>{actionNotice}</Text>
              <Pressable onPress={() => setActionNotice('')} accessibilityRole="button" accessibilityLabel="Dismiss message"><Ionicons name="close" size={15} color={colors.mutedForeground} /></Pressable>
            </View>
          ) : null}

          {downloadProgress ? (
            <View style={{ marginTop: 11 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 5 }}>
                <Text style={{ color: colors.foreground, fontFamily: 'Outfit_500Medium', fontSize: 9 }}>Saving chapter text</Text>
                <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>{downloadProgress.total ? `${downloadProgress.done}/${downloadProgress.total}` : 'Loading chapter list…'}</Text>
              </View>
              <View style={{ height: 4, borderRadius: 4, overflow: 'hidden', backgroundColor: colors.secondary }}>
                <View style={{ width: downloadProgress.total ? `${Math.min(100, (downloadProgress.done / downloadProgress.total) * 100)}%` : '12%', height: '100%', backgroundColor: colors.primary }} />
              </View>
            </View>
          ) : null}

          {!!novel.genres?.length && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 15 }} contentContainerStyle={{ gap: 6 }}>
              {novel.genres.map((genre) => <InfoPill key={genre} text={genre} />)}
            </ScrollView>
          )}
          {!!novel.summary && (
            <View style={{ marginTop: 17 }}>
              <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 14, marginBottom: 6 }}>About this story</Text>
              <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_400Regular', fontSize: 11, lineHeight: 18 }}>{novel.summary.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()}</Text>
            </View>
          )}
          {detailQuery.isError ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 11 }}>
              <Ionicons name="cloud-offline-outline" size={13} color={colors.mutedForeground} />
              <Text style={{ color: colors.mutedForeground, fontSize: 9 }}>Showing the saved story information while offline.</Text>
            </View>
          ) : null}

          <View style={{ marginTop: 22, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <View>
              <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 17 }}>Chapters</Text>
              <Text style={{ color: colors.mutedForeground, fontSize: 9, marginTop: 2 }}>{chapters.length} loaded of {totalChapters || chapters.length}</Text>
            </View>
            <Pressable
              onPress={() => {
                setSelectionMode((value) => !value);
                setSelectedChapterIds(new Set());
              }}
              accessibilityRole="button"
            >
              <Text style={{ color: selectionMode ? colors.primary : colors.mutedForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>{selectionMode ? 'Cancel selection' : 'Select chapters'}</Text>
            </Pressable>
          </View>
          {chaptersQuery.isLoading ? <NovelLoading label="Loading chapter list…" /> : null}
          {chaptersQuery.isError ? <NovelError message="Chapter list is unavailable. Saved chapters can still be opened from your offline shelf." onRetry={() => void chaptersQuery.refetch()} /> : null}
          {chapterListIncomplete ? <NovelError message="The service returned only part of this chapter list. You can still read or save chapters that are available." onRetry={() => void chaptersQuery.refetch()} /> : null}
          {!chaptersQuery.isLoading && !chaptersQuery.isError && chapters.length === 0 ? (
            <Text style={{ color: colors.mutedForeground, fontSize: 10, paddingVertical: 18 }}>No chapters are available right now.</Text>
          ) : null}
          <View style={{ marginTop: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 16, overflow: 'hidden', backgroundColor: colors.card }}>
            {chapters.map((chapter, index) => {
              const saved = savedChapterIds.has(chapter.chapterId);
              const selected = selectedChapterIds.has(chapter.chapterId);
              return (
                <View key={chapter.chapterId} style={{ minHeight: 55, flexDirection: 'row', alignItems: 'center', borderBottomWidth: index === chapters.length - 1 ? 0 : 1, borderBottomColor: colors.border }}>
                  <Pressable
                    onPress={() => selectionMode ? toggleChapterSelection(chapter.chapterId) : openReader(chapter)}
                    accessibilityRole="button"
                    accessibilityState={selectionMode ? { selected } : undefined}
                    testID={`novel-chapter-${chapter.chapterId}`}
                    style={({ pressed }) => ({ flex: 1, minHeight: 55, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, opacity: pressed ? 0.72 : 1 })}
                  >
                    {selectionMode ? (
                      <Ionicons name={selected ? 'checkbox' : 'square-outline'} size={18} color={selected ? colors.primary : colors.mutedForeground} />
                    ) : (
                      <Text style={{ width: 25, color: colors.mutedForeground, fontFamily: 'Outfit_500Medium', fontSize: 9 }}>{chapter.seq}</Text>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={2} style={{ color: colors.foreground, fontFamily: 'Outfit_500Medium', fontSize: 10, lineHeight: 14 }}>{chapter.chapterName}</Text>
                      <Text style={{ color: colors.mutedForeground, fontSize: 8, marginTop: 2 }}>{chapter.totalWords ? `${chapter.totalWords.toLocaleString()} words` : 'Chapter text'}</Text>
                    </View>
                    {saved ? <Ionicons name="cloud-done" size={15} color="#68d391" /> : null}
                    {!selectionMode ? <Ionicons name="chevron-forward" size={15} color={colors.mutedForeground} /> : null}
                  </Pressable>
                  {!selectionMode && !saved ? (
                    <Pressable
                      onPress={() => void saveSingleChapter(chapter)}
                      disabled={!!downloadProgress}
                      accessibilityRole="button"
                      accessibilityLabel={`Save ${chapter.chapterName} offline`}
                      testID={`save-chapter-${chapter.chapterId}`}
                      style={{ width: 42, minHeight: 55, alignItems: 'center', justifyContent: 'center' }}
                    >
                      <Ionicons name="cloud-download-outline" size={17} color={colors.primary} />
                    </Pressable>
                  ) : null}
                </View>
              );
            })}
          </View>
          {chaptersQuery.hasNextPage ? (
            <Pressable
              onPress={() => void chaptersQuery.fetchNextPage()}
              disabled={chaptersQuery.isFetchingNextPage}
              accessibilityRole="button"
              style={{ height: 42, marginTop: 11, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
            >
              {chaptersQuery.isFetchingNextPage ? <ActivityIndicator color={colors.primary} /> : <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>Load more chapters</Text>}
            </Pressable>
          ) : null}
          {selectionMode ? (
            <Pressable
              onPress={() => void saveChapters(chapters.filter((chapter) => selectedChapterIds.has(chapter.chapterId)))}
              disabled={selectedChapterIds.size === 0 || !!downloadProgress}
              accessibilityRole="button"
              testID="save-selected-novel-chapters"
              style={{ height: 45, marginTop: 12, borderRadius: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, backgroundColor: selectedChapterIds.size ? colors.primary : colors.secondary }}
            >
              <Ionicons name="cloud-download-outline" size={17} color={selectedChapterIds.size ? '#fff' : colors.mutedForeground} />
              <Text style={{ color: selectedChapterIds.size ? '#fff' : colors.mutedForeground, fontFamily: 'Outfit_700Bold', fontSize: 11 }}>Save {selectedChapterIds.size || ''} selected</Text>
            </Pressable>
          ) : null}
        </View>

        <NovelRail title="Recommended for you" subtitle={recommendationsQuery.data?.title || 'More live picks from the catalog'} novels={recommendations} onOpen={(item) => router.push({ pathname: '/novel/[detailPath]', params: { detailPath: item.detailPath } } as never)} />
        {recommendationsQuery.isLoading ? <NovelLoading label="Loading recommendations…" /> : null}
        {recommendationsQuery.isError ? <NovelError message="Recommendations are unavailable right now." onRetry={() => void recommendationsQuery.refetch()} /> : null}
      </ScrollView>

      <Modal transparent visible={confirmFullDownload} animationType="fade" onRequestClose={() => setConfirmFullDownload(false)}>
        <ConfirmSheet
          title="Save this novel?"
          message={`Moviehub will save chapter text for ${novel.title} on this device. You can read the saved chapters without internet.`}
          confirmLabel="Save full novel"
          onCancel={() => setConfirmFullDownload(false)}
          onConfirm={() => void handleFullSave()}
        />
      </Modal>
      <Modal transparent visible={confirmRemove} animationType="fade" onRequestClose={() => setConfirmRemove(false)}>
        <ConfirmSheet
          title="Remove offline chapters?"
          message="This removes the saved chapter text from this device. It does not remove the novel from the live catalog."
          confirmLabel="Remove saved chapters"
          destructive
          onCancel={() => setConfirmRemove(false)}
          onConfirm={() => void handleRemoveSaved()}
        />
      </Modal>
    </View>
  );
}

function InfoPill({ text }: { text: string }) {
  const colors = useColors();
  return (
    <View style={{ paddingHorizontal: 8, paddingVertical: 5, borderRadius: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,.2)', backgroundColor: 'rgba(0,0,0,.3)' }}>
      <Text style={{ color: '#fff', fontFamily: 'Outfit_500Medium', fontSize: 9 }}>{text}</Text>
    </View>
  );
}

function ConfirmSheet({
  title,
  message,
  confirmLabel,
  destructive = false,
  onCancel,
  onConfirm,
}: {
  title: string;
  message: string;
  confirmLabel: string;
  destructive?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,.66)' }}>
      <Pressable onPress={onCancel} style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="Dismiss" />
      <View style={{ padding: 20, paddingBottom: Math.max(20, insets.bottom + 12), borderTopLeftRadius: 26, borderTopRightRadius: 26, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
        <View style={{ width: 36, height: 4, borderRadius: 3, alignSelf: 'center', backgroundColor: colors.border, marginBottom: 18 }} />
        <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 18 }}>{title}</Text>
        <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_400Regular', fontSize: 11, lineHeight: 17, marginTop: 7 }}>{message}</Text>
        <Pressable onPress={onConfirm} accessibilityRole="button" style={{ height: 46, marginTop: 18, borderRadius: 15, backgroundColor: destructive ? '#9d2828' : colors.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 11 }}>{confirmLabel}</Text>
        </Pressable>
        <Pressable onPress={onCancel} accessibilityRole="button" style={{ height: 42, alignItems: 'center', justifyContent: 'center', marginTop: 5 }}>
          <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 11 }}>Cancel</Text>
        </Pressable>
      </View>
    </View>
  );
}
