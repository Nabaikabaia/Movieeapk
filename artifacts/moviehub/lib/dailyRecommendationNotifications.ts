import AsyncStorage from '@react-native-async-storage/async-storage';
import { NativeModules, Platform } from 'react-native';
import {
  DAILY_RECOMMENDATION_NOTIFICATION_HOUR,
  DAILY_RECOMMENDATION_NOTIFICATION_MINUTE,
  DAILY_RECOMMENDATION_PICKS_STORAGE_KEY,
  normalizeDailyRecommendationPicks,
  toDailyRecommendationPicks,
  type DailyRecommendationPick,
} from './dailyRecommendationNotificationCore';
import type { Movie } from './providers';

type NativeDailyRecommendationNotification = {
  scheduleDaily: (picksJson: string, hour: number, minute: number) => Promise<boolean>;
  cancel: () => Promise<boolean>;
};

function getNativeModule(): NativeDailyRecommendationNotification | null {
  return NativeModules.MoviehubDailyRecommendationNotification || null;
}

export function hasNativeDailyRecommendationNotifications(): boolean {
  const module = getNativeModule();
  return Platform.OS === 'android'
    && typeof module?.scheduleDaily === 'function'
    && typeof module?.cancel === 'function';
}

export async function cancelDailyRecommendationNotification(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await getNativeModule()?.cancel();
}

export async function syncDailyRecommendationNotification(
  movies: Movie[],
  enabled: boolean,
): Promise<DailyRecommendationPick[]> {
  if (Platform.OS !== 'android') return [];
  if (!enabled) {
    await cancelDailyRecommendationNotification();
    return [];
  }
  const nativeModule = getNativeModule();
  if (!nativeModule) {
    throw new Error('Daily poster notifications require the installed Moviehub Android app.');
  }

  const picks = toDailyRecommendationPicks(movies);
  if (!picks.length) {
    const cachedPicks = await loadDailyRecommendationPicks();
    if (!cachedPicks.length) {
      await cancelDailyRecommendationNotification();
      return [];
    }
    await nativeModule.scheduleDaily(
      JSON.stringify(cachedPicks),
      DAILY_RECOMMENDATION_NOTIFICATION_HOUR,
      DAILY_RECOMMENDATION_NOTIFICATION_MINUTE,
    );
    return cachedPicks;
  }

  await AsyncStorage.setItem(DAILY_RECOMMENDATION_PICKS_STORAGE_KEY, JSON.stringify(picks));
  await nativeModule.scheduleDaily(
    JSON.stringify(picks),
    DAILY_RECOMMENDATION_NOTIFICATION_HOUR,
    DAILY_RECOMMENDATION_NOTIFICATION_MINUTE,
  );
  return picks;
}

export async function loadDailyRecommendationPicks(): Promise<DailyRecommendationPick[]> {
  const stored = await AsyncStorage.getItem(DAILY_RECOMMENDATION_PICKS_STORAGE_KEY);
  if (!stored) return [];
  try {
    return normalizeDailyRecommendationPicks(JSON.parse(stored));
  } catch {
    return [];
  }
}
