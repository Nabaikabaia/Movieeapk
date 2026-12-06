import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';

export type DownloadStartedSummary = {
  itemCount: number;
  itemKind: 'movie' | 'episode';
  details?: string;
};

type DownloadStartedSheetProps = {
  summary: DownloadStartedSummary | null;
  onClose: () => void;
  onViewDownloads: () => void;
};

export default function DownloadStartedSheet({
  summary,
  onClose,
  onViewDownloads,
}: DownloadStartedSheetProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();

  const title = summary?.itemKind === 'movie'
    ? 'Movie added to Downloads'
    : `${summary?.itemCount || 0} episode${summary?.itemCount === 1 ? '' : 's'} added`;
  const subtitle = summary?.itemKind === 'movie'
    ? 'Your movie is downloading.'
    : 'Your episodes are downloading.';

  return (
    <Modal
      visible={!!summary}
      transparent
      animationType="slide"
      statusBarTranslucent
      onRequestClose={onClose}
    >
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,.68)' }}>
        <Pressable
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close download confirmation"
          style={StyleSheet.absoluteFill}
        />
        <View
          testID="download-started-sheet"
          style={{
            width: '100%',
            maxWidth: 560,
            alignSelf: 'center',
            paddingHorizontal: 22,
            paddingTop: 10,
            paddingBottom: Math.max(insets.bottom, 18),
            borderTopLeftRadius: 28,
            borderTopRightRadius: 28,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.background,
          }}
        >
          <View style={{ alignSelf: 'center', width: 38, height: 4, borderRadius: 2, backgroundColor: colors.border, marginBottom: 19 }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13 }}>
            <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: `${colors.primary}20`, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="checkmark-circle" size={27} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 9, letterSpacing: 1.5 }}>DOWNLOAD STARTED</Text>
              <Text accessibilityLiveRegion="polite" style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 18, marginTop: 4 }}>
                {title}
              </Text>
            </View>
          </View>

          <View style={{ marginTop: 18, padding: 14, borderRadius: 17, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 9 }}>
              <Ionicons name="cloud-download-outline" size={17} color={colors.primary} style={{ marginTop: 1 }} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>{subtitle}</Text>
                <Text style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 17, marginTop: 4 }}>
                  Follow progress, pause, or cancel it from Downloads.
                </Text>
                {summary?.details ? (
                  <Text style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 17, marginTop: 9 }}>
                    {summary.details}
                  </Text>
                ) : null}
              </View>
            </View>
          </View>

          <Pressable
            onPress={() => {
              onClose();
              onViewDownloads();
            }}
            accessibilityRole="button"
            accessibilityLabel="View Downloads"
            testID="download-success-view-downloads"
            style={({ pressed }) => ({
              minHeight: 50,
              borderRadius: 16,
              marginTop: 17,
              backgroundColor: colors.primary,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 9,
              opacity: pressed ? 0.82 : 1,
            })}
          >
            <Ionicons name="download-outline" size={18} color={colors.primaryForeground} />
            <Text style={{ color: colors.primaryForeground, fontFamily: 'Outfit_700Bold', fontSize: 13 }}>View Downloads</Text>
          </Pressable>
          <Pressable
            onPress={onClose}
            accessibilityRole="button"
            testID="download-success-keep-browsing"
            style={({ pressed }) => ({
              minHeight: 46,
              borderRadius: 15,
              marginTop: 8,
              borderWidth: 1,
              borderColor: colors.border,
              backgroundColor: colors.card,
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              opacity: pressed ? 0.76 : 1,
            })}
          >
            <Ionicons name="arrow-back-outline" size={16} color={colors.foreground} />
            <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>Keep browsing</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}
