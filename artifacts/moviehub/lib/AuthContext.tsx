import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { authSupabase, isSupabaseAuthConfigured } from './authSupabase';

export type AuthActionResult = {
  error?: string;
  requiresEmailConfirmation?: boolean;
};

type AuthContextValue = {
  user: User | null;
  isReady: boolean;
  isConfigured: boolean;
  signUp: (email: string, password: string, redirectTo: string) => Promise<AuthActionResult>;
  signIn: (email: string, password: string) => Promise<AuthActionResult>;
  sendPasswordReset: (email: string, redirectTo: string) => Promise<AuthActionResult>;
  updatePassword: (password: string) => Promise<AuthActionResult>;
  exchangeCodeForSession: (code: string) => Promise<AuthActionResult>;
  signOut: () => Promise<AuthActionResult>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

function safeAuthError(error: unknown): string {
  const message = error && typeof error === 'object' && 'message' in error
    ? String((error as { message?: unknown }).message || '').toLowerCase()
    : '';
  const code = error && typeof error === 'object' && 'code' in error
    ? String((error as { code?: unknown }).code || '').toLowerCase()
    : '';
  const combined = `${code} ${message}`;

  if (combined.includes('invalid login credentials') || combined.includes('invalid_credentials')) {
    return 'Email or password is incorrect.';
  }
  if (combined.includes('email not confirmed')) {
    return 'Confirm your email before signing in.';
  }
  if (combined.includes('already registered') || combined.includes('user_already_exists')) {
    return 'An account with this email already exists. Try signing in.';
  }
  if (combined.includes('password') && (combined.includes('weak') || combined.includes('least'))) {
    return 'Choose a stronger password and try again.';
  }
  if (combined.includes('rate limit') || combined.includes('too many requests')) {
    return 'Too many attempts. Wait a little and try again.';
  }
  if (combined.includes('network') || combined.includes('fetch')) {
    return 'Could not reach sign-in. Check your connection and try again.';
  }
  return 'Could not complete that account request. Please try again.';
}

function missingConfiguration(): AuthActionResult {
  return { error: 'Account sign-in is not configured yet. Check the Supabase project settings.' };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    if (!authSupabase) {
      setIsReady(true);
      return undefined;
    }

    let active = true;
    const { data: { subscription } } = authSupabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession);
      setIsReady(true);
    });

    void authSupabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      setSession(error ? null : data.session);
      setIsReady(true);
    }).catch(() => {
      if (active) {
        setSession(null);
        setIsReady(true);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const signUp = useCallback(async (email: string, password: string, redirectTo: string) => {
    if (!authSupabase) return missingConfiguration();
    try {
      const { data, error } = await authSupabase.auth.signUp({
        email,
        password,
        options: { emailRedirectTo: redirectTo },
      });
      if (error) return { error: safeAuthError(error) };
      return { requiresEmailConfirmation: !data.session };
    } catch (error) {
      return { error: safeAuthError(error) };
    }
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!authSupabase) return missingConfiguration();
    try {
      const { error } = await authSupabase.auth.signInWithPassword({ email, password });
      return error ? { error: safeAuthError(error) } : {};
    } catch (error) {
      return { error: safeAuthError(error) };
    }
  }, []);

  const sendPasswordReset = useCallback(async (email: string, redirectTo: string) => {
    if (!authSupabase) return missingConfiguration();
    try {
      const { error } = await authSupabase.auth.resetPasswordForEmail(email, { redirectTo });
      return error ? { error: safeAuthError(error) } : {};
    } catch (error) {
      return { error: safeAuthError(error) };
    }
  }, []);

  const updatePassword = useCallback(async (password: string) => {
    if (!authSupabase) return missingConfiguration();
    try {
      const { error } = await authSupabase.auth.updateUser({ password });
      return error ? { error: safeAuthError(error) } : {};
    } catch (error) {
      return { error: safeAuthError(error) };
    }
  }, []);

  const exchangeCodeForSession = useCallback(async (code: string) => {
    if (!authSupabase) return missingConfiguration();
    try {
      const { error } = await authSupabase.auth.exchangeCodeForSession(code);
      return error ? { error: safeAuthError(error) } : {};
    } catch (error) {
      return { error: safeAuthError(error) };
    }
  }, []);

  const signOut = useCallback(async () => {
    if (!authSupabase) return missingConfiguration();
    try {
      const { error } = await authSupabase.auth.signOut();
      return error ? { error: safeAuthError(error) } : {};
    } catch (error) {
      return { error: safeAuthError(error) };
    }
  }, []);

  const value = useMemo(() => ({
    user: session?.user ?? null,
    isReady,
    isConfigured: isSupabaseAuthConfigured,
    signUp,
    signIn,
    sendPasswordReset,
    updatePassword,
    exchangeCodeForSession,
    signOut,
  }), [session, isReady, signUp, signIn, sendPasswordReset, updatePassword, exchangeCodeForSession, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('AuthProvider is missing.');
  return context;
}
