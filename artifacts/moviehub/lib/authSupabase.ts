import 'react-native-url-polyfill/auto';
import { AppState, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

const authSupabaseUrl = process.env.EXPO_PUBLIC_AUTH_SUPABASE_URL?.trim() || '';
const authSupabasePublishableKey = process.env.EXPO_PUBLIC_AUTH_SUPABASE_PUBLISHABLE_KEY?.trim() || '';

function isSecureSupabaseUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

export const isSupabaseAuthConfigured = Boolean(
  isSecureSupabaseUrl(authSupabaseUrl) && authSupabasePublishableKey,
);

export const authSupabase = isSupabaseAuthConfigured
  ? createClient(authSupabaseUrl, authSupabasePublishableKey, {
    auth: {
      ...(Platform.OS !== 'web' ? { storage: AsyncStorage } : {}),
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: false,
      flowType: 'pkce',
    },
  })
  : null;

if (authSupabase && Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') authSupabase.auth.startAutoRefresh();
    else authSupabase.auth.stopAutoRefresh();
  });
}
