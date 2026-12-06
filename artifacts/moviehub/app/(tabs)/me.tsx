import React, { useCallback, useEffect, useState } from 'react';
import { Alert, AppState, Linking, Platform, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useQueries } from '@tanstack/react-query';
import { useColors } from '@/hooks/useColors';
import AppUpdatesCard from '@/components/AppUpdatesCard';
import NabeesTechFooter from '@/components/NabeesTechFooter';
import { GENRES } from '@/lib/catalog';
import { useDownloads } from '@/lib/Downloads';
import { useFavorites } from '@/lib/Favorites';
import { DownloadNetworkPolicy, useUserPreferences } from '@/lib/UserPreferences';
import { useWatchHistory } from '@/lib/WatchHistory';
import { useHiddenRecommendations } from '@/lib/HiddenRecommendations';
import { enableDownloadNotifications, type DownloadNotificationApi } from '@/lib/downloadNotifications';
import {
  cancelDailyRecommendationNotification,
  hasNativeDailyRecommendationNotifications,
} from '@/lib/dailyRecommendationNotifications';
import { DAILY_RECOMMENDATION_NOTIFICATION_CHANNEL } from '@/lib/dailyRecommendationNotificationCore';
import { useAuth } from '@/lib/AuthContext';
import { formatMatchTime, getLocalDateKey, getMatchStartDate, getMatches } from '@/lib/sports';
import { useSportsMatchAlerts } from '@/lib/SportsMatchAlerts';

const NETWORK_CHOICES: Array<{ value: DownloadNetworkPolicy; label: string; icon: keyof typeof Ionicons.glyphMap }> = [
  { value: 'any', label: 'Any network', icon: 'swap-horizontal-outline' },
  { value: 'wifi', label: 'Wi-Fi only', icon: 'wifi-outline' },
  { value: 'cellular', label: 'Mobile data only', icon: 'cellular-outline' },
];

export default function Me() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const {
    preferences,
    isReady,
    setDownloadNetwork,
    togglePreferredGenre,
    setDownloadCompleteNotifications,
    setDailyRecommendationNotifications,
    setParentalControlsEnabled,
    syncStatus,
    syncConflict,
    retrySync,
    resolveSyncConflict,
  } = useUserPreferences();
  const { user } = useAuth();
  const { items: favorites } = useFavorites();
  const { items: downloads } = useDownloads();
  const { items: watchHistory, remove: removeFromWatchHistory, clear: clearWatchHistory } = useWatchHistory();
  const { items: hiddenRecommendations, isReady: hiddenRecommendationsReady, restore: restoreRecommendation } = useHiddenRecommendations();
  const { alerts: savedMatchAlerts, isReady: matchAlertsReady, removeMatchAlert, reconcileMatches } = useSportsMatchAlerts();
  const [notificationMessage, setNotificationMessage] = useState('');
  const [showNotificationSettings, setShowNotificationSettings] = useState(false);
  const [notificationPermissionGranted, setNotificationPermissionGranted] = useState(false);
  const [dailyNotificationMessage, setDailyNotificationMessage] = useState('');
  const [showDailyNotificationSettings, setShowDailyNotificationSettings] = useState(false);
  const savedMatchAlertItems = Object.values(savedMatchAlerts).sort((left, right) => {
    const leftTime = getMatchStartDate(left)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    const rightTime = getMatchStartDate(right)?.getTime() ?? Number.MAX_SAFE_INTEGER;
    return leftTime - rightTime;
  });
  const savedMatchAlertDates = [...new Set(savedMatchAlertItems.flatMap((alert) => {
    const startDate = getMatchStartDate(alert);
    return startDate ? [getLocalDateKey(startDate)] : [];
  }))];
  const savedMatchAlertQueries = useQueries({
    queries: savedMatchAlertDates.map((date) => ({
      queryKey: ['sports', 'matches', date],
      queryFn: ({ signal }: { signal: AbortSignal }) => getMatches(undefined, date, signal),
      staleTime: 20_000,
      refetchOnMount: 'always' as const,
      refetchOnReconnect: true,
      refetchOnWindowFocus: true,
    })),
  });
  const savedMatchAlertMatches = new Map(
    savedMatchAlertQueries.flatMap((query) => (query.data || []).map((match) => [match.id, match] as const)),
  );
  const savedMatchAlertQueryRevision = savedMatchAlertQueries.map((query) => query.dataUpdatedAt).join(':');
  const savedMatchAlertChecking = !matchAlertsReady || savedMatchAlertQueries.some((query) => query.isFetching);
  const savedMatchAlertDataUnavailable = savedMatchAlertQueries.some((query) => query.isError);
  const savedMatchAlertsMissingData = savedMatchAlertItems.some((alert) => !savedMatchAlertMatches.has(alert.matchId));

  useEffect(() => {
    if (!matchAlertsReady) return;
    for (const query of savedMatchAlertQueries) {
      if (query.isSuccess && query.data) void reconcileMatches(query.data);
    }
  }, [matchAlertsReady, reconcileMatches, savedMatchAlertQueryRevision]);

  const removeSavedMatchAlert = async (matchId: string) => {
    const result = await removeMatchAlert(matchId);
    if (result === 'error') {
      Alert.alert('Could not remove alert', 'The alert could not be removed from this device. Please try again.');
    }
  };

  const refreshNotificationPermission = useCallback(async () => {
    if (Platform.OS === 'web') {
      setNotificationPermissionGranted(false);
      return;
    }
    try {
      const Notifications = await import('expo-notifications');
      const permission = await Notifications.getPermissionsAsync();
      setNotificationPermissionGranted(permission.granted);
    } catch {
      setNotificationPermissionGranted(false);
    }
  }, []);

  useEffect(() => {
    void refreshNotificationPermission();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshNotificationPermission();
    });
    return () => subscription.remove();
  }, [refreshNotificationPermission]);

  const setNotifications = async (enabled: boolean) => {
    setNotificationMessage('');
    setShowNotificationSettings(false);
    if (!enabled) {
      setDownloadCompleteNotifications(false);
      return;
    }
    if (Platform.OS === 'web') {
      setNotificationMessage('Download notifications can be enabled in the Android app.');
      return;
    }
    try {
      const Notifications = await import('expo-notifications');
      const currentPermission = await Notifications.getPermissionsAsync();
      const permissionGranted = currentPermission.granted
        || await enableDownloadNotifications(Notifications as unknown as DownloadNotificationApi, Platform.OS);
      if (!permissionGranted) {
        setNotificationPermissionGranted(false);
        setNotificationMessage('Allow notifications in Android settings to receive download progress and completion alerts.');
        setShowNotificationSettings(true);
        return;
      }
      setNotificationPermissionGranted(true);
      setDownloadCompleteNotifications(true);
    } catch {
      setNotificationMessage('Could not enable notifications. Try again in device settings.');
      setShowNotificationSettings(true);
    }
  };

  const setDailyRecommendationAlerts = async (enabled: boolean) => {
    setDailyNotificationMessage('');
    setShowDailyNotificationSettings(false);
    if (!enabled) {
      try {
        await cancelDailyRecommendationNotification();
        setDailyRecommendationNotifications(false);
      } catch {
        setDailyNotificationMessage('Could not cancel the scheduled movie banner. Try again.');
      }
      return;
    }
    if (Platform.OS !== 'android') {
      setDailyNotificationMessage('Daily movie banners are available in the Android app.');
      return;
    }
    if (!hasNativeDailyRecommendationNotifications()) {
      setDailyNotificationMessage('Install the updated Android APK to enable large poster notifications.');
      return;
    }
    try {
      const Notifications = await import('expo-notifications');
      await Notifications.setNotificationChannelAsync(DAILY_RECOMMENDATION_NOTIFICATION_CHANNEL, {
        name: 'Daily movie picks',
        importance: Notifications.AndroidImportance.DEFAULT,
        sound: null,
        vibrationPattern: [0],
      });
      let permission = await Notifications.getPermissionsAsync();
      if (!permission.granted) permission = await Notifications.requestPermissionsAsync();
      if (!permission.granted) {
        setNotificationPermissionGranted(false);
        setDailyNotificationMessage('Allow notifications in Android settings to receive daily movie banners.');
        setShowDailyNotificationSettings(true);
        return;
      }
      setNotificationPermissionGranted(true);
      setDailyRecommendationNotifications(true);
      setDailyNotificationMessage('One large poster banner is scheduled for 9:00 AM local time. Open Home to refresh its picks.');
    } catch {
      setDailyNotificationMessage('Could not enable daily movie banners. Try again in device settings.');
      setShowDailyNotificationSettings(true);
    }
  };

  const openAccount = () => router.push('/account');
  const syncLabel = syncStatus === 'synced'
    ? 'Settings synced to your account.'
    : syncStatus === 'syncing' || syncStatus === 'loading'
      ? 'Syncing your settings…'
      : syncStatus === 'offline'
        ? 'Saved here; sync will retry when online.'
        : syncStatus === 'conflict'
          ? 'Choose which settings to keep.'
          : syncStatus === 'setup_required'
            ? 'Account storage needs setup. Your settings stay here.'
            : syncStatus === 'error'
              ? 'Sync could not finish. Your settings stay here.'
              : 'Settings saved on this device.';

  const confirmClearWatchHistory = () => {
    Alert.alert(
      'Clear watch history?',
      'This removes all recently watched titles from this device and updates your Home recommendations.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear history', style: 'destructive', onPress: clearWatchHistory },
      ],
    );
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ paddingTop: insets.top + 14, paddingHorizontal: 18, paddingBottom: insets.bottom + 112 }}
      showsVerticalScrollIndicator={false}
    >
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 17 }}>
        <View>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_800ExtraBold', fontSize: 30 }}>Me</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 12, marginTop: 3 }}>Your Moviehub, set your way.</Text>
        </View>
        <View style={{ width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.secondary, borderWidth: 1, borderColor: colors.border }}>
          <Ionicons name="person-outline" size={21} color={colors.primary} />
        </View>
      </View>

      <Pressable
        onPress={openAccount}
        testID="account-sync-card"
        accessibilityRole="button"
        accessibilityLabel={user ? 'Manage account and settings sync' : 'Sign in to sync settings'}
      >
        <LinearGradient
          colors={['rgba(228,17,17,.28)', 'rgba(31,31,34,.8)', 'rgba(31,31,34,.58)']}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={{ padding: 17, borderRadius: 21, borderWidth: 1, borderColor: 'rgba(228,17,17,.28)' }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 13 }}>
            <View style={{ width: 45, height: 45, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(10,10,10,.32)' }}>
              <Ionicons name="cloud-upload-outline" size={22} color={colors.foreground} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 15 }}>{user ? 'Signed in' : 'Guest profile'}</Text>
              <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontSize: 11, marginTop: 3 }}>{user?.email || 'Saved on this device'}</Text>
            </View>
            <Ionicons name="arrow-forward" size={18} color={colors.foreground} />
          </View>
          <Text style={{ color: colors.foreground, fontSize: 11, lineHeight: 17, marginTop: 13 }}>
            {user ? syncLabel : 'Sign in to sync your preferences across devices. Downloads and local videos stay on this phone.'}
          </Text>
        </LinearGradient>
      </Pressable>
      {user && (syncStatus === 'offline' || syncStatus === 'error' || syncStatus === 'setup_required') ? (
        <Pressable onPress={retrySync} accessibilityRole="button" testID="me-retry-settings-sync" style={{ alignSelf: 'flex-start', paddingVertical: 8 }}>
          <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 10 }}>Retry settings sync</Text>
        </Pressable>
      ) : null}
      {user && syncConflict ? (
        <View style={{ gap: 8, marginTop: 10, padding: 13, borderRadius: 15, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 12 }}>Settings differ from your account</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15 }}>Nothing was overwritten. Choose which settings to keep.</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable onPress={() => void resolveSyncConflict('device')} testID="me-sync-use-device" accessibilityRole="button" style={{ flex: 1, minHeight: 39, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: colors.secondary }}>
              <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 10 }}>Use this device</Text>
            </Pressable>
            <Pressable onPress={() => void resolveSyncConflict('account')} testID="me-sync-use-account" accessibilityRole="button" style={{ flex: 1, minHeight: 39, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: colors.primary }}>
              <Text style={{ color: colors.primaryForeground, fontFamily: 'Outfit_700Bold', fontSize: 10 }}>Use account</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
        {[
          { icon: 'heart-outline' as const, label: 'Saved titles', value: favorites.length },
          { icon: 'download-outline' as const, label: 'Downloads', value: downloads.length },
        ].map((stat) => (
          <View key={stat.label} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
            <Ionicons name={stat.icon} size={18} color={colors.primary} />
            <View>
              <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 16 }}>{stat.value}</Text>
              <Text style={{ color: colors.mutedForeground, fontSize: 9, marginTop: 2 }}>{stat.label}</Text>
            </View>
          </View>
        ))}
      </View>

      <View style={{ marginTop: 25 }} testID="saved-match-alerts-section">
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 3 }}>
          <Ionicons name="notifications-outline" size={19} color={colors.primary} />
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 18 }}>Saved match alerts</Text>
        </View>
        <Text style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 16, marginTop: 3, marginBottom: 10 }}>
          Match reminders are stored only on this device.
        </Text>
        {!matchAlertsReady ? (
          <Text style={{ color: colors.mutedForeground, fontSize: 11, paddingVertical: 10 }}>Loading saved alerts…</Text>
        ) : savedMatchAlertItems.length ? (
          <>
            {savedMatchAlertChecking ? (
              <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15, marginBottom: 8 }}>Checking the latest match times…</Text>
            ) : savedMatchAlertDataUnavailable ? (
              <Text style={{ color: colors.primary, fontSize: 10, lineHeight: 15, marginBottom: 8 }}>Could not refresh the sports schedule. Showing the last saved times.</Text>
            ) : savedMatchAlertsMissingData ? (
              <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15, marginBottom: 8 }}>Some matches are not in the current schedule. Their saved times are shown.</Text>
            ) : null}
            <View style={{ gap: 8 }}>
              {savedMatchAlertItems.map((alert) => {
                const currentMatch = savedMatchAlertMatches.get(alert.matchId);
                const currentStartTime = currentMatch?.startTime || alert.startTime;
                const status = currentMatch
                  ? `${currentMatch.shortStatus} ${currentMatch.status}`.trim()
                  : alert.status;
                return (
                  <View
                    key={alert.matchId}
                    style={{ minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 15, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
                  >
                    <View style={{ width: 34, height: 34, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(228,17,17,.12)' }}>
                      <Ionicons name="football-outline" size={17} color={colors.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={2} style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>{currentMatch ? `${currentMatch.home.name} vs ${currentMatch.away.name}` : alert.matchTitle}</Text>
                      <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 3 }}>{currentMatch?.competition || alert.competition}</Text>
                      <Text style={{ color: colors.primary, fontFamily: 'Outfit_600SemiBold', fontSize: 10, marginTop: 4 }}>
                        {formatMatchTime(currentStartTime)}
                        {status && /postponed|delayed/i.test(status) ? ' · Time may change' : ''}
                      </Text>
                    </View>
                    <Pressable
                      onPress={() => { void removeSavedMatchAlert(alert.matchId); }}
                      accessibilityRole="button"
                      accessibilityLabel={`Remove alert for ${alert.matchTitle}`}
                      testID={`remove-saved-match-alert-${alert.matchId}`}
                      hitSlop={8}
                      style={{ width: 38, height: 42, alignItems: 'center', justifyContent: 'center' }}
                    >
                      <Ionicons name="trash-outline" size={17} color={colors.mutedForeground} />
                    </Pressable>
                  </View>
                );
              })}
            </View>
          </>
        ) : (
          <Text style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 16, paddingVertical: 10 }}>
            No match alerts saved. Add one from an upcoming match in Sports.
          </Text>
        )}
      </View>

      {watchHistory.length ? (
        <View style={{ marginTop: 25 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 3 }}>
            <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 18 }}>Recently watched</Text>
            <Pressable
              onPress={confirmClearWatchHistory}
              accessibilityRole="button"
              accessibilityLabel="Clear watch history"
              testID="clear-watch-history"
              hitSlop={8}
              style={{ paddingHorizontal: 9, paddingVertical: 7 }}
            >
              <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 11 }}>Clear all</Text>
            </Pressable>
          </View>
          <Text style={{ color: colors.mutedForeground, fontSize: 11, marginTop: 3, marginBottom: 10 }}>Your last titles stay on this device.</Text>
          <View style={{ gap: 8 }}>
            {watchHistory.map((entry) => {
              const movie = entry.movie;
              const image = movie.cover?.url || movie.coverUrl || movie.poster;
              return (
                <View
                  key={movie.subjectId}
                  style={{ minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 11, padding: 8, borderRadius: 15, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
                >
                  <Pressable
                    onPress={() => router.push({ pathname: '/movie', params: { id: String(movie.subjectId), detailPath: String(movie.detailPath || '') } } as any)}
                    accessibilityRole="button"
                    accessibilityLabel={`Open ${movie.title} from watch history`}
                    testID={`watch-history-${movie.subjectId}`}
                    style={{ flex: 1, minHeight: 56, flexDirection: 'row', alignItems: 'center', gap: 11 }}
                  >
                    {image ? (
                      <Image source={{ uri: image }} contentFit="cover" cachePolicy="disk" transition={160} style={{ width: 43, height: 58, borderRadius: 9, backgroundColor: colors.secondary }} />
                    ) : (
                      <View style={{ width: 43, height: 58, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.secondary }}>
                        <Ionicons name="film-outline" size={18} color={colors.mutedForeground} />
                      </View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text numberOfLines={1} style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>{movie.title}</Text>
                      <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 4 }}>
                        {entry.season ? `Season ${entry.season} · Episode ${entry.episode || 1}` : 'Movie'}
                      </Text>
                    </View>
                    <Ionicons name="play-circle-outline" size={22} color={colors.primary} />
                  </Pressable>
                  <Pressable
                    onPress={() => removeFromWatchHistory(movie.subjectId)}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${movie.title} from watch history`}
                    testID={`remove-watch-history-${movie.subjectId}`}
                    hitSlop={8}
                    style={{ width: 34, height: 42, alignItems: 'center', justifyContent: 'center' }}
                  >
                    <Ionicons name="close-circle-outline" size={19} color={colors.mutedForeground} />
                  </Pressable>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}

      <View style={{ marginTop: 25 }}>
        <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 18 }}>Hidden recommendations</Text>
        <Text style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 16, marginTop: 3, marginBottom: 10 }}>
          These titles stay out of your Home picks and are saved only on this device.
        </Text>
        {!hiddenRecommendationsReady ? (
          <Text style={{ color: colors.mutedForeground, fontSize: 11, paddingVertical: 10 }}>Loading hidden titles…</Text>
        ) : hiddenRecommendations.length ? (
          <View style={{ gap: 8 }}>
            {hiddenRecommendations.map((movie) => {
              const image = movie.cover?.url || movie.coverUrl || movie.poster;
              return (
                <View
                  key={movie.subjectId}
                  style={{ minHeight: 72, flexDirection: 'row', alignItems: 'center', gap: 11, padding: 8, borderRadius: 15, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
                >
                  {image ? (
                    <Image source={{ uri: image }} contentFit="cover" cachePolicy="disk" transition={160} style={{ width: 43, height: 58, borderRadius: 9, backgroundColor: colors.secondary }} />
                  ) : (
                    <View style={{ width: 43, height: 58, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.secondary }}>
                      <Ionicons name="film-outline" size={18} color={colors.mutedForeground} />
                    </View>
                  )}
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={2} style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>{movie.title}</Text>
                    <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 4 }}>
                      {movie.subjectType === 2 ? 'Series' : 'Movie'}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => restoreRecommendation(movie.subjectId)}
                    accessibilityRole="button"
                    accessibilityLabel={`Show ${movie.title} in recommendations again`}
                    testID={`restore-recommendation-${movie.subjectId}`}
                    hitSlop={8}
                    style={{ minHeight: 38, justifyContent: 'center', paddingHorizontal: 9 }}
                  >
                    <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 11 }}>Show again</Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
        ) : (
          <Text style={{ color: colors.mutedForeground, fontSize: 11, paddingVertical: 10 }}>You have not hidden any recommendations.</Text>
        )}
      </View>

      <View style={{ marginTop: 26 }}>
        <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 18 }}>Downloads</Text>
        <Text style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 16, marginTop: 3, marginBottom: 11 }}>
          Choose which connection can be used for movie files.
        </Text>
        <View style={{ gap: 8 }}>
          {NETWORK_CHOICES.map((choice) => {
            const selected = preferences.downloadNetwork === choice.value;
            return (
              <Pressable
                key={choice.value}
                onPress={() => setDownloadNetwork(choice.value)}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                disabled={!isReady}
                testID={`download-network-${choice.value}`}
                style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, borderRadius: 14, backgroundColor: selected ? 'rgba(228,17,17,.11)' : colors.card, borderWidth: 1, borderColor: selected ? colors.primary : colors.border, opacity: isReady ? 1 : 0.55 }}
              >
                <Ionicons name={choice.icon} size={17} color={selected ? colors.primary : colors.mutedForeground} />
                <Text style={{ flex: 1, color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>{choice.label}</Text>
                <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={18} color={selected ? colors.primary : colors.mutedForeground} />
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ marginTop: 26 }}>
        <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 18 }}>Your taste</Text>
        <Text style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 16, marginTop: 3, marginBottom: 11 }}>
          Pick genres to shape the suggestions on Home.
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {GENRES.map((genre) => {
            const selected = preferences.preferredGenres.includes(genre.slug);
            return (
              <Pressable
                key={genre.slug}
                onPress={() => togglePreferredGenre(genre.slug)}
                accessibilityRole="checkbox"
                accessibilityState={{ checked: selected }}
                disabled={!isReady}
                testID={`preferred-genre-${genre.slug}`}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, paddingVertical: 9, borderRadius: 18, backgroundColor: selected ? 'rgba(228,17,17,.13)' : colors.card, borderWidth: 1, borderColor: selected ? colors.primary : colors.border, opacity: isReady ? 1 : 0.55 }}
              >
                {selected ? <Ionicons name="checkmark" size={12} color={colors.primary} /> : null}
                <Text style={{ color: selected ? colors.foreground : colors.mutedForeground, fontFamily: 'Outfit_600SemiBold', fontSize: 11 }}>{genre.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <View style={{ marginTop: 24, flexDirection: 'row', alignItems: 'center', gap: 13, padding: 14, borderRadius: 17, backgroundColor: colors.card, borderWidth: 1, borderColor: preferences.parentalControlsEnabled ? 'rgba(228,17,17,.3)' : colors.border }}>
        <View style={{ width: 39, height: 39, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: preferences.parentalControlsEnabled ? 'rgba(228,17,17,.14)' : colors.secondary }}>
          <Ionicons name={preferences.parentalControlsEnabled ? 'shield-checkmark-outline' : 'shield-outline'} size={19} color={preferences.parentalControlsEnabled ? colors.primary : colors.mutedForeground} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 13 }}>Parental controls</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15, marginTop: 3 }}>
            {preferences.parentalControlsEnabled
              ? 'Adult and erotic titles are hidden from suggestions.'
              : 'Adult titles may appear in suggestions.'}
          </Text>
        </View>
        <Switch
          value={preferences.parentalControlsEnabled}
          onValueChange={setParentalControlsEnabled}
          disabled={!isReady}
          trackColor={{ false: colors.border, true: colors.primary }}
          thumbColor={colors.foreground}
          accessibilityLabel="Parental controls"
          testID="parental-controls-toggle"
        />
      </View>

      <View style={{ marginTop: 12, flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 13, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
        <Ionicons name="cloud-download-outline" size={18} color={colors.primary} style={{ marginTop: 1 }} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 12 }}>Downloads continue in the background</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15, marginTop: 4 }}>
            Android does not need a separate permission for background transfers. Enable notifications below for quiet progress updates and a completion alert.
          </Text>
        </View>
      </View>

      <View style={{ marginTop: 26, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 13, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 13 }}>Download notifications</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15, marginTop: 3 }}>Syncs your preference. This phone still needs its own notification permission.</Text>
          {!notificationPermissionGranted && preferences.downloadCompleteNotifications ? (
            <Text style={{ color: colors.primary, fontSize: 10, lineHeight: 14, marginTop: 5 }}>Enabled for your account, but not allowed on this phone yet.</Text>
          ) : null}
          {notificationMessage ? <Text style={{ color: colors.primary, fontSize: 10, lineHeight: 14, marginTop: 6 }}>{notificationMessage}</Text> : null}
          {showNotificationSettings ? (
            <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="button" accessibilityLabel="Open notification settings" testID="open-notification-settings" style={{ alignSelf: 'flex-start', paddingVertical: 8 }}>
              <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 10 }}>Open Android settings</Text>
            </Pressable>
          ) : null}
        </View>
        <Switch
          value={preferences.downloadCompleteNotifications}
          onValueChange={(enabled) => { void setNotifications(enabled); }}
          disabled={!isReady}
          trackColor={{ false: colors.border, true: colors.primary }}
          thumbColor={colors.foreground}
          accessibilityLabel="Download complete notifications"
          testID="download-notification-toggle"
        />
      </View>

      <View style={{ marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 13, borderRadius: 16, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 13 }}>Daily movie banners</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15, marginTop: 3 }}>
            One large personalized poster and description at 9:00 AM. Tap it to browse the full picks list.
          </Text>
          {!notificationPermissionGranted && preferences.dailyRecommendationNotifications ? (
            <Text style={{ color: colors.primary, fontSize: 10, lineHeight: 14, marginTop: 5 }}>Enabled here, but notification permission is off on this phone.</Text>
          ) : null}
          {dailyNotificationMessage ? <Text style={{ color: colors.primary, fontSize: 10, lineHeight: 14, marginTop: 6 }}>{dailyNotificationMessage}</Text> : null}
          {showDailyNotificationSettings ? (
            <Pressable onPress={() => void Linking.openSettings()} accessibilityRole="button" accessibilityLabel="Open daily notification settings" testID="open-daily-notification-settings" style={{ alignSelf: 'flex-start', paddingVertical: 8 }}>
              <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 10 }}>Open Android settings</Text>
            </Pressable>
          ) : null}
        </View>
        <Switch
          value={preferences.dailyRecommendationNotifications}
          onValueChange={(enabled) => { void setDailyRecommendationAlerts(enabled); }}
          disabled={!isReady}
          trackColor={{ false: colors.border, true: colors.primary }}
          thumbColor={colors.foreground}
          accessibilityLabel="Daily movie banner notifications"
          testID="daily-recommendation-notification-toggle"
        />
      </View>

      <AppUpdatesCard />
      <NabeesTechFooter />
    </ScrollView>
  );
}
