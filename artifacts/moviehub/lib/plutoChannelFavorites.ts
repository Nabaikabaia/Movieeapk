export const PLUTO_CHANNEL_FAVORITES_KEY = 'moviehub-pluto-channel-favorites-v1';
const PLUTO_MEDIA_HOSTS = ['pluto.tv', 'plutotv.net'];

export type PlutoFavoriteStorage = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
};

export function getPlutoChannelKey(channel: any): string {
  return String(channel?.id || channel?._id || channel?.slug || channel?.name || channel?.title || '').trim();
}

export function getPlutoPlaybackId(channel: any): string {
  const candidates = [
    channel?.id,
    channel?._id,
    channel?.channelId,
    channel?.channel_id,
    channel?.streamId,
    channel?.stream_id,
  ];
  for (const candidate of candidates) {
    const id = String(candidate || '').trim();
    if (id && !['undefined', 'null', '0'].includes(id.toLowerCase())) return id;
  }
  for (const value of [channel?.streamUrl, channel?.stream_url, channel?.playUrl, channel?.play_url]) {
    if (typeof value !== 'string') continue;
    try {
      const id = new URL(value).searchParams.get('id')?.trim() || '';
      if (id && !['undefined', 'null', '0'].includes(id.toLowerCase())) return id;
    } catch {
      // Ignore malformed provider links instead of routing to a guessed channel id.
    }
  }
  return '';
}

export function isTrustedPlutoMediaUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false;
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === 'https:'
      && !url.username
      && !url.password
      && url.pathname.toLowerCase().endsWith('.m3u8')
      && PLUTO_MEDIA_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

export function getPlutoPlaybackUrl(channel: any): string {
  for (const value of [channel?.streamUrl, channel?.stream_url, channel?.playUrl, channel?.play_url]) {
    if (typeof value !== 'string') continue;
    try {
      const url = new URL(value);
      if (url.username || url.password || url.searchParams.has('id')) continue;
      if (!isTrustedPlutoMediaUrl(value)) continue;
      return url.toString();
    } catch {
      // Ignore malformed provider links rather than constructing a URL.
    }
  }
  return '';
}

export function getPlutoPlaybackTarget(channel: any): { channelId?: string; url?: string } | undefined {
  const channelId = getPlutoPlaybackId(channel);
  if (channelId) return { channelId };
  const url = getPlutoPlaybackUrl(channel);
  return url ? { url } : undefined;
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
