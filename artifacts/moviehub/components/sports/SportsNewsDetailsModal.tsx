import React from 'react';
import {
  ActivityIndicator,
  Linking,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import { getSportsNewsDetail, SportsNewsItem } from '@/lib/sports';

function cleanArticleText(value: string): string {
  return value
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p\s*>/gi, '\n\n')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export default function SportsNewsDetailsModal({
  visible,
  news,
  onClose,
}: {
  visible: boolean;
  news: SportsNewsItem | null;
  onClose: () => void;
}) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const detailQuery = useQuery({
    queryKey: ['sports', 'news-detail', news?.id],
    queryFn: ({ signal }) => {
      if (!news) throw new Error('Story not selected.');
      return getSportsNewsDetail(news, signal);
    },
    enabled: visible && !!news,
    staleTime: 60_000,
    refetchOnMount: 'always',
    refetchOnReconnect: true,
    retry: 1,
  });

  if (!news) return null;
  const detail = detailQuery.data;
  const body = cleanArticleText(detail?.text || '');
  const imageUrl = detail?.imageUrl || news.imageUrl;
  const publishedAt = detail?.publishedAt || news.publishedAt;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.screen, { backgroundColor: colors.background, paddingTop: insets.top }]}>
        <View style={[styles.topBar, { borderBottomColor: colors.border }]}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close sports story" hitSlop={8} style={styles.iconButton}>
            <Ionicons name="chevron-back" size={22} color={colors.foreground} />
          </Pressable>
          <Text style={[styles.topHeading, { color: colors.foreground }]}>Sports news</Text>
          <View style={styles.iconButton} />
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 18) + 24 }}>
          {imageUrl ? (
            <Image source={{ uri: imageUrl }} contentFit="cover" cachePolicy="disk" style={styles.cover} />
          ) : (
            <View style={[styles.coverPlaceholder, { backgroundColor: colors.card }]}>
              <Ionicons name="newspaper-outline" size={30} color={colors.mutedForeground} />
            </View>
          )}
          <View style={styles.content}>
            <Text style={[styles.eyebrow, { color: colors.primary }]}>
              {publishedAt ? new Date(publishedAt).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' }) : 'LATEST SPORTS'}
            </Text>
            <Text style={[styles.title, { color: colors.foreground }]}>{detail?.title || news.title}</Text>
            {detailQuery.isLoading ? (
              <View style={styles.loading}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={[styles.helper, { color: colors.mutedForeground }]}>Loading story…</Text>
              </View>
            ) : detailQuery.isError ? (
              <Text style={[styles.helper, { color: colors.mutedForeground }]}>
                This story is temporarily unavailable. Try again in a moment.
              </Text>
            ) : (
              <Text selectable style={[styles.body, { color: colors.foreground }]}>{body || 'The article text is not available.'}</Text>
            )}
            {detail?.sourceUrl ? (
              <Pressable
                onPress={() => void Linking.openURL(detail.sourceUrl)}
                accessibilityRole="link"
                style={[styles.sourceButton, { borderColor: colors.border }]}
              >
                <Text style={[styles.sourceLabel, { color: colors.foreground }]}>Open original story</Text>
                <Ionicons name="open-outline" size={15} color={colors.mutedForeground} />
              </Pressable>
            ) : null}
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  topBar: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, paddingHorizontal: 16 },
  iconButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  topHeading: { fontFamily: 'Outfit_700Bold', fontSize: 15 },
  cover: { width: '100%', height: 230 },
  coverPlaceholder: { width: '100%', height: 170, alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 20, paddingTop: 20 },
  eyebrow: { fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 1.2 },
  title: { marginTop: 8, fontFamily: 'Outfit_800ExtraBold', fontSize: 22, lineHeight: 29 },
  body: { marginTop: 18, fontFamily: 'Outfit_400Regular', fontSize: 14, lineHeight: 23 },
  loading: { marginTop: 20, flexDirection: 'row', alignItems: 'center', gap: 8 },
  helper: { marginTop: 18, fontFamily: 'Outfit_400Regular', fontSize: 12, lineHeight: 18 },
  sourceButton: { marginTop: 22, minHeight: 44, borderWidth: 1, borderRadius: 13, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sourceLabel: { fontFamily: 'Outfit_600SemiBold', fontSize: 12 },
});
