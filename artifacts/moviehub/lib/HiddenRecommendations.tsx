import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Movie } from './providers';

type HiddenRecommendationsContextValue = {
  items: Movie[];
  isReady: boolean;
  hide: (movie: Movie) => void;
  restore: (subjectId: string) => void;
};

const STORAGE_KEY = 'moviehub-hidden-recommendations-v1';
const HiddenRecommendationsContext = createContext<HiddenRecommendationsContextValue | null>(null);

function validMovie(value: unknown): value is Movie {
  return !!value
    && typeof value === 'object'
    && typeof (value as Movie).subjectId === 'string'
    && !!(value as Movie).subjectId
    && typeof (value as Movie).title === 'string'
    && !!(value as Movie).title;
}

export function HiddenRecommendationsProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<Movie[]>([]);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(STORAGE_KEY).then((saved) => {
      if (!active || !saved) return;
      const parsed: unknown = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        const seen = new Set<string>();
        setItems(parsed.filter(validMovie).filter((movie) => {
          if (seen.has(movie.subjectId)) return false;
          seen.add(movie.subjectId);
          return true;
        }));
      }
    }).catch(() => undefined).finally(() => {
      if (active) setIsReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (isReady) {
      void AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items)).catch(() => undefined);
    }
  }, [isReady, items]);

  const hide = useCallback((movie: Movie) => {
    if (!movie.subjectId || !movie.title) return;
    setItems((current) => current.some((item) => item.subjectId === movie.subjectId)
      ? current
      : [movie, ...current]);
  }, []);

  const restore = useCallback((subjectId: string) => {
    setItems((current) => current.filter((movie) => movie.subjectId !== subjectId));
  }, []);

  const value = useMemo(
    () => ({ items, isReady, hide, restore }),
    [items, isReady, hide, restore],
  );

  return (
    <HiddenRecommendationsContext.Provider value={value}>
      {children}
    </HiddenRecommendationsContext.Provider>
  );
}

export function useHiddenRecommendations() {
  const context = useContext(HiddenRecommendationsContext);
  if (!context) throw new Error('HiddenRecommendationsProvider is missing.');
  return context;
}
