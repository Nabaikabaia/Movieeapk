import React, { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useColors } from '@/hooks/useColors';
import { useAuth } from '@/lib/AuthContext';

export default function AuthCallbackScreen() {
  const colors = useColors();
  const router = useRouter();
  const params = useLocalSearchParams<{ code?: string | string[]; error?: string | string[] }>();
  const { exchangeCodeForSession } = useAuth();
  const [message, setMessage] = useState('Checking your email link…');
  const [failed, setFailed] = useState(false);
  const code = Array.isArray(params.code) ? params.code[0] : params.code;
  const providerError = Array.isArray(params.error) ? params.error[0] : params.error;

  useEffect(() => {
    let active = true;
    if (providerError) {
      setMessage('This email link could not be verified. Request a new link and try again.');
      setFailed(true);
    } else if (!code) {
      setMessage('The email link is incomplete. Request a new link and try again.');
      setFailed(true);
    } else {
      void exchangeCodeForSession(code).then((result) => {
        if (!active) return;
        if (result.error) {
          setMessage(result.error);
          setFailed(true);
        } else {
          setMessage('Email confirmed. Your account is ready.');
          router.replace('/account');
        }
      });
    }
    return () => {
      active = false;
    };
  }, [code, providerError, exchangeCodeForSession, router]);

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: colors.background }}>
      <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 20, textAlign: 'center' }}>
        {failed ? 'Email link issue' : 'Verifying account'}
      </Text>
      <Text accessibilityLiveRegion="polite" style={{ color: colors.mutedForeground, fontSize: 13, lineHeight: 19, textAlign: 'center', marginTop: 9 }}>
        {message}
      </Text>
      {failed ? (
        <Pressable
          onPress={() => router.replace('/account')}
          accessibilityRole="button"
          testID="auth-callback-account"
          style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 18, marginTop: 18, borderRadius: 13, backgroundColor: colors.primary }}
        >
          <Text style={{ color: colors.primaryForeground, fontFamily: 'Outfit_700Bold', fontSize: 12 }}>Return to account</Text>
        </Pressable>
      ) : null}
    </View>
  );
}
