import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Network from 'expo-network';
import { authSupabase } from './authSupabase';
import { useAuth } from './AuthContext';
import {
  areSyncedUserPreferencesEqual,
  mergeSyncedUserPreferences,
  normalizeSyncedUserPreferences,
  parseStoredUserPreferences,
  toSyncedUserPreferences,
  type ParsedUserPreferences,
  type StoredUserPreferences,
  type SyncedUserPreferences,
} from './userSettingsSync';

export type DownloadNetworkPolicy = 'any' | 'wifi' | 'cellular';

export type UserPreferences = {
  downloadNetwork: DownloadNetworkPolicy;
  preferredGenres: string[];
  preferredSubtitleLanguage: string;
  autoplayNextDownloadedEpisode: boolean;
  downloadCompleteNotifications: boolean;
  dailyRecommendationNotifications: boolean;
  parentalControlsEnabled: boolean;
  onboardingComplete: boolean;
  appTourComplete: boolean;
};

type PreferencesContextValue = {
  preferences: UserPreferences;
  isReady: boolean;
  setDownloadNetwork: (policy: DownloadNetworkPolicy) => void;
  setPreferredSubtitleLanguage: (language: string) => void;
  setAutoplayNextDownloadedEpisode: (enabled: boolean) => void;
  togglePreferredGenre: (genre: string) => void;
  setDownloadCompleteNotifications: (enabled: boolean) => void;
  setDailyRecommendationNotifications: (enabled: boolean) => void;
  setParentalControlsEnabled: (enabled: boolean) => void;
  setOnboardingComplete: (complete: boolean) => void;
  setAppTourComplete: (complete: boolean) => void;
  syncStatus: SettingsSyncStatus;
  syncConflict: SettingsSyncConflict | null;
  retrySync: () => void;
  resolveSyncConflict: (choice: 'device' | 'account') => Promise<void>;
};

const STORAGE_KEY = 'moviehub-user-preferences-v1';
const USER_SETTINGS_TABLE = 'moviehub_user_settings';
export const DEFAULT_PREFERENCES: UserPreferences = {
  downloadNetwork: 'any',
  preferredGenres: [],
  preferredSubtitleLanguage: '',
  autoplayNextDownloadedEpisode: true,
  downloadCompleteNotifications: false,
  dailyRecommendationNotifications: false,
  parentalControlsEnabled: true,
  onboardingComplete: false,
  appTourComplete: false,
};

export type SettingsSyncStatus =
  | 'local'
  | 'loading'
  | 'syncing'
  | 'synced'
  | 'offline'
  | 'error'
  | 'setup_required'
  | 'conflict';

export type SettingsSyncConflict = {
  device: SyncedUserPreferences;
  account: SyncedUserPreferences;
  updatedAt: string;
};

function isCloudWriteConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object' || !('code' in error)) return false;
  const code = String((error as { code?: unknown }).code || '');
  return code === '23505' || code === 'MOVIEHUB_SETTINGS_CONFLICT';
}

type PreferencesState = ParsedUserPreferences & {
  scopeKey: string | null;
};

type CloudSettingsSnapshot = {
  userId: string;
  settings: SyncedUserPreferences;
  updatedAt: string;
};

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function UserPreferencesProvider({ children }: { children: React.ReactNode }) {
  const { user, isReady: authReady, isConfigured } = useAuth();
  const userId = user?.id ?? null;
  const scopeKey = userId ? `${STORAGE_KEY}:account:${userId}` : STORAGE_KEY;
  const [state, setState] = useState<PreferencesState>({
    preferences: DEFAULT_PREFERENCES,
    updatedAt: 0,
    dirty: false,
    hasStoredSettings: false,
    scopeKey: null,
  });
  const stateRef = useRef(state);
  const localRevision = useRef(0);
  const [initializedUserId, setInitializedUserId] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [syncStatus, setSyncStatus] = useState<SettingsSyncStatus>('loading');
  const [syncConflict, setSyncConflict] = useState<SettingsSyncConflict | null>(null);
  const lastCloudSnapshot = useRef<CloudSettingsSnapshot | null>(null);
  const isReady = authReady && state.scopeKey === scopeKey;
  const preferences = isReady ? state.preferences : DEFAULT_PREFERENCES;

  const commitState = useCallback((update: (current: PreferencesState) => PreferencesState) => {
    const next = update(stateRef.current);
    stateRef.current = next;
    setState(next);
  }, []);

  useEffect(() => {
    if (!authReady) return undefined;
    let active = true;
    localRevision.current = 0;
    lastCloudSnapshot.current = null;
    setInitializedUserId(null);
    setSyncConflict(null);
    setSyncStatus(userId ? 'loading' : 'local');
    const liveGuestPreferences = userId && stateRef.current.scopeKey === STORAGE_KEY
      ? stateRef.current
      : null;

    void (async () => {
      try {
        let saved = await AsyncStorage.getItem(scopeKey);
        let parsed: ParsedUserPreferences;
        if (userId && !saved) {
          // A new account can inherit this device's guest preferences, but its
          // storage is kept separate so another account cannot overwrite them.
          saved = await AsyncStorage.getItem(STORAGE_KEY);
          parsed = liveGuestPreferences?.dirty
            ? liveGuestPreferences
            : parseStoredUserPreferences(saved, DEFAULT_PREFERENCES);
        } else {
          parsed = parseStoredUserPreferences(saved, DEFAULT_PREFERENCES);
        }
        if (!active) return;
        commitState(() => ({ ...parsed, scopeKey }));
        setSyncStatus(userId ? (isConfigured ? 'syncing' : 'setup_required') : 'local');
      } catch {
        if (!active) return;
        commitState(() => ({
          preferences: DEFAULT_PREFERENCES,
          updatedAt: 0,
          dirty: false,
          hasStoredSettings: false,
          scopeKey,
        }));
        setSyncStatus(userId ? 'error' : 'local');
      }
    })();

    return () => {
      active = false;
    };
  }, [authReady, userId, scopeKey, isConfigured, commitState]);

  useEffect(() => {
    if (!isReady) return;
    const stored: StoredUserPreferences = {
      version: 2,
      preferences,
      updatedAt: state.updatedAt,
      dirty: state.dirty,
    };
    void AsyncStorage.setItem(scopeKey, JSON.stringify(stored)).catch(() => undefined);
  }, [isReady, scopeKey, preferences, state.updatedAt, state.dirty]);

  const writeCloudSettings = useCallback(async (
    accountId: string,
    settings: SyncedUserPreferences,
    updatedAt: number,
    expectedUpdatedAt: string | null,
  ): Promise<string> => {
    if (!authSupabase) throw new Error('Supabase account configuration is missing.');
    const expectedTimestamp = expectedUpdatedAt ? Date.parse(expectedUpdatedAt) : 0;
    const cloudUpdatedAt = new Date(Math.max(
      updatedAt,
      Date.now(),
      Number.isFinite(expectedTimestamp) ? expectedTimestamp + 1 : 0,
    )).toISOString();
    const payload = { user_id: accountId, settings, updated_at: cloudUpdatedAt };

    if (expectedUpdatedAt === null) {
      const { error } = await authSupabase.from(USER_SETTINGS_TABLE).insert(payload);
      if (error) throw error;
    } else {
      const { data, error } = await authSupabase
        .from(USER_SETTINGS_TABLE)
        .update(payload)
        .eq('user_id', accountId)
        .eq('updated_at', expectedUpdatedAt)
        .select('user_id')
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        throw Object.assign(new Error('The account settings changed during this update.'), {
          code: 'MOVIEHUB_SETTINGS_CONFLICT',
        });
      }
    }
    return cloudUpdatedAt;
  }, []);

  const readCloudSettings = useCallback(async (accountId: string): Promise<CloudSettingsSnapshot | null> => {
    if (!authSupabase) throw new Error('Supabase account configuration is missing.');
    const { data, error } = await authSupabase
      .from(USER_SETTINGS_TABLE)
      .select('settings, updated_at')
      .eq('user_id', accountId)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const updatedAt = String(data.updated_at || '');
    if (!updatedAt) throw new Error('The account settings timestamp is missing.');
    return {
      userId: accountId,
      settings: normalizeSyncedUserPreferences(data.settings, DEFAULT_PREFERENCES),
      updatedAt,
    };
  }, []);

  const recoverCloudWriteConflict = useCallback(async (accountId: string): Promise<boolean> => {
    const latest = await readCloudSettings(accountId);
    if (!latest || stateRef.current.scopeKey !== scopeKey) return false;
    lastCloudSnapshot.current = latest;
    const current = stateRef.current;
    const deviceSettings = toSyncedUserPreferences(current.preferences);
    setInitializedUserId(accountId);
    if (areSyncedUserPreferencesEqual(deviceSettings, latest.settings)) {
      const remoteTimestamp = Date.parse(String(latest.updatedAt || ''));
      commitState((value) => ({
        ...value,
        updatedAt: Number.isFinite(remoteTimestamp) ? remoteTimestamp : value.updatedAt,
        dirty: false,
        hasStoredSettings: true,
      }));
      setSyncConflict(null);
      setSyncStatus('synced');
      return true;
    }

    setSyncConflict({
      device: deviceSettings,
      account: latest.settings,
      updatedAt: latest.updatedAt,
    });
    setSyncStatus('conflict');
    return true;
  }, [readCloudSettings, scopeKey, commitState]);

  const classifySyncFailure = useCallback((error: unknown): SettingsSyncStatus => {
    const code = error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
    const message = error && typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message || '').toLowerCase()
      : '';
    if (code === '42P01' || code === '42501' || code === 'PGRST205' || message.includes('does not exist')) {
      return 'setup_required';
    }
    if (error instanceof TypeError || message.includes('network') || message.includes('fetch')) {
      return 'offline';
    }
    return 'error';
  }, []);

  useEffect(() => {
    if (!isReady || !userId) return undefined;
    if (!authSupabase || !isConfigured) {
      setSyncStatus('setup_required');
      return undefined;
    }
    if (initializedUserId === userId) return undefined;

    let active = true;
    const revisionAtStart = localRevision.current;
    setSyncStatus('syncing');
    void (async () => {
      try {
        const accountSnapshot = await readCloudSettings(userId);
        if (!active) return;

        const current = stateRef.current;
        const deviceSettings = toSyncedUserPreferences(current.preferences);
        if (!accountSnapshot) {
          const revisionAtUpload = localRevision.current;
          const uploadState = stateRef.current;
          const cloudUpdatedAt = await writeCloudSettings(
            userId,
            toSyncedUserPreferences(uploadState.preferences),
            uploadState.updatedAt || Date.now(),
            null,
          );
          if (!active) return;
          lastCloudSnapshot.current = {
            userId,
            settings: toSyncedUserPreferences(uploadState.preferences),
            updatedAt: cloudUpdatedAt,
          };
          setInitializedUserId(userId);
          if (localRevision.current === revisionAtUpload) {
            commitState((latest) => ({
              ...latest,
              updatedAt: latest.updatedAt || Date.now(),
              dirty: false,
              hasStoredSettings: true,
            }));
            setSyncStatus('synced');
          } else {
            setSyncStatus('syncing');
          }
          return;
        }

        const accountSettings = accountSnapshot.settings;
        const changedDuringRead = revisionAtStart !== localRevision.current;
        if ((current.dirty || changedDuringRead) && !areSyncedUserPreferencesEqual(deviceSettings, accountSettings)) {
          lastCloudSnapshot.current = accountSnapshot;
          setSyncConflict({
            device: deviceSettings,
            account: accountSettings,
            updatedAt: accountSnapshot.updatedAt,
          });
          setInitializedUserId(userId);
          setSyncStatus('conflict');
          return;
        }

        lastCloudSnapshot.current = accountSnapshot;
        const remoteTimestamp = Date.parse(String(accountSnapshot.updatedAt || ''));
        commitState((latest) => ({
          ...latest,
          preferences: mergeSyncedUserPreferences(latest.preferences, accountSettings),
          updatedAt: Number.isFinite(remoteTimestamp) ? remoteTimestamp : latest.updatedAt,
          dirty: false,
          hasStoredSettings: true,
        }));
        setInitializedUserId(userId);
        setSyncStatus('synced');
      } catch (error) {
        if (!active) return;
        if (isCloudWriteConflict(error)) {
          try {
            if (await recoverCloudWriteConflict(userId)) return;
          } catch {
            // Fall through to the generic safe sync state below.
          }
        }
        setSyncStatus(classifySyncFailure(error));
      }
    })();

    return () => {
      active = false;
    };
  }, [
    isReady,
    userId,
    isConfigured,
    initializedUserId,
    retryCount,
    state.scopeKey,
    writeCloudSettings,
    classifySyncFailure,
    commitState,
    readCloudSettings,
    recoverCloudWriteConflict,
  ]);

  useEffect(() => {
    if (
      retryCount === 0
      || !isReady
      || !userId
      || initializedUserId !== userId
      || !authSupabase
      || !isConfigured
      || state.dirty
      || syncConflict
    ) return undefined;

    let active = true;
    setSyncStatus('syncing');
    void readCloudSettings(userId).then(async (accountSnapshot) => {
      if (!active || stateRef.current.scopeKey !== scopeKey) return;
      const current = stateRef.current;
      if (current.dirty || syncConflict) return;

      if (!accountSnapshot) {
        const settings = toSyncedUserPreferences(current.preferences);
        const updatedAt = await writeCloudSettings(
          userId,
          settings,
          current.updatedAt || Date.now(),
          null,
        );
        if (!active || stateRef.current.scopeKey !== scopeKey || stateRef.current.dirty) return;
        lastCloudSnapshot.current = { userId, settings, updatedAt };
        setSyncStatus('synced');
        return;
      }

      lastCloudSnapshot.current = accountSnapshot;
      const remoteTimestamp = Date.parse(String(accountSnapshot.updatedAt || ''));
      commitState((latest) => ({
        ...latest,
        preferences: mergeSyncedUserPreferences(latest.preferences, accountSnapshot.settings),
        updatedAt: Number.isFinite(remoteTimestamp) ? remoteTimestamp : latest.updatedAt,
        dirty: false,
        hasStoredSettings: true,
      }));
      setSyncStatus('synced');
    }).catch((error: unknown) => {
      if (active && stateRef.current.scopeKey === scopeKey) {
        if (isCloudWriteConflict(error)) {
          void recoverCloudWriteConflict(userId).catch(() => {
            if (stateRef.current.scopeKey === scopeKey) setSyncStatus(classifySyncFailure(error));
          });
        } else {
          setSyncStatus(classifySyncFailure(error));
        }
      }
    });
    return () => {
      active = false;
    };
  }, [
    retryCount,
    isReady,
    userId,
    initializedUserId,
    isConfigured,
    state.dirty,
    syncConflict,
    scopeKey,
    readCloudSettings,
    writeCloudSettings,
    classifySyncFailure,
    commitState,
    recoverCloudWriteConflict,
  ]);

  useEffect(() => {
    if (!isReady || !userId || initializedUserId !== userId || !state.dirty || syncConflict) return undefined;
    if (!authSupabase) return undefined;
    const snapshot = state;
    const revisionAtStart = localRevision.current;
    const timer = setTimeout(() => {
      setSyncStatus('syncing');
      void (async () => {
        const snapshotSettings = toSyncedUserPreferences(snapshot.preferences);
        const remote = await readCloudSettings(userId);
        if (stateRef.current.scopeKey !== scopeKey) return;
        const previousCloud = lastCloudSnapshot.current;
        if (
          remote
          && (
            previousCloud?.userId !== userId
            || !areSyncedUserPreferencesEqual(remote.settings, previousCloud.settings)
          )
          && !areSyncedUserPreferencesEqual(remote.settings, snapshotSettings)
        ) {
          lastCloudSnapshot.current = remote;
          setSyncConflict({
            device: snapshotSettings,
            account: remote.settings,
            updatedAt: remote.updatedAt,
          });
          setSyncStatus('conflict');
          return;
        }

        if (remote && areSyncedUserPreferencesEqual(remote.settings, snapshotSettings)) {
          lastCloudSnapshot.current = remote;
        } else {
          const updatedAt = await writeCloudSettings(
            userId,
            snapshotSettings,
            snapshot.updatedAt || Date.now(),
            remote?.updatedAt ?? null,
          );
          lastCloudSnapshot.current = { userId, settings: snapshotSettings, updatedAt };
        }

        {
          const current = stateRef.current;
          const stillCurrent = current.scopeKey === scopeKey
            && current.updatedAt === snapshot.updatedAt
            && localRevision.current === revisionAtStart;
          if (stillCurrent) {
            commitState((latest) => ({ ...latest, dirty: false, hasStoredSettings: true }));
            setSyncStatus('synced');
          }
        }
      })().catch((error: unknown) => {
        if (stateRef.current.scopeKey !== scopeKey) return;
        if (isCloudWriteConflict(error)) {
          void recoverCloudWriteConflict(userId).catch(() => {
            if (stateRef.current.scopeKey === scopeKey) setSyncStatus(classifySyncFailure(error));
          });
        } else {
          setSyncStatus(classifySyncFailure(error));
        }
      });
    }, 600);
    return () => clearTimeout(timer);
  }, [
    isReady,
    userId,
    initializedUserId,
    retryCount,
    state,
    syncConflict,
    scopeKey,
    writeCloudSettings,
    readCloudSettings,
    classifySyncFailure,
    commitState,
    recoverCloudWriteConflict,
  ]);

  useEffect(() => {
    const appStateSubscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') setRetryCount((current) => current + 1);
    });
    const networkSubscription = Network.addNetworkStateListener((networkState) => {
      if (networkState.isConnected) setRetryCount((current) => current + 1);
    });
    return () => {
      appStateSubscription.remove();
      networkSubscription.remove();
    };
  }, []);

  const updatePreferences = useCallback((
    update: (current: UserPreferences) => UserPreferences,
    syncToAccount: boolean,
  ) => {
    if (!isReady) return;
    if (syncToAccount) localRevision.current += 1;
    commitState((current) => ({
      ...current,
      preferences: update(current.preferences),
      updatedAt: syncToAccount ? Date.now() : current.updatedAt,
      dirty: syncToAccount ? true : current.dirty,
      hasStoredSettings: true,
    }));
    if (userId && syncToAccount && !syncConflict) setSyncStatus('syncing');
  }, [isReady, userId, syncConflict, commitState]);

  const setDownloadNetwork = useCallback((downloadNetwork: DownloadNetworkPolicy) => {
    updatePreferences((current) => ({ ...current, downloadNetwork }), true);
  }, [updatePreferences]);

  const setPreferredSubtitleLanguage = useCallback((preferredSubtitleLanguage: string) => {
    updatePreferences((current) => ({
      ...current,
      preferredSubtitleLanguage: preferredSubtitleLanguage.trim().slice(0, 80),
    }), false);
  }, [updatePreferences]);

  const setAutoplayNextDownloadedEpisode = useCallback((autoplayNextDownloadedEpisode: boolean) => {
    updatePreferences((current) => ({ ...current, autoplayNextDownloadedEpisode }), false);
  }, [updatePreferences]);

  const togglePreferredGenre = useCallback((genre: string) => {
    updatePreferences((current) => ({
      ...current,
      preferredGenres: current.preferredGenres.includes(genre)
        ? current.preferredGenres.filter((item) => item !== genre)
        : [...current.preferredGenres, genre],
    }), true);
  }, [updatePreferences]);

  const setDownloadCompleteNotifications = useCallback((downloadCompleteNotifications: boolean) => {
    updatePreferences((current) => ({ ...current, downloadCompleteNotifications }), true);
  }, [updatePreferences]);

  const setDailyRecommendationNotifications = useCallback((dailyRecommendationNotifications: boolean) => {
    updatePreferences((current) => ({ ...current, dailyRecommendationNotifications }), false);
  }, [updatePreferences]);

  const setParentalControlsEnabled = useCallback((parentalControlsEnabled: boolean) => {
    updatePreferences((current) => ({ ...current, parentalControlsEnabled }), true);
  }, [updatePreferences]);

  const setOnboardingComplete = useCallback((onboardingComplete: boolean) => {
    updatePreferences((current) => ({ ...current, onboardingComplete }), false);
  }, [updatePreferences]);

  const setAppTourComplete = useCallback((appTourComplete: boolean) => {
    updatePreferences((current) => ({ ...current, appTourComplete }), false);
  }, [updatePreferences]);

  const retrySync = useCallback(() => {
    setRetryCount((current) => current + 1);
    if (userId) setSyncStatus('syncing');
  }, [userId]);

  const resolveSyncConflict = useCallback(async (choice: 'device' | 'account') => {
    if (!userId || !syncConflict) return;
    if (choice === 'device') {
      setSyncStatus('syncing');
      try {
        const current = stateRef.current;
        const revisionAtStart = localRevision.current;
        const cloudUpdatedAt = await writeCloudSettings(
          userId,
          toSyncedUserPreferences(current.preferences),
          current.updatedAt || Date.now(),
          syncConflict.updatedAt,
        );
        const currentAfterWrite = stateRef.current;
        if (currentAfterWrite.scopeKey !== scopeKey) return;
        const unchanged = currentAfterWrite.scopeKey === scopeKey
          && currentAfterWrite.updatedAt === current.updatedAt
          && localRevision.current === revisionAtStart;
        if (unchanged) {
          commitState((latest) => ({ ...latest, dirty: false, hasStoredSettings: true }));
          lastCloudSnapshot.current = {
            userId,
            settings: toSyncedUserPreferences(current.preferences),
            updatedAt: cloudUpdatedAt,
          };
        }
        setSyncConflict(null);
        setSyncStatus(unchanged ? 'synced' : 'syncing');
      } catch (error) {
        if (isCloudWriteConflict(error)) {
          try {
            if (await recoverCloudWriteConflict(userId)) return;
          } catch {
            // Fall through to the generic safe sync state below.
          }
        }
        if (stateRef.current.scopeKey === scopeKey) setSyncStatus(classifySyncFailure(error));
      }
      return;
    }

    const updatedAt = Date.now();
    localRevision.current += 1;
    lastCloudSnapshot.current = {
      userId,
      settings: syncConflict.account,
      updatedAt: syncConflict.updatedAt,
    };
    commitState((current) => ({
      ...current,
      preferences: mergeSyncedUserPreferences(current.preferences, syncConflict.account),
      updatedAt,
      dirty: false,
      hasStoredSettings: true,
    }));
    setSyncConflict(null);
    setSyncStatus('synced');
  }, [
    userId,
    scopeKey,
    syncConflict,
    writeCloudSettings,
    classifySyncFailure,
    commitState,
    recoverCloudWriteConflict,
  ]);

  const value = useMemo(() => ({
    preferences,
    isReady,
    setDownloadNetwork,
    setPreferredSubtitleLanguage,
    setAutoplayNextDownloadedEpisode,
    togglePreferredGenre,
    setDownloadCompleteNotifications,
    setDailyRecommendationNotifications,
    setParentalControlsEnabled,
    setOnboardingComplete,
    setAppTourComplete,
    syncStatus,
    syncConflict,
    retrySync,
    resolveSyncConflict,
  }), [
    preferences,
    isReady,
    setDownloadNetwork,
    setPreferredSubtitleLanguage,
    setAutoplayNextDownloadedEpisode,
    togglePreferredGenre,
    setDownloadCompleteNotifications,
    setDailyRecommendationNotifications,
    setParentalControlsEnabled,
    setOnboardingComplete,
    setAppTourComplete,
    syncStatus,
    syncConflict,
    retrySync,
    resolveSyncConflict,
  ]);

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function useUserPreferences() {
  const context = useContext(PreferencesContext);
  if (!context) throw new Error('UserPreferencesProvider is missing.');
  return context;
}
