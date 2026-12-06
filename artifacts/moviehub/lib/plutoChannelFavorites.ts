export const PLUTO_CHANNEL_FAVORITES_KEY = 'moviehub-pluto-channel-favorites-v1';

export type PlutoFavoriteStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
};

export function getPlutoChannelKey(channel: any): string {
  return String(channel?.id || channel?._id || channel?.slug || channel?.name || channel?.title || '').trim();
}

export function parsePlutoFavoriteIds(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((id): id is string => typeof id === 'string' && !!id.trim()).map((id) => id.trim()))];
  } catch {
    return [];
  }
}

export function togglePlutoFavoriteIds(ids: readonly string[], id: string): string[] {
  const key = id.trim();
  if (!key) return [...ids];
  return ids.includes(key) ? ids.filter((saved) => saved !== key) : [key, ...ids];
}

export async function loadPlutoFavoriteIds(storage: PlutoFavoriteStorage): Promise<string[]> {
  return parsePlutoFavoriteIds(await storage.getItem(PLUTO_CHANNEL_FAVORITES_KEY));
}

export async function savePlutoFavoriteIds(storage: PlutoFavoriteStorage, ids: readonly string[]): Promise<void> {
  await storage.setItem(PLUTO_CHANNEL_FAVORITES_KEY, JSON.stringify(ids));
}
