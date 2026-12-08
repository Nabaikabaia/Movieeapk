import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import { useAuth } from '@/lib/AuthContext';
import { useUserPreferences, type SettingsSyncStatus } from '@/lib/UserPreferences';

type AccountMode = 'sign_in' | 'sign_up' | 'reset';

function syncLabel(status: SettingsSyncStatus): string {
  switch (status) {
    case 'local': return 'Guest settings are saved on this device.';
    case 'loading': return 'Loading your settings…';
    case 'syncing': return 'Syncing settings securely…';
    case 'synced': return 'Your settings are synced to your account.';
    case 'offline': return 'Saved on this device. Sync will retry when online.';
    case 'conflict': return 'This device and your account have different settings.';
    case 'setup_required': return 'Account storage needs setup in your Supabase project.';
    default: return 'Settings are saved on this device. Sync could not finish.';
  }
}

export default function AccountScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const auth = useAuth();
  const {
    syncStatus,
    syncConflict,
    retrySync,
    resolveSyncConflict,
  } = useUserPreferences();
  const [mode, setMode] = useState<AccountMode>('sign_in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [notice, setNotice] = useState('');

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/me');
  };

  const submit = async () => {
    setErrorMessage('');
    setNotice('');
    const normalizedEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      setErrorMessage('Enter a valid email address.');
      return;
    }
    if (mode !== 'reset' && password.length < 8) {
      setErrorMessage('Use a password with at least 8 characters.');
      return;
    }
    if (mode === 'sign_up' && password !== confirmPassword) {
      setErrorMessage('The passwords do not match.');
      return;
    }

    setBusy(true);
    try {
      if (mode === 'reset') {
        const result = await auth.sendPasswordReset(
          normalizedEmail,
          Linking.createURL('auth/reset-password'),
        );
        if (result.error) setErrorMessage(result.error);
        else setNotice('If an account exists for that email, a reset link has been sent.');
        return;
      }

      if (mode === 'sign_up') {
        const result = await auth.signUp(
          normalizedEmail,
          password,
          Linking.createURL('auth/callback'),
        );
        if (result.error) setErrorMessage(result.error);
        else if (result.requiresEmailConfirmation) {
          setNotice('Check your email to confirm your account, then return to Moviehub.');
        } else {
          setNotice('Account created. Your settings will sync after setup is complete.');
        }
        return;
      }

      const result = await auth.signIn(normalizedEmail, password);
      if (result.error) setErrorMessage(result.error);
      else setNotice('Signed in. Loading your account settings…');
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setErrorMessage('');
    setBusy(true);
    try {
      const result = await auth.signOut();
      if (result.error) setErrorMessage(result.error);
      else setNotice('You are signed out. Guest settings remain on this device.');
    } finally {
      setBusy(false);
    }
  };

  const primaryLabel = mode === 'sign_up'
    ? 'Create account'
    : mode === 'reset'
      ? 'Send reset link'
      : 'Sign in';

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top + 14,
          paddingHorizontal: 20,
          paddingBottom: insets.bottom + 28,
        }}
      >
        <Pressable
          onPress={goBack}
          accessibilityRole="button"
          accessibilityLabel="Back to Me"
          testID="account-back"
          style={{ width: 42, height: 42, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}
        >
          <Ionicons name="arrow-back" size={19} color={colors.foreground} />
        </Pressable>

        <View style={{ marginTop: 26, marginBottom: 20 }}>
          <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 10, letterSpacing: 1.5 }}>MOVIEHUB ACCOUNT</Text>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_800ExtraBold', fontSize: 31, marginTop: 5 }}>
            {auth.user ? 'Your account' : mode === 'sign_up' ? 'Create account' : mode === 'reset' ? 'Reset password' : 'Welcome back'}
          </Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 13, lineHeight: 19, marginTop: 6 }}>
            {auth.user
              ? 'Your selected Moviehub settings can follow you across devices.'
              : 'Sign in to keep your Moviehub settings with your account.'}
          </Text>
        </View>

        {auth.user ? (
          <View style={{ padding: 17, borderRadius: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11 }}>
              <View style={{ width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(228,17,17,.15)' }}>
                <Ionicons name="person-circle-outline" size={24} color={colors.primary} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 14 }}>Signed in</Text>
                <Text numberOfLines={1} style={{ color: colors.mutedForeground, fontSize: 11, marginTop: 3 }}>{auth.user.email || 'Moviehub account'}</Text>
              </View>
            </View>
            <Text accessibilityLiveRegion="polite" testID="settings-sync-status" style={{ color: colors.mutedForeground, fontSize: 12, lineHeight: 18, marginTop: 15 }}>
              {syncLabel(syncStatus)}
            </Text>
            {syncConflict ? (
              <View style={{ marginTop: 14, padding: 13, borderRadius: 14, backgroundColor: colors.secondary }}>
                <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 12 }}>Choose which settings to keep</Text>
                <Text style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 16, marginTop: 5 }}>
                  Nothing has been overwritten. Keep this device&apos;s settings or load the settings saved to your account.
                </Text>
                <View style={{ flexDirection: 'row', gap: 9, marginTop: 12 }}>
                  <ActionButton
                    label="Use this device"
                    onPress={() => void resolveSyncConflict('device')}
                    colors={colors}
                    testID="settings-conflict-device"
                    secondary
                  />
                  <ActionButton
                    label="Use account"
                    onPress={() => void resolveSyncConflict('account')}
                    colors={colors}
                    testID="settings-conflict-account"
                  />
                </View>
              </View>
            ) : null}
            {syncStatus === 'offline' || syncStatus === 'error' || syncStatus === 'setup_required' ? (
              <Pressable
                onPress={retrySync}
                accessibilityRole="button"
                testID="retry-settings-sync"
                style={{ alignSelf: 'flex-start', paddingVertical: 10 }}
              >
                <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 12 }}>
                  {syncStatus === 'setup_required' ? 'Check setup again' : 'Retry sync'}
                </Text>
              </Pressable>
            ) : null}
            <ActionButton label="Sign out" onPress={() => void signOut()} colors={colors} testID="sign-out" secondary />
          </View>
        ) : (
          <>
            {!auth.isConfigured ? (
              <View style={{ padding: 14, borderRadius: 14, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
                <Text style={{ color: colors.mutedForeground, fontSize: 12, lineHeight: 18 }}>
                  Account sign-in is not configured. Add the Supabase URL and publishable key to Replit Secrets and GitHub Actions secrets.
                </Text>
              </View>
            ) : null}

            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 16, padding: 5, borderRadius: 15, backgroundColor: colors.card }}>
              {([
                ['sign_in', 'Sign in'],
                ['sign_up', 'Create account'],
              ] as const).map(([value, label]) => (
                <Pressable
                  key={value}
                  onPress={() => { setMode(value); setErrorMessage(''); setNotice(''); }}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: mode === value }}
                  testID={`account-mode-${value}`}
                  style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 42, paddingHorizontal: 7, borderRadius: 11, backgroundColor: mode === value ? colors.secondary : 'transparent' }}
                >
                  <Text style={{ color: mode === value ? colors.foreground : colors.mutedForeground, fontFamily: 'Outfit_700Bold', fontSize: 12 }}>{label}</Text>
                </Pressable>
              ))}
            </View>

            <View style={{ gap: 13, padding: 16, borderRadius: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
              <Field
                label="Email"
                value={email}
                onChangeText={setEmail}
                placeholder="you@example.com"
                keyboardType="email-address"
                autoComplete="email"
                testID="account-email"
                colors={colors}
              />
              {mode !== 'reset' ? (
                <Field
                  label="Password"
                  value={password}
                  onChangeText={setPassword}
                  placeholder="At least 8 characters"
                  autoComplete={mode === 'sign_up' ? 'new-password' : 'current-password'}
                  secureTextEntry
                  testID="account-password"
                  colors={colors}
                />
              ) : null}
              {mode === 'sign_up' ? (
                <Field
                  label="Confirm password"
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  placeholder="Enter your password again"
                  autoComplete="new-password"
                  secureTextEntry
                  testID="account-confirm-password"
                  colors={colors}
                />
              ) : null}

              {errorMessage ? (
                <Text accessibilityRole="alert" testID="account-error" style={{ color: colors.destructive, fontSize: 12, lineHeight: 18 }}>{errorMessage}</Text>
              ) : null}
              {notice ? (
                <Text accessibilityLiveRegion="polite" testID="account-notice" style={{ color: colors.mutedForeground, fontSize: 12, lineHeight: 18 }}>{notice}</Text>
              ) : null}

              <Pressable
                onPress={() => void submit()}
                disabled={busy || !auth.isReady || !auth.isConfigured}
                accessibilityRole="button"
                testID="account-submit"
                style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: colors.primary, opacity: busy || !auth.isReady || !auth.isConfigured ? 0.55 : 1 }}
              >
                <Text style={{ color: colors.primaryForeground, fontFamily: 'Outfit_700Bold', fontSize: 13 }}>
                  {busy ? 'Please wait…' : primaryLabel}
                </Text>
              </Pressable>

              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                {mode === 'sign_in' ? (
                  <Pressable onPress={() => { setMode('reset'); setErrorMessage(''); setNotice(''); }} testID="forgot-password">
                    <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>Forgot password?</Text>
                  </Pressable>
                ) : (
                  <Pressable onPress={() => { setMode('sign_in'); setErrorMessage(''); setNotice(''); }}>
                    <Text style={{ color: colors.mutedForeground, fontSize: 11 }}>Back to sign in</Text>
                  </Pressable>
                )}
                <Text style={{ color: colors.mutedForeground, fontSize: 10 }}>Your files stay on this device.</Text>
              </View>
            </View>
          </>
        )}

        <View style={{ flexDirection: 'row', gap: 9, alignItems: 'flex-start', padding: 13, marginTop: 16, borderRadius: 15, backgroundColor: colors.card }}>
          <Ionicons name="shield-checkmark-outline" size={17} color={colors.primary} style={{ marginTop: 1 }} />
          <Text style={{ flex: 1, color: colors.mutedForeground, fontSize: 10, lineHeight: 15 }}>
            Only your chosen settings sync. Watch history, saved titles, downloads, local videos, and this phone&apos;s notification permission stay local.
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType,
  autoComplete,
  secureTextEntry,
  testID,
  colors,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: 'email-address';
  autoComplete?: 'email' | 'new-password' | 'current-password';
  secureTextEntry?: boolean;
  testID: string;
  colors: ReturnType<typeof useColors>;
}) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 11 }}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.mutedForeground}
        keyboardType={keyboardType}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete={autoComplete}
        secureTextEntry={secureTextEntry}
        accessibilityLabel={label}
        testID={testID}
        style={{ minHeight: 47, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, color: colors.foreground, fontSize: 13 }}
      />
    </View>
  );
}

function ActionButton({
  label,
  onPress,
  colors,
  testID,
  secondary,
}: {
  label: string;
  onPress: () => void;
  colors: ReturnType<typeof useColors>;
  testID: string;
  secondary?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      testID={testID}
      style={{ flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8, borderRadius: 12, backgroundColor: secondary ? colors.secondary : colors.primary }}
    >
      <Text style={{ color: secondary ? colors.foreground : colors.primaryForeground, fontFamily: 'Outfit_700Bold', fontSize: 11 }}>{label}</Text>
    </Pressable>
  );
}
