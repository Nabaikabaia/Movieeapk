import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  areSyncedUserPreferencesEqual,
  mergeSyncedUserPreferences,
  normalizeSyncedUserPreferences,
  parseStoredUserPreferences,
  toSyncedUserPreferences,
} from '../lib/userSettingsSync.ts';

const defaults = {
  downloadNetwork: 'any',
  preferredGenres: [],
  preferredSubtitleLanguage: '',
  downloadCompleteNotifications: false,
  parentalControlsEnabled: true,
  onboardingComplete: false,
  appTourComplete: false,
};

const legacy = parseStoredUserPreferences(JSON.stringify({
  downloadNetwork: 'wifi',
  preferredGenres: ['action', 'action', 'drama', 4],
  downloadCompleteNotifications: true,
  parentalControlsEnabled: false,
  onboardingComplete: true,
  preferredSubtitleLanguage: '  French  ',
}), defaults);
assert.equal(legacy.dirty, true, 'legacy guest settings must be preserved for first sign-in');
assert.equal(legacy.preferences.downloadNetwork, 'wifi');
assert.deepEqual(legacy.preferences.preferredGenres, ['action', 'drama']);
assert.equal(legacy.preferences.parentalControlsEnabled, false);
assert.equal(legacy.preferences.preferredSubtitleLanguage, 'French', 'the subtitle download preference should persist locally');
assert.equal(legacy.preferences.appTourComplete, false);

const stored = parseStoredUserPreferences(JSON.stringify({
  version: 2,
  preferences: { ...defaults, preferredGenres: ['comedy'] },
  updatedAt: 1234,
  dirty: false,
}), defaults);
assert.equal(stored.updatedAt, 1234);
assert.equal(stored.dirty, false);

const cloud = normalizeSyncedUserPreferences({
  downloadNetwork: 'cellular',
  preferredGenres: ['drama', 'thriller'],
  downloadCompleteNotifications: true,
  parentalControlsEnabled: false,
  onboardingComplete: true,
  unrelated: 'ignored',
}, defaults);
assert.deepEqual(Object.keys(cloud), [
  'downloadNetwork',
  'preferredGenres',
  'downloadCompleteNotifications',
  'parentalControlsEnabled',
], 'only the selected account settings may sync');
const merged = mergeSyncedUserPreferences(legacy.preferences, cloud);
assert.equal(merged.downloadNetwork, 'cellular');
assert.deepEqual(merged.preferredGenres, ['drama', 'thriller']);
assert.equal(merged.onboardingComplete, true, 'local-only fields must not be replaced by cloud settings');
assert.equal(merged.appTourComplete, false);
assert.equal(merged.preferredSubtitleLanguage, 'French', 'subtitle language remains on the device instead of syncing to the account');
assert.equal(
  areSyncedUserPreferencesEqual(toSyncedUserPreferences(merged), cloud),
  true,
);
assert.equal(
  areSyncedUserPreferencesEqual(
    { ...cloud, preferredGenres: [...cloud.preferredGenres].reverse() },
    cloud,
  ),
  false,
  'genre order changes should be treated as a settings change',
);

const migration = await readFile(new URL('../supabase/migrations/20261201000000_moviehub_user_settings.sql', import.meta.url), 'utf8');
assert.match(migration, /enable row level security/i);
assert.match(migration, /revoke all on table public\.moviehub_user_settings from anon, authenticated/i);
assert.match(migration, /grant select, insert, update on table public\.moviehub_user_settings to authenticated/i);
assert.equal((migration.match(/auth\.uid\(\)/g) || []).length, 4, 'each read/write policy must restrict rows to the signed-in user');
assert.doesNotMatch(migration, /grant .* to anon/i, 'unauthenticated users must not receive table access');
assert.doesNotMatch(migration, /service_role/i, 'the app migration must not grant or expose service-role access');

const client = await readFile(new URL('../lib/authSupabase.ts', import.meta.url), 'utf8');
assert.match(client, /EXPO_PUBLIC_AUTH_SUPABASE_URL/);
assert.match(client, /EXPO_PUBLIC_AUTH_SUPABASE_PUBLISHABLE_KEY/);
assert.match(client, /persistSession:\s*true/);
assert.match(client, /flowType:\s*'pkce'/);
assert.doesNotMatch(client, /SUPABASE_PUBLISHABLE_KEY\s*\|\|/);

const auth = await readFile(new URL('../lib/AuthContext.tsx', import.meta.url), 'utf8');
assert.match(auth, /onAuthStateChange/);
assert.match(auth, /getSession\(\)/);
assert.match(auth, /signUp/);
assert.match(auth, /signInWithPassword/);
assert.match(auth, /resetPasswordForEmail/);
assert.match(auth, /exchangeCodeForSession/);
assert.match(auth, /signOut/);

const provider = await readFile(new URL('../lib/UserPreferences.tsx', import.meta.url), 'utf8');
assert.match(provider, /addNetworkStateListener/);
assert.match(provider, /AppState\.addEventListener/);
assert.match(provider, /resolveSyncConflict/);
assert.match(provider, /STORAGE_KEY}:account:\$\{userId\}/);
assert.match(provider, /'offline'/);
assert.match(provider, /MOVIEHUB_SETTINGS_CONFLICT/);
assert.match(provider, /previousCloud/);
assert.match(provider, /\.eq\('updated_at', expectedUpdatedAt\)/);

const accountUi = await readFile(new URL('../app/account.tsx', import.meta.url), 'utf8');
assert.ok(accountUi.includes('account-mode-${value}'), 'account mode tabs should expose stable automation IDs');
assert.match(accountUi, /'sign_in'/);
assert.match(accountUi, /'sign_up'/);
assert.match(accountUi, /forgot-password/);
assert.match(accountUi, /settings-conflict-device/);
assert.match(accountUi, /settings-conflict-account/);

console.log('Settings sync checks passed: guest preservation, local-only field isolation, session/auth wiring, offline retry, account UI, and RLS/client configuration.');
