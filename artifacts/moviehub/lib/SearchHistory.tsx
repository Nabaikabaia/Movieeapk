import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  loadSearchHistory,
  recordSearchQuery,
  removeSearchQuery,
  saveSearchHistory,
  type SearchHistoryEntry,
} from './searchHistoryCore';

type SearchHistoryContextValue = {
  items: SearchHistoryEntry[];
  isReady: boolean;
  storageError: string | null;
  record: (query: string) => void;
  remove: (query: string) => void;
  clear: () => void;
};

const SearchHistoryContext = createContext<SearchHistoryContextValue | null>(null);
const STORAGE_ERROR_MESSAGE = 'Search history could not be saved on this device.';

export function SearchHistoryProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<SearchHistoryEntry[]>([]);
  const [isReady, setIsReady] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const itemsRef = useRef<SearchHistoryEntry[]>([]);
  const readyRef = useRef(false);
  const mountedRef = useRef(true);
  const queuedRecordsRef = useRef<Array<{ query: string; searchedAt: number }>>([]);
  const writeQueueRef = useRef<Promise<void>>(Promise.resolve());

  const persist = useCallback((next: SearchHistoryEntry[]) => {
    writeQueueRef.current = writeQueueRef.current
      .catch(() => undefined)
      .then(() => saveSearchHistory(AsyncStorage, next))
      .then(() => {
        if (mountedRef.current) setStorageError(null);
      })
      .catch(() => {
        if (mountedRef.current) setStorageError(STORAGE_ERROR_MESSAGE);
      });
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    let active = true;
    void loadSearchHistory(AsyncStorage)
      .catch(() => {
        if (active) setStorageError(STORAGE_ERROR_MESSAGE);
        return [];
      })
      .then((stored) => {
        if (!active) return;
        const queued = queuedRecordsRef.current.splice(0);
        const next = queued.reduce(
          (history, entry) => recordSearchQuery(history, entry.query, entry.searchedAt),
          stored,
        );
        itemsRef.current = next;
        setItems(next);
        readyRef.current = true;
        setIsReady(true);
        if (queued.length) persist(next);
      });
    return () => {
      active = false;
      mountedRef.current = false;
    };
  }, [persist]);

  const record = useCallback((query: string) => {
    if (!readyRef.current) {
      queuedRecordsRef.current.push({ query, searchedAt: Date.now() });
      return;
    }
    const next = recordSearchQuery(itemsRef.current, query);
    itemsRef.current = next;
    setItems(next);
    persist(next);
  }, [persist]);

  const remove = useCallback((query: string) => {
    if (!readyRef.current) return;
    const next = removeSearchQuery(itemsRef.current, query);
    itemsRef.current = next;
    setItems(next);
    persist(next);
  }, [persist]);

  const clear = useCallback(() => {
    if (!readyRef.current) return;
    itemsRef.current = [];
    setItems([]);
    persist([]);
  }, [persist]);

  const value = useMemo(
    () => ({ items, isReady, storageError, record, remove, clear }),
    [items, isReady, storageError, record, remove, clear],
  );

  return <SearchHistoryContext.Provider value={value}>{children}</SearchHistoryContext.Provider>;
}

export function useSearchHistory() {
  const context = useContext(SearchHistoryContext);
  if (!context) throw new Error('SearchHistoryProvider is missing.');
  return context;
}
