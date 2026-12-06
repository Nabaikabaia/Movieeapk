import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StatusBar, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import {
  loadDailyRecommendationPicks,
} from '@/lib/dailyRecommendationNotifications';
import {
  selectDailyRecommendationForDay,
  type DailyRecommendationPick,
} from '@/lib/dailyRecommendationNotificationCore';

function getLocalDayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export default function DailyPicksScreen() {
  const colors = useColors();
  const router = useRouter();
  const [picks, setPicks] = useState<DailyRecommendationPick[]>([]);
  const [loading, setLoading] = useState(true);

  const loadPicks = useCallback(async () => {
    setLoading(true);
    try {
      setPicks(await loadDailyRecommendationPicks());
    } catch {
      setPicks([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPicks();
  }, [loadPicks]);

  const orderedPicks = useMemo(() => {
    const featured = selectDailyRecommendationForDay(picks, getLocalDayKey(new Date()));
    return featured ? [featured, ...picks.filter((pick) => pick.subjectId !== featured.subjectId)] : picks;
  }, [picks]);

  const openMovie = (pick: DailyRecommendationPick) => {
    router.push({ pathname: '/movie', params: { id: pick.subjectId, detailPath: pick.detailPath } });
  };

  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: '#080b11' }}>
      <StatusBar barStyle="light-content" />
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingTop: 8, paddingBottom: 14 }}>
        <Pressable
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          testID="daily-picks-back"
          style={{ width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,.08)' }}
        >
          <Ionicons name="arrow-back" size={20} color="#fff" />
        </Pressable>
        <View style={{ flex: 1, marginLeft: 14 }}>
          <Text style={{ color: colors.primary, fontSize: 10, fontFamily: 'Outfit_700Bold', letterSpacing: 1.6 }}>
            PICKED FOR YOU
          </Text>
          <Text style={{ color: '#fff', fontSize: 23, fontFamily: 'Outfit_800ExtraBold', marginTop: 2 }}>
            Today’s movies
          </Text>
        </View>
        <Ionicons name="sparkles-outline" size={21} color={colors.primary} />
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 30 }}>
        <Text style={{ color: 'rgba(255,255,255,.64)', fontSize: 12, lineHeight: 18, marginBottom: 17 }}>
          Recommendations based on your recent searches, preferences, and watch history.
        </Text>

        {loading ? (
          <View style={{ paddingVertical: 60, alignItems: 'center', gap: 12 }}>
            <ActivityIndicator color={colors.primary} />
            <Text style={{ color: 'rgba(255,255,255,.66)', fontSize: 12 }}>Loading your saved picks…</Text>
          </View>
        ) : orderedPicks.length ? orderedPicks.map((pick, index) => (
          <Pressable
            key={pick.subjectId}
            onPress={() => openMovie(pick)}
            accessibilityRole="button"
            accessibilityLabel={`Open ${pick.title}. ${pick.description || 'Personalized movie pick.'}`}
            testID={`daily-pick-${pick.subjectId}`}
            style={({ pressed }) => ({
              flexDirection: 'row',
              gap: 14,
              padding: 12,
              marginBottom: 11,
              borderRadius: 18,
              borderWidth: 1,
              borderColor: index === 0 ? 'rgba(228,17,17,.36)' : 'rgba(255,255,255,.09)',
              backgroundColor: index === 0 ? 'rgba(228,17,17,.08)' : 'rgba(255,255,255,.035)',
              opacity: pressed ? 0.78 : 1,
            })}
          >
            {pick.imageUrl ? (
              <Image
                source={{ uri: pick.imageUrl }}
                contentFit="cover"
                transition={180}
                style={{ width: 90, height: 124, borderRadius: 12, backgroundColor: '#171c25' }}
              />
            ) : (
              <View style={{ width: 90, height: 124, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: '#171c25' }}>
                <Ionicons name="film-outline" size={24} color="rgba(255,255,255,.45)" />
              </View>
            )}
            <View style={{ flex: 1, justifyContent: 'center', paddingVertical: 3 }}>
              {index === 0 ? (
                <Text style={{ color: colors.primary, fontSize: 9, fontFamily: 'Outfit_700Bold', letterSpacing: 1.2, marginBottom: 5 }}>
                  TODAY’S FEATURED PICK
                </Text>
              ) : null}
              <Text numberOfLines={2} style={{ color: '#fff', fontSize: 15, lineHeight: 20, fontFamily: 'Outfit_700Bold' }}>
                {pick.title}
              </Text>
              <Text numberOfLines={4} style={{ color: 'rgba(255,255,255,.64)', fontSize: 11, lineHeight: 16, marginTop: 7 }}>
                {pick.description || 'Selected from your personalized movie recommendations.'}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 }}>
                {pick.releaseDate ? <Text style={{ color: 'rgba(255,255,255,.46)', fontSize: 10 }}>{pick.releaseDate.slice(0, 4)}</Text> : null}
                {pick.rating ? (
                  <Text style={{ color: '#ffd76a', fontSize: 10, fontFamily: 'Outfit_600SemiBold' }}>
                    ★ {pick.rating}
                  </Text>
                ) : null}
                <View style={{ flex: 1 }} />
                <Ionicons name="chevron-forward" size={16} color={colors.primary} />
              </View>
            </View>
          </Pressable>
        )) : (
          <View style={{ padding: 24, borderRadius: 20, borderWidth: 1, borderColor: 'rgba(255,255,255,.1)', backgroundColor: 'rgba(255,255,255,.035)', alignItems: 'center' }}>
            <Ionicons name="sparkles-outline" size={30} color={colors.primary} />
            <Text style={{ color: '#fff', fontSize: 16, fontFamily: 'Outfit_700Bold', marginTop: 12, textAlign: 'center' }}>
              Your picks are not ready yet
            </Text>
            <Text style={{ color: 'rgba(255,255,255,.62)', fontSize: 12, lineHeight: 18, marginTop: 6, textAlign: 'center' }}>
              Open Home while connected to refresh recommendations. Your latest picks will be saved here for the notification.
            </Text>
            <Pressable
              onPress={() => router.replace('/(tabs)')}
              accessibilityRole="button"
              testID="daily-picks-open-home"
              style={{ marginTop: 16, borderRadius: 13, paddingHorizontal: 18, paddingVertical: 11, backgroundColor: colors.primary }}
            >
              <Text style={{ color: '#fff', fontSize: 12, fontFamily: 'Outfit_700Bold' }}>Go to Home</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
