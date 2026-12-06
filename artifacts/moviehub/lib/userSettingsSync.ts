import type { UserPreferences } from './UserPreferences';

export type SyncedUserPreferences = Pick<
  UserPreferences,
  'downloadNetwork' | 'preferredGenres' | 'downloadCompleteNotifications' | 'parentalControlsEnabled'
>;

export type StoredUserPreferences = {
  version: 2;
  preferences: UserPreferences;
  updatedAt: number;
  dirty: boolean;
};

export type ParsedUserPreferences = {
  preferences: UserPreferences;
  updatedAt: number;
  dirty: boolean;
  hasStoredSettings: boolean;
};

export function normalizeUserPreferences(
  value: unknown,
  defaults: UserPreferences,
): UserPreferences {
  const saved = value && typeof value === 'object' ? value as Partial<UserPreferences> : {};
  return {
    ...defaults,
    downloadNetwork: saved.downloadNetwork === 'wifi' || saved.downloadNetwork === 'cellular'
      ? saved.downloadNetwork
      : 'any',
    preferredGenres: Array.isArray(saved.preferredGenres)
      ? [...new Set(saved.preferredGenres.filter(
        (genre): genre is string => typeof genre === 'string' && genre.length > 0 && genre.length <= 64,
      ))].slice(0, 100)
      : [],
    preferredSubtitleLanguage: typeof saved.preferredSubtitleLanguage === 'string'
      ? saved.preferredSubtitleLanguage.trim().slice(0, 80)
      : '',
    downloadCompleteNotifications: saved.downloadCompleteNotifications === true,
    dailyRecommendationNotifications: saved.dailyRecommendationNotifications === true,
    parentalControlsEnabled: saved.parentalControlsEnabled !== false,
    onboardingComplete: saved.onboardingComplete === true,
    appTourComplete: saved.appTourComplete === true,
  };
}

export function parseStoredUserPreferences(
  raw: string | null,
  defaults: UserPreferences,
): ParsedUserPreferences {
  if (!raw) {
    return { preferences: defaults, updatedAt: 0, dirty: false, hasStoredSettings: false };
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { preferences: defaults, updatedAt: 0, dirty: false, hasStoredSettings: false };
    }

    const record = parsed as Record<string, unknown>;
    if (record.version === 2 && record.preferences && typeof record.preferences === 'object') {
      return {
        preferences: normalizeUserPreferences(record.preferences, defaults),
        updatedAt: Number.isFinite(record.updatedAt) ? Number(record.updatedAt) : 0,
        dirty: record.dirty === true,
        hasStoredSettings: true,
      };
    }

    // The pre-sync format was a bare preferences object. Treat it as guest data
    // that needs an explicit choice if it conflicts with an existing cloud row.
    return {
      preferences: normalizeUserPreferences(record, defaults),
      updatedAt: 0,
      dirty: true,
      hasStoredSettings: true,
    };
  } catch {
    return { preferences: defaults, updatedAt: 0, dirty: false, hasStoredSettings: false };
  }
}

export function toSyncedUserPreferences(preferences: UserPreferences): SyncedUserPreferences {
  return {
    downloadNetwork: preferences.downloadNetwork,
    preferredGenres: [...preferences.preferredGenres],
    downloadCompleteNotifications: preferences.downloadCompleteNotifications,
    parentalControlsEnabled: preferences.parentalControlsEnabled,
  };
}

export function normalizeSyncedUserPreferences(
  value: unknown,
  defaults: UserPreferences,
): SyncedUserPreferences {
  const normalized = normalizeUserPreferences(value, defaults);
  return toSyncedUserPreferences(normalized);
}

export function mergeSyncedUserPreferences(
  local: UserPreferences,
  synced: SyncedUserPreferences,
): UserPreferences {
  return { ...local, ...synced, preferredGenres: [...synced.preferredGenres] };
}

export function areSyncedUserPreferencesEqual(
  first: SyncedUserPreferences,
  second: SyncedUserPreferences,
): boolean {
  return first.downloadNetwork === second.downloadNetwork
    && first.downloadCompleteNotifications === second.downloadCompleteNotifications
    && first.parentalControlsEnabled === second.parentalControlsEnabled
    && first.preferredGenres.length === second.preferredGenres.length
    && first.preferredGenres.every((genre, index) => genre === second.preferredGenres[index]);
}
