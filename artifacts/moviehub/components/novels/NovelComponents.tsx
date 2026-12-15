import React from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import Animated, { FadeInDown } from 'react-native-reanimated';
import { useColors } from '@/hooks/useColors';
import type { Novel } from '@/lib/novelsApi';

export function NovelPoster({
  novel,
  onPress,
  width = 124,
}: {
  novel: Novel;
  onPress: () => void;
  width?: number;
}) {
  const colors = useColors();
  const cover = novel.cover?.url;
  return (
    <Animated.View entering={FadeInDown.duration(240)}>
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={`Open ${novel.title}`}
        testID={`novel-card-${novel.novelId}`}
        style={({ pressed }) => ({
          width,
          marginRight: 12,
          opacity: pressed ? 0.78 : 1,
          transform: [{ scale: pressed ? 0.97 : 1 }],
        })}
      >
        <View style={{ width, height: width * 1.42, borderRadius: 15, overflow: 'hidden', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
          {cover ? (
            <Image source={{ uri: cover }} contentFit="cover" cachePolicy="disk" transition={180} style={{ width: '100%', height: '100%' }} />
          ) : (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="book-outline" size={31} color={colors.mutedForeground} />
            </View>
          )}
          {!!novel.score && (
            <View style={{ position: 'absolute', top: 7, left: 7, flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 4, borderRadius: 9, backgroundColor: 'rgba(10,10,10,.78)' }}>
              <Ionicons name="star" size={10} color="#ffc65c" />
              <Text style={{ color: '#fff', fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>{novel.score}</Text>
            </View>
          )}
        </View>
        <Text numberOfLines={2} style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 12, lineHeight: 16, marginTop: 7 }}>
          {novel.title}
        </Text>
        <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontFamily: 'Outfit_400Regular', fontSize: 10, marginTop: 3 }}>
          {novel.author || novel.novelStatusDesc || 'Novel'}
        </Text>
      </Pressable>
    </Animated.View>
  );
}

export function NovelRail({
  title,
  subtitle,
  novels,
  onOpen,
  action,
  actionLabel,
}: {
  title: string;
  subtitle?: string;
  novels: Novel[];
  onOpen: (novel: Novel) => void;
  action?: () => void;
  actionLabel?: string;
}) {
  const colors = useColors();
  if (!novels.length) return null;
  return (
    <View style={{ marginTop: 25 }}>
      <View style={{ paddingHorizontal: 18, marginBottom: 11, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <View style={{ flex: 1, paddingRight: 12 }}>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 17 }}>{title}</Text>
          {subtitle ? <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 3 }}>{subtitle}</Text> : null}
        </View>
        {action && (
          <Pressable onPress={action} accessibilityRole="button" style={{ paddingVertical: 4 }}>
            <Text style={{ color: colors.primary, fontFamily: 'Outfit_600SemiBold', fontSize: 11 }}>{actionLabel || 'View all'}</Text>
          </Pressable>
        )}
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 18 }}>
        {novels.map((novel) => <NovelPoster key={novel.novelId} novel={novel} onPress={() => onOpen(novel)} />)}
      </ScrollView>
    </View>
  );
}

export function NovelLoading({ label = 'Loading stories…' }: { label?: string }) {
  const colors = useColors();
  return (
    <View style={{ minHeight: 112, alignItems: 'center', justifyContent: 'center', gap: 9, padding: 20 }}>
      <ActivityIndicator color={colors.primary} />
      <Text style={{ color: colors.mutedForeground, fontFamily: 'Outfit_500Medium', fontSize: 11 }}>{label}</Text>
    </View>
  );
}

export function NovelError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  const colors = useColors();
  return (
    <View style={{ margin: 18, padding: 17, borderRadius: 17, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, alignItems: 'center' }}>
      <Ionicons name="cloud-offline-outline" size={24} color={colors.mutedForeground} />
      <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 13, marginTop: 8 }}>Couldn’t load novels</Text>
      <Text style={{ color: colors.mutedForeground, fontSize: 10, textAlign: 'center', lineHeight: 15, marginTop: 5 }}>{message}</Text>
      <Pressable onPress={onRetry} accessibilityRole="button" style={{ paddingHorizontal: 16, paddingVertical: 8, marginTop: 11, borderRadius: 13, backgroundColor: colors.primary }}>
        <Text style={{ color: colors.primaryForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>Try again</Text>
      </Pressable>
    </View>
  );
}

export function NovelEmpty({
  title,
  subtitle,
  icon = 'book-outline',
}: {
  title: string;
  subtitle: string;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  const colors = useColors();
  return (
    <View style={{ minHeight: 145, alignItems: 'center', justifyContent: 'center', padding: 24 }}>
      <Ionicons name={icon} size={31} color={colors.mutedForeground} />
      <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 13, marginTop: 8 }}>{title}</Text>
      <Text style={{ color: colors.mutedForeground, fontSize: 10, textAlign: 'center', lineHeight: 15, marginTop: 5 }}>{subtitle}</Text>
    </View>
  );
}

