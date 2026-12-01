import React, { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useColors } from '@/hooks/useColors';
import { useAuth } from '@/lib/AuthContext';

export default function ResetPasswordScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ code?: string | string[] }>();
  const { exchangeCodeForSession, updatePassword } = useAuth();
  const [linkReady, setLinkReady] = useState(false);
  const [checkingLink, setCheckingLink] = useState(true);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const code = Array.isArray(params.code) ? params.code[0] : params.code;

  useEffect(() => {
    let active = true;
    if (!code) {
      setMessage('This reset link is incomplete. Request a new password reset link.');
      setCheckingLink(false);
      return undefined;
    }
    void exchangeCodeForSession(code).then((result) => {
      if (!active) return;
      if (result.error) setMessage(result.error);
      else setLinkReady(true);
      setCheckingLink(false);
    });
    return () => {
      active = false;
    };
  }, [code, exchangeCodeForSession]);

  const savePassword = async () => {
    setMessage('');
    if (password.length < 8) {
      setMessage('Use a password with at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setMessage('The passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const result = await updatePassword(password);
      if (result.error) setMessage(result.error);
      else {
        setMessage('Password updated. You can continue using Moviehub.');
        setTimeout(() => router.replace('/account'), 800);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 22, paddingTop: insets.top + 22, paddingBottom: insets.bottom + 22 }} keyboardShouldPersistTaps="handled">
        <View style={{ padding: 18, borderRadius: 20, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
          <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 10, letterSpacing: 1.4 }}>MOVIEHUB ACCOUNT</Text>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_800ExtraBold', fontSize: 26, marginTop: 6 }}>Set a new password</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 12, lineHeight: 18, marginTop: 6 }}>
            {checkingLink ? 'Verifying your reset link…' : 'Choose a new password for your account.'}
          </Text>

          {linkReady ? (
            <View style={{ gap: 11, marginTop: 17 }}>
              <TextInput
                value={password}
                onChangeText={setPassword}
                placeholder="At least 8 characters"
                placeholderTextColor={colors.mutedForeground}
                autoCapitalize="none"
                autoComplete="new-password"
                secureTextEntry
                accessibilityLabel="New password"
                testID="reset-password"
                style={{ minHeight: 48, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, color: colors.foreground }}
              />
              <TextInput
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                placeholder="Confirm new password"
                placeholderTextColor={colors.mutedForeground}
                autoCapitalize="none"
                autoComplete="new-password"
                secureTextEntry
                accessibilityLabel="Confirm new password"
                testID="reset-password-confirm"
                style={{ minHeight: 48, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.background, color: colors.foreground }}
              />
              <Pressable
                onPress={() => void savePassword()}
                disabled={busy}
                accessibilityRole="button"
                testID="reset-password-submit"
                style={{ minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: colors.primary, opacity: busy ? 0.6 : 1 }}
              >
                <Text style={{ color: colors.primaryForeground, fontFamily: 'Outfit_700Bold', fontSize: 12 }}>
                  {busy ? 'Saving…' : 'Update password'}
                </Text>
              </Pressable>
            </View>
          ) : null}

          {message ? (
            <Text accessibilityLiveRegion="polite" testID="reset-password-message" style={{ color: colors.mutedForeground, fontSize: 12, lineHeight: 18, marginTop: 12 }}>
              {message}
            </Text>
          ) : null}
          {!checkingLink && !linkReady ? (
            <Pressable onPress={() => router.replace('/account')} style={{ paddingVertical: 12, alignSelf: 'flex-start' }}>
              <Text style={{ color: colors.primary, fontFamily: 'Outfit_700Bold', fontSize: 12 }}>Return to sign in</Text>
            </Pressable>
          ) : null}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
