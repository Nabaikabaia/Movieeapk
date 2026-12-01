import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { canSetMatchStartAlert, getMatchStartDate, getMatchState, Match } from '@/lib/sports';

const STORAGE_KEY = 'moviehub-sports-start-alerts-v1';
const NOTIFICATION_KIND = 'sports-match-start';
const NOTIFICATION_CHANNEL = 'sports-starts';

export interface SportsMatchAlert {
  matchId: string;
  matchTitle: string;
  competition: string;
  startTime: string;
  status: string;
  notificationId: string | null;
}

export type MatchAlertToggleResult =
  | 'added'
  | 'removed'
  | 'denied'
  | 'unavailable'
  | 'cancelled'
  | 'not-upcoming'
  | 'error';

type SportsMatchAlertsContextValue = {
  alerts: Record<string, SportsMatchAlert>;
  isReady: boolean;
  toggleMatchAlert: (match: Match) => Promise<MatchAlertToggleResult>;
  removeMatchAlert: (matchId: string) => Promise<MatchAlertToggleResult>;
  reconcileMatches: (matches: Match[]) => Promise<void>;
};

const SportsMatchAlertsContext = createContext<SportsMatchAlertsContextValue | null>(null);

function matchTitle(match: Match): string {
  return `${match.home.name} vs ${match.away.name}`;
}

function isValidAlert(value: unknown): value is SportsMatchAlert {
  if (!value || typeof value !== 'object') return false;
  const alert = value as Partial<SportsMatchAlert>;
  return typeof alert.matchId === 'string'
    && typeof alert.matchTitle === 'string'
    && typeof alert.competition === 'string'
    && typeof alert.startTime === 'string'
    && (typeof alert.status === 'string' || alert.status === undefined)
    && (typeof alert.notificationId === 'string' || alert.notificationId === null);
}

function notificationMatchId(notification: any): string {
  const data = notification?.content?.data;
  return data?.kind === NOTIFICATION_KIND && typeof data.matchId === 'string' ? data.matchId : '';
}

async function cancelMatchNotifications(Notifications: any, matchId: string): Promise<void> {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync();
  const matching = scheduled.filter((item: any) => notificationMatchId(item) === matchId);
  await Promise.all(matching.map((item: any) => Notifications.cancelScheduledNotificationAsync(item.identifier)));
}

async function requestNotificationPermission(): Promise<'granted' | 'denied' | 'unavailable' | 'cancelled'> {
  if (Platform.OS === 'web') return 'unavailable';
  const Notifications = await import('expo-notifications');
  let permission = await Notifications.getPermissionsAsync();
  if (permission.granted) return 'granted';

  if (!permission.canAskAgain) return 'denied';
  const shouldContinue = await new Promise<boolean>((resolve) => {
    Alert.alert(
      'Match start alerts',
      'Moviehub will save this choice on this device and notify you at the live match start time. Your match selections are not uploaded.',
      [
        { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Continue', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
  if (!shouldContinue) return 'cancelled';

  permission = await Notifications.requestPermissionsAsync();
  return permission.granted ? 'granted' : 'denied';
}

async function scheduleMatchNotification(match: Match, timestamp: number): Promise<string> {
  const Notifications = await import('expo-notifications');
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNEL, {
      name: 'Match start alerts',
      description: 'A reminder when a saved sports match is scheduled to begin.',
      importance: Notifications.AndroidImportance.DEFAULT,
      vibrationPattern: [0, 180],
    });
  }
  return Notifications.scheduleNotificationAsync({
    content: {
      title: `${matchTitle(match)} is starting`,
      body: `${match.competition} · ${match.sport}`,
      data: { kind: NOTIFICATION_KIND, matchId: match.id },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DATE,
      date: new Date(timestamp),
      channelId: Platform.OS === 'android' ? NOTIFICATION_CHANNEL : undefined,
      delivery: 'bestEffort',
    },
  });
}

export function SportsMatchAlertsProvider({ children }: { children: React.ReactNode }) {
  const [alerts, setAlerts] = useState<Record<string, SportsMatchAlert>>({});
  const [isReady, setIsReady] = useState(false);
  const alertsRef = useRef(alerts);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(STORAGE_KEY).then((saved) => {
      if (!active || !saved) return;
      const parsed: unknown = JSON.parse(saved);
      const records = Array.isArray(parsed) ? parsed.filter(isValidAlert) : [];
      const next = Object.fromEntries(records.map((record) => [record.matchId, record]));
      alertsRef.current = next;
      setAlerts(next);
    }).catch(() => {
      void AsyncStorage.removeItem(STORAGE_KEY).catch(() => undefined);
    }).finally(() => {
      if (active) setIsReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const enqueue = useCallback(<T,>(operation: () => Promise<T>): Promise<T> => {
    const result = queueRef.current.then(operation, operation);
    queueRef.current = result.catch(() => undefined);
    return result;
  }, []);

  const saveAlerts = useCallback(async (next: Record<string, SportsMatchAlert>) => {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(Object.values(next)));
    alertsRef.current = next;
    setAlerts(next);
  }, []);

  const toggleMatchAlert = useCallback((match: Match): Promise<MatchAlertToggleResult> => enqueue(async () => {
    if (!isReady) return 'error';
    const current = alertsRef.current;
    const existing = current[match.id];
    if (existing) {
      try {
        if (Platform.OS !== 'web') {
          const Notifications = await import('expo-notifications');
          await cancelMatchNotifications(Notifications, match.id);
        }
        const next = { ...current };
        delete next[match.id];
        await saveAlerts(next);
        return 'removed';
      } catch {
        return 'error';
      }
    }

    if (!canSetMatchStartAlert(match)) return 'not-upcoming';
    const startDate = getMatchStartDate(match);
    if (!startDate || startDate.getTime() <= Date.now()) return 'not-upcoming';

    try {
      const permission = await requestNotificationPermission();
      if (permission !== 'granted') return permission;
      const Notifications = await import('expo-notifications');
      await cancelMatchNotifications(Notifications, match.id);
      const notificationId = await scheduleMatchNotification(match, startDate.getTime());
      const next = {
        ...current,
        [match.id]: {
          matchId: match.id,
          matchTitle: matchTitle(match),
          competition: match.competition,
          startTime: match.startTime,
          status: `${match.shortStatus} ${match.status}`.trim(),
          notificationId,
        },
      };
      try {
        await saveAlerts(next);
      } catch (error) {
        await Notifications.cancelScheduledNotificationAsync(notificationId).catch(() => undefined);
        throw error;
      }
      return 'added';
    } catch {
      return 'error';
    }
  }), [enqueue, isReady, saveAlerts]);

  const removeMatchAlert = useCallback((matchId: string): Promise<MatchAlertToggleResult> => enqueue(async () => {
    if (!isReady) return 'error';
    const current = alertsRef.current;
    if (!current[matchId]) return 'removed';

    try {
      if (Platform.OS !== 'web') {
        const Notifications = await import('expo-notifications');
        await cancelMatchNotifications(Notifications, matchId);
      }
      const next = { ...current };
      delete next[matchId];
      await saveAlerts(next);
      return 'removed';
    } catch {
      return 'error';
    }
  }), [enqueue, isReady, saveAlerts]);

  const reconcileMatches = useCallback((matches: Match[]): Promise<void> => enqueue(async () => {
    if (!isReady || !Object.keys(alertsRef.current).length) return;
    const matchById = new Map(matches.map((match) => [match.id, match]));
    const next = { ...alertsRef.current };
    let changed = false;
    let Notifications: typeof import('expo-notifications') | null = null;
    let permissionGranted = false;
    let pendingNotifications: any[] | null = null;

    if (Platform.OS !== 'web') {
      try {
        Notifications = await import('expo-notifications');
        permissionGranted = (await Notifications.getPermissionsAsync()).granted;
        pendingNotifications = await Notifications.getAllScheduledNotificationsAsync();
      } catch {
        if (!Notifications) Notifications = null;
      }
    }

    for (const [matchId, saved] of Object.entries(alertsRef.current)) {
      const match = matchById.get(matchId);
      if (!match) {
        // A feed response may cover only one calendar date. Absence from that
        // slice does not mean the saved match was cancelled or completed.
        continue;
      }
      const matchState = getMatchState(match);
      if (matchState === 'live') {
        const matchNotifications = pendingNotifications
          ?.filter((notification) => notificationMatchId(notification) === matchId) || [];
        if (Notifications && saved.notificationId && matchNotifications.length > 1) {
          await Promise.all(
            matchNotifications
              .filter((notification) => notification.identifier !== saved.notificationId)
              .map((notification) => Notifications!.cancelScheduledNotificationAsync(notification.identifier)),
          ).catch(() => undefined);
        }
        // Keep an already scheduled kickoff reminder; the OS may still be delivering it.
        delete next[matchId];
        changed = true;
        continue;
      }
      if (matchState === 'completed') {
        if (Notifications) await cancelMatchNotifications(Notifications, matchId).catch(() => undefined);
        delete next[matchId];
        changed = true;
        continue;
      }

      const startDate = getMatchStartDate(match);
      const startTimestamp = startDate?.getTime() || 0;
      const status = `${match.shortStatus} ${match.status}`.trim();
      if (!canSetMatchStartAlert(match)) {
        if (Notifications) await cancelMatchNotifications(Notifications, matchId).catch(() => undefined);
        if (saved.notificationId || saved.startTime !== match.startTime || saved.status !== status) {
          next[matchId] = { ...saved, startTime: match.startTime, status, notificationId: null };
          changed = true;
        }
        continue;
      }

      const changedTime = saved.startTime !== match.startTime;
      const changedTitle = saved.matchTitle !== matchTitle(match) || saved.competition !== match.competition;
      const changedStatus = saved.status !== status;
      const matchNotifications = pendingNotifications
        ?.filter((notification) => notificationMatchId(notification) === matchId) || [];
      if (!changedTime && !changedTitle && !changedStatus && saved.notificationId) {
        if (!pendingNotifications || matchNotifications.some((notification) => notification.identifier === saved.notificationId)) {
          if (Notifications && matchNotifications.length > 1) {
            await Promise.all(
              matchNotifications
                .filter((notification) => notification.identifier !== saved.notificationId)
                .map((notification) => Notifications!.cancelScheduledNotificationAsync(notification.identifier)),
            ).catch(() => undefined);
          }
          continue;
        }
      }

      if (Notifications) {
        await cancelMatchNotifications(Notifications, matchId).catch(() => undefined);
      }
      let notificationId: string | null = null;
      if (Notifications && permissionGranted) {
        try {
          notificationId = await scheduleMatchNotification(match, startTimestamp);
        } catch {
          notificationId = null;
        }
      }
      next[matchId] = {
        matchId,
        matchTitle: matchTitle(match),
        competition: match.competition,
        startTime: match.startTime,
        status,
        notificationId,
      };
      changed = true;
    }

    if (changed) {
      try {
        await saveAlerts(next);
      } catch {
        // Keep the in-memory preference intact if local storage is temporarily unavailable.
      }
    }
  }), [enqueue, isReady, saveAlerts]);

  const value = useMemo(() => ({ alerts, isReady, toggleMatchAlert, removeMatchAlert, reconcileMatches }), [
    alerts,
    isReady,
    toggleMatchAlert,
    removeMatchAlert,
    reconcileMatches,
  ]);

  return <SportsMatchAlertsContext.Provider value={value}>{children}</SportsMatchAlertsContext.Provider>;
}

export function useSportsMatchAlerts() {
  const context = useContext(SportsMatchAlertsContext);
  if (!context) throw new Error('SportsMatchAlertsProvider is missing.');
  return context;
}

export function showMatchAlertResult(result: MatchAlertToggleResult) {
  if (result === 'denied') {
    Alert.alert(
      'Notifications are off',
      'Allow notifications in your device settings to receive match start alerts.',
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open settings', onPress: () => { void Linking.openSettings(); } },
      ],
    );
  } else if (result === 'unavailable') {
    Alert.alert('Alerts unavailable', 'Match start notifications are available in the Moviehub mobile app.');
  } else if (result === 'not-upcoming') {
    Alert.alert('Alert unavailable', 'Only upcoming matches with a valid future start time can be saved.');
  } else if (result === 'error') {
    Alert.alert('Could not save alert', 'The alert could not be scheduled on this device. Please try again.');
  }
}
