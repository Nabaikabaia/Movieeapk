import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import {
  novelsApi,
  type NovelChapter,
  type NovelChapterContent,
} from '@/lib/novelsApi';
import {
  DEFAULT_NOVEL_READER_SETTINGS,
  getOfflineChapter,
  getOfflineNovelById,
  loadNovelReaderSettings,
  saveNovelReaderSettings,
  getNovelReadingProgress,
  saveNovelReadingProgress,
  saveOfflineNovelChapter,
  type NovelReaderFont,
  type NovelReaderSettings,
  type NovelReaderTheme,
} from '@/lib/novelsOffline';

const CHAPTER_PAGE_SIZE = 100;
type ReaderChapter = NovelChapterContent & { isOfflineCopy: boolean };

const THEME_COLORS: Record<NovelReaderTheme, { background: string; foreground: string; muted: string; accent: string }> = {
  dark: { background: '#0b0b0c', foreground: '#e9e6e1', muted: '#aaa6a0', accent: '#e41111' },
  sepia: { background: '#f2e7d1', foreground: '#3e3428', muted: '#83745d', accent: '#9d5630' },
  light: { background: '#faf9f6', foreground: '#232323', muted: '#717171', accent: '#bf2828' },
};

function firstParam(value?: string | string[]): string {
  return Array.isArray(value) ? value[0] || '' : value || '';
}

function cleanNovelText(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p\s*>/gi, '\n\n')
    .replace(/<p(?:\s[^>]*)?>/gi, '')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function uniqueChapters(pages: Array<NovelChapter[] | undefined>): NovelChapter[] {
  const seen = new Set<string>();
  return pages.flatMap((page) => page || [])
    .filter((chapter) => {
      if (!chapter.chapterId || seen.has(chapter.chapterId)) return false;
      seen.add(chapter.chapterId);
      return true;
    })
    .sort((a, b) => a.seq - b.seq);
}

export default function NovelReaderScreen() {
  const appColors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{
    chapterId?: string | string[];
    novelId?: string | string[];
    novelTitle?: string | string[];
    detailPath?: string | string[];
    seq?: string | string[];
    resume?: string | string[];
  }>();
  const chapterId = firstParam(params.chapterId);
  const requestedNovelId = firstParam(params.novelId);
  const requestedNovelTitle = firstParam(params.novelTitle);
  const detailPath = firstParam(params.detailPath);
  const requestedSequence = Number(firstParam(params.seq)) || 1;
  const resumeOnOpen = firstParam(params.resume) === '1';
  const [settings, setSettings] = useState<NovelReaderSettings>(DEFAULT_NOVEL_READER_SETTINGS);
  const [settingsReady, setSettingsReady] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(0);
  const [saveNotice, setSaveNotice] = useState('');
  const [resumeReady, setResumeReady] = useState(false);
  const [savedProgress, setSavedProgress] = useState<{ chapterId: string; scrollY: number } | null>(null);
  const scrollRef = useRef<React.ElementRef<typeof ScrollView>>(null);
  const scrollSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestScrollY = useRef(0);

  useEffect(() => {
    let active = true;
    void loadNovelReaderSettings().then((value) => {
      if (!active) return;
      setSettings(value);
      setSettingsReady(true);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (settingsReady) void saveNovelReaderSettings(settings).catch(() => undefined);
  }, [settings, settingsReady]);

  const chapterQuery = useQuery({
    queryKey: ['novels', 'chapter-content', chapterId],
    queryFn: async ({ signal }): Promise<ReaderChapter> => {
      const saved = await getOfflineChapter(chapterId);
      if (saved) return { ...saved.chapter, isOfflineCopy: true };
      const content: NovelChapterContent = await novelsApi.getChapter(chapterId, signal);
      return { ...content, isOfflineCopy: false };
    },
    enabled: !!chapterId,
    staleTime: 30 * 60_000,
    retry: false,
  });
  const chapter = chapterQuery.data;
  const novelId = String(chapter?.novelId || requestedNovelId);
  const sequence = Number(chapter?.seq) || requestedSequence;
  const resolvedNovelId = String(chapter?.novelId || requestedNovelId);
  const currentPage = Math.max(1, Math.ceil(sequence / CHAPTER_PAGE_SIZE));

  const pageQuery = useQuery({
    queryKey: ['novels', 'reader-chapters', novelId, currentPage],
    queryFn: async ({ signal }) => {
      try {
        return await novelsApi.getChapters(novelId, 'ASC', currentPage, CHAPTER_PAGE_SIZE, signal);
      } catch (error) {
        const offline = await getOfflineNovelById(novelId);
        if (offline) {
          return {
            chapterList: offline.chapters,
            pager: { hasMore: false, nextPage: '', page: '1', perPage: offline.chapters.length, totalCount: offline.chapters.length },
          };
        }
        throw error;
      }
    },
    enabled: !!novelId,
    staleTime: 30 * 60_000,
    retry: false,
  });
  const previousPageQuery = useQuery({
    queryKey: ['novels', 'reader-chapters', novelId, currentPage - 1],
    queryFn: async ({ signal }) => {
      try {
        return await novelsApi.getChapters(novelId, 'ASC', currentPage - 1, CHAPTER_PAGE_SIZE, signal);
      } catch {
        const offline = await getOfflineNovelById(novelId);
        if (offline) return { chapterList: offline.chapters, pager: { hasMore: false, nextPage: '', page: '1', perPage: offline.chapters.length, totalCount: offline.chapters.length } };
        throw new Error('Chapter navigation is unavailable.');
      }
    },
    enabled: !!novelId && currentPage > 1,
    staleTime: 30 * 60_000,
    retry: false,
  });
  const nextPageQuery = useQuery({
    queryKey: ['novels', 'reader-chapters', novelId, currentPage + 1],
    queryFn: async ({ signal }) => {
      try {
        return await novelsApi.getChapters(novelId, 'ASC', currentPage + 1, CHAPTER_PAGE_SIZE, signal);
      } catch {
        const offline = await getOfflineNovelById(novelId);
        if (offline) return { chapterList: offline.chapters, pager: { hasMore: false, nextPage: '', page: '1', perPage: offline.chapters.length, totalCount: offline.chapters.length } };
        throw new Error('Chapter navigation is unavailable.');
      }
    },
    enabled: !!novelId && !!pageQuery.data?.pager?.hasMore,
    staleTime: 30 * 60_000,
    retry: false,
  });
  const chapters = useMemo(() => uniqueChapters([
    previousPageQuery.data?.chapterList,
    pageQuery.data?.chapterList,
    nextPageQuery.data?.chapterList,
  ]), [nextPageQuery.data?.chapterList, pageQuery.data?.chapterList, previousPageQuery.data?.chapterList]);
  const currentIndex = chapters.findIndex((item) => item.chapterId === chapterId);
  const previousChapter = currentIndex > 0 ? chapters[currentIndex - 1] : undefined;
  const nextChapter = currentIndex >= 0 ? chapters[currentIndex + 1] : undefined;
  const palette = THEME_COLORS[settings.theme];
  const cleanText = useMemo(() => cleanNovelText(chapter?.content || ''), [chapter?.content]);
  const chapterTitle = chapter?.chapterName || 'Chapter';
  const progress = contentHeight > viewportHeight
    ? Math.max(0, Math.min(100, (scrollProgress / (contentHeight - viewportHeight)) * 100))
    : 0;

  useEffect(() => {
    let active = true;
    setResumeReady(!resumeOnOpen);
    setSavedProgress(null);
    if (resumeOnOpen && resolvedNovelId) {
      void getNovelReadingProgress(resolvedNovelId).then((saved) => {
        if (!active) return;
        setSavedProgress(saved ? { chapterId: saved.chapterId, scrollY: saved.scrollY } : null);
        setResumeReady(true);
      });
    }
    return () => { active = false; };
  }, [chapterId, resolvedNovelId, resumeOnOpen]);

  const persistReadingPosition = (scrollY: number) => {
    if (!chapter || !resolvedNovelId) return Promise.resolve();
    return saveNovelReadingProgress({
      novelId: resolvedNovelId,
      chapterId: chapter.chapterId,
      seq: sequence,
      chapterTitle,
      novelTitle: requestedNovelTitle || 'Novel',
      detailPath,
      scrollY,
      updatedAt: Date.now(),
    }).catch(() => undefined);
  };

  useEffect(() => {
    if (!chapter || !resumeReady) return;
    const initialScroll = savedProgress?.chapterId === chapterId ? savedProgress.scrollY : 0;
    latestScrollY.current = initialScroll;
    if (initialScroll > 0) requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: initialScroll, animated: false }));
  }, [chapter, chapterId, resumeReady, savedProgress]);

  useEffect(() => () => {
    if (scrollSaveTimer.current) clearTimeout(scrollSaveTimer.current);
    if (chapter) void persistReadingPosition(latestScrollY.current);
  }, [chapterId, chapter, resolvedNovelId]);

  const navigateChapter = async (target?: NovelChapter) => {
    if (!target) return;
    if (scrollSaveTimer.current) {
      clearTimeout(scrollSaveTimer.current);
      scrollSaveTimer.current = null;
    }
    await persistReadingPosition(latestScrollY.current);
    router.replace({
      pathname: '/novel-reader/[chapterId]',
      params: {
        chapterId: target.chapterId,
        novelId,
        novelTitle: requestedNovelTitle,
        detailPath,
        seq: String(target.seq),
        resume: '0',
      },
    } as never);
    setScrollProgress(0);
    latestScrollY.current = 0;
  };

  const saveCurrentChapter = async () => {
    if (!chapter || !novelId || chapter.isOfflineCopy) return;
    setSaveNotice('');
    try {
      const offlineNovel = await getOfflineNovelById(novelId);
      const novel = offlineNovel?.novel || {
        novelId,
        title: requestedNovelTitle || 'Saved novel',
        detailPath,
      };
      await saveOfflineNovelChapter(novel, chapter);
      setSaveNotice('This chapter is now available offline.');
    } catch {
      setSaveNotice('Could not save this chapter. Check device storage and try again.');
    }
  };

  if (!chapterId || (chapterQuery.isLoading && !chapter)) {
    return (
      <View style={{ flex: 1, backgroundColor: palette.background, justifyContent: 'center' }}>
        <ActivityIndicator color={palette.accent} />
        <Text style={{ color: palette.muted, textAlign: 'center', fontSize: 11, marginTop: 11 }}>Opening chapter…</Text>
      </View>
    );
  }
  if (chapterQuery.isError || !chapter) {
    return (
      <View style={{ flex: 1, backgroundColor: palette.background, alignItems: 'center', justifyContent: 'center', padding: 28 }}>
        <Ionicons name="cloud-offline-outline" size={35} color={palette.muted} />
        <Text style={{ color: palette.foreground, fontFamily: 'Outfit_700Bold', fontSize: 17, marginTop: 13 }}>Chapter unavailable</Text>
        <Text style={{ color: palette.muted, textAlign: 'center', fontSize: 11, lineHeight: 17, marginTop: 7 }}>Connect to the internet or save this chapter before going offline.</Text>
        <Pressable onPress={() => void chapterQuery.refetch()} accessibilityRole="button" style={{ marginTop: 18, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 14, backgroundColor: palette.accent }}>
          <Text style={{ color: '#fff', fontFamily: 'Outfit_600SemiBold', fontSize: 11 }}>Try again</Text>
        </Pressable>
        <Pressable onPress={() => router.back()} accessibilityRole="button" style={{ padding: 12, marginTop: 3 }}>
          <Text style={{ color: palette.muted, fontSize: 11 }}>Back to novel</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: palette.background }}>
      <View style={{ paddingTop: insets.top + 4, backgroundColor: palette.background, borderBottomWidth: 1, borderBottomColor: `${palette.muted}33` }}>
        <View style={{ height: 3, backgroundColor: `${palette.muted}33` }}>
          <View style={{ width: `${progress}%`, height: '100%', backgroundColor: palette.accent }} />
        </View>
        <View style={{ minHeight: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, gap: 7 }}>
          <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Back to novel" style={{ width: 37, height: 37, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="arrow-back" size={20} color={palette.foreground} />
          </Pressable>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text numberOfLines={1} style={{ color: palette.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 11 }}>{requestedNovelTitle || 'Novel reader'}</Text>
            <Text numberOfLines={1} style={{ color: palette.muted, fontSize: 9, marginTop: 2 }}>{chapterTitle}{chapter.isOfflineCopy ? ' · Offline' : ''}</Text>
          </View>
          <Pressable
            onPress={() => void saveCurrentChapter()}
            accessibilityRole="button"
            accessibilityLabel={chapter.isOfflineCopy ? 'Chapter saved offline' : 'Save chapter offline'}
            testID="reader-save-chapter"
            style={{ width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }}
          >
            <Ionicons name={chapter.isOfflineCopy ? 'cloud-done' : 'cloud-download-outline'} size={18} color={chapter.isOfflineCopy ? '#68d391' : palette.foreground} />
          </Pressable>
          <Pressable onPress={() => setSettingsOpen(true)} accessibilityRole="button" accessibilityLabel="Reader settings" testID="reader-settings" style={{ width: 36, height: 36, borderRadius: 13, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="options-outline" size={19} color={palette.foreground} />
          </Pressable>
        </View>
      </View>

      {saveNotice ? (
        <Pressable onPress={() => setSaveNotice('')} style={{ paddingHorizontal: 16, paddingVertical: 8, backgroundColor: `${palette.accent}20` }}>
          <Text style={{ color: palette.foreground, fontSize: 10, textAlign: 'center' }}>{saveNotice}</Text>
        </Pressable>
      ) : null}

      <ScrollView
        ref={scrollRef}
        key={chapterId}
        scrollEnabled={resumeReady}
        contentContainerStyle={{ paddingHorizontal: 22, paddingTop: 26, paddingBottom: insets.bottom + 40 }}
        onScroll={(event) => {
          const y = Math.max(0, event.nativeEvent.contentOffset.y);
          latestScrollY.current = y;
          setScrollProgress(y);
          if (resumeReady && chapter) {
            if (scrollSaveTimer.current) clearTimeout(scrollSaveTimer.current);
            scrollSaveTimer.current = setTimeout(() => void persistReadingPosition(y), 700);
          }
        }}
        onContentSizeChange={(_, height) => {
          setContentHeight(height);
          if (resumeReady && savedProgress?.chapterId === chapterId && savedProgress.scrollY > 0) {
            requestAnimationFrame(() => scrollRef.current?.scrollTo({ y: savedProgress.scrollY, animated: false }));
          }
        }}
        onLayout={(event) => setViewportHeight(event.nativeEvent.layout.height)}
        scrollEventThrottle={100}
      >
        <Text style={{ color: palette.accent, fontFamily: 'Outfit_600SemiBold', fontSize: 9, letterSpacing: 1.1 }}>
          CHAPTER {chapter.seq || requestedSequence}
        </Text>
        <Text style={{ color: palette.foreground, fontFamily: settings.font === 'serif' ? 'Georgia' : 'Outfit_600SemiBold', fontSize: 24, lineHeight: 31, marginTop: 8, marginBottom: 22 }}>
          {chapterTitle}
        </Text>
        <Text
          selectable
          style={{
            color: palette.foreground,
            fontFamily: settings.font === 'serif' ? 'Georgia' : 'Outfit_400Regular',
            fontSize: settings.fontSize,
            lineHeight: settings.fontSize * settings.lineHeight,
            letterSpacing: settings.font === 'serif' ? 0.12 : 0,
          }}
        >
          {cleanText}
        </Text>
        <View style={{ height: 1, backgroundColor: `${palette.muted}33`, marginTop: 27, marginBottom: 16 }} />
        <Text style={{ color: palette.muted, textAlign: 'center', fontSize: 9, marginBottom: 12 }}>
          {chapter.totalWords ? `${chapter.totalWords.toLocaleString()} words` : 'End of chapter'}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
          <ReaderNavigationButton label="Previous" icon="chevron-back" disabled={!previousChapter} onPress={() => void navigateChapter(previousChapter)} />
          <ReaderNavigationButton label="Next chapter" icon="chevron-forward" disabled={!nextChapter} onPress={() => void navigateChapter(nextChapter)} primary />
        </View>
        {!previousChapter && !nextChapter ? (
          <Text style={{ color: palette.muted, textAlign: 'center', fontSize: 9, marginTop: 10 }}>Chapter navigation will appear when the chapter list is available.</Text>
        ) : null}
      </ScrollView>

      {settingsOpen ? (
        <ReaderSettingsSheet
          settings={settings}
          onChange={(partial) => setSettings((current) => ({ ...current, ...partial }))}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}
    </View>
  );
}

function ReaderNavigationButton({
  label,
  icon,
  disabled,
  primary,
  onPress,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  disabled: boolean;
  primary?: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => ({ flex: 1, height: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 14, borderWidth: primary ? 0 : 1, borderColor: colors.border, backgroundColor: primary ? colors.primary : colors.card, opacity: disabled ? 0.35 : pressed ? 0.78 : 1 })}
    >
      {icon === 'chevron-back' ? <Ionicons name={icon} size={15} color={primary ? '#fff' : colors.foreground} /> : null}
      <Text style={{ color: primary ? '#fff' : colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>{label}</Text>
      {icon === 'chevron-forward' ? <Ionicons name={icon} size={15} color="#fff" /> : null}
    </Pressable>
  );
}

function ReaderSettingsSheet({
  settings,
  onChange,
  onClose,
}: {
  settings: NovelReaderSettings;
  onChange: (partial: Partial<NovelReaderSettings>) => void;
  onClose: () => void;
}) {
  const appColors = useColors();
  const insets = useSafeAreaInsets();
  const setTheme = (theme: NovelReaderTheme) => onChange({ theme });
  const setFont = (font: NovelReaderFont) => onChange({ font });
  return (
    <View style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,.6)' }}>
      <Pressable onPress={onClose} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} accessibilityRole="button" accessibilityLabel="Close reader settings" />
      <View style={{ padding: 19, paddingBottom: Math.max(20, insets.bottom + 10), borderTopLeftRadius: 26, borderTopRightRadius: 26, backgroundColor: appColors.card, borderWidth: 1, borderColor: appColors.border }}>
        <View style={{ width: 35, height: 4, borderRadius: 3, backgroundColor: appColors.border, alignSelf: 'center', marginBottom: 16 }} />
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text style={{ color: appColors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 16 }}>Reading settings</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Done"><Ionicons name="close" size={20} color={appColors.foreground} /></Pressable>
        </View>
        <Text style={{ color: appColors.mutedForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 9, letterSpacing: 1, marginTop: 19, marginBottom: 8 }}>PAGE COLOR</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(['dark', 'sepia', 'light'] as const).map((theme) => {
            const selected = settings.theme === theme;
            const palette = THEME_COLORS[theme];
            return (
              <Pressable key={theme} onPress={() => setTheme(theme)} accessibilityRole="button" accessibilityState={{ selected }} style={{ flex: 1, alignItems: 'center', gap: 5, paddingVertical: 10, borderRadius: 13, backgroundColor: palette.background, borderWidth: 2, borderColor: selected ? palette.accent : appColors.border }}>
                <View style={{ width: 28, height: 5, borderRadius: 3, backgroundColor: palette.foreground }} />
                <Text style={{ color: palette.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 9, textTransform: 'capitalize' }}>{theme}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={{ color: appColors.mutedForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 9, letterSpacing: 1, marginTop: 17, marginBottom: 8 }}>TYPEFACE</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(['serif', 'sans'] as const).map((font) => {
            const selected = settings.font === font;
            return (
              <Pressable key={font} onPress={() => setFont(font)} accessibilityRole="button" accessibilityState={{ selected }} style={{ flex: 1, height: 39, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 7, borderRadius: 12, backgroundColor: selected ? 'rgba(228,17,17,.12)' : appColors.background, borderWidth: 1, borderColor: selected ? appColors.primary : appColors.border }}>
                <Text style={{ color: appColors.foreground, fontFamily: font === 'serif' ? 'Georgia' : 'Outfit_600SemiBold', fontSize: 15 }}>Aa</Text>
                <Text style={{ color: appColors.mutedForeground, fontFamily: 'Outfit_500Medium', fontSize: 9, textTransform: 'capitalize' }}>{font}</Text>
              </Pressable>
            );
          })}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 18 }}>
          <Text style={{ color: appColors.mutedForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 9, letterSpacing: 1 }}>TEXT SIZE</Text>
          <Text style={{ color: appColors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>{settings.fontSize} px</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 7 }}>
          <AdjustButton label="A−" onPress={() => onChange({ fontSize: Math.max(15, settings.fontSize - 1) })} />
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={{ color: appColors.foreground, fontFamily: settings.font === 'serif' ? 'Georgia' : 'Outfit_400Regular', fontSize: settings.fontSize }}>Reading sample</Text>
          </View>
          <AdjustButton label="A+" onPress={() => onChange({ fontSize: Math.min(30, settings.fontSize + 1) })} />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 16 }}>
          <Text style={{ color: appColors.mutedForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 9, letterSpacing: 1 }}>LINE SPACING</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
            <AdjustButton label="−" onPress={() => onChange({ lineHeight: Math.max(1.45, Number((settings.lineHeight - 0.1).toFixed(2))) })} />
            <Text style={{ width: 27, textAlign: 'center', color: appColors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>{settings.lineHeight.toFixed(1)}</Text>
            <AdjustButton label="+" onPress={() => onChange({ lineHeight: Math.min(2.2, Number((settings.lineHeight + 0.1).toFixed(2))) })} />
          </View>
        </View>
      </View>
    </View>
  );
}

function AdjustButton({ label, onPress }: { label: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={{ width: 39, height: 35, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border }}>
      <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 12 }}>{label}</Text>
    </Pressable>
  );
}
