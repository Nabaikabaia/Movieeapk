import type { DownloadItem } from './Downloads';

export type EpisodeIdentity = {
  seriesKey: string;
  seriesTitle: string;
  season?: number;
  episode?: number;
  episodeTitle?: string;
};

export function getEpisodeIdentity(item: DownloadItem): EpisodeIdentity | null {
  if (item.seriesKey && item.seriesTitle) {
    return {
      seriesKey: item.seriesKey,
      seriesTitle: item.seriesTitle,
      season: item.season,
      episode: item.episode,
      episodeTitle: item.episodeTitle,
    };
  }
  const match = item.title.match(/^(.*?)\s+S(\d+)\s+E(\d+)\s*·\s*([^·]*)/i);
  if (!match) return null;
  const seriesTitle = match[1].trim();
  return {
    seriesKey: `legacy:${seriesTitle.toLowerCase()}`,
    seriesTitle,
    season: Number(match[2]),
    episode: Number(match[3]),
    episodeTitle: match[4].trim() || undefined,
  };
}

export function episodeBelongsToSeries(
  item: DownloadItem,
  seriesKey?: string,
  seriesTitle?: string,
): boolean {
  const identity = getEpisodeIdentity(item);
  if (!identity) return false;
  if (seriesKey && identity.seriesKey === seriesKey) return true;

  const normalizedTitle = (seriesTitle || '').toLowerCase();
  if (!normalizedTitle || identity.seriesTitle.toLowerCase() !== normalizedTitle) return false;
  if (!seriesKey) return true;

  // A legacy series is already grouped by its synthetic title-based key.
  // For an identified series, only title-only legacy episodes may fall back
  // to the title; another explicitly identified series must never match here.
  if (seriesKey.startsWith('legacy:')) return false;
  return !(item.seriesKey && item.seriesTitle);
}

export function groupEpisodesBySeries(items: DownloadItem[]) {
  const groups = new Map<string, { key: string; title: string; posterUrl?: string; items: DownloadItem[] }>();
  const movies: DownloadItem[] = [];
  items.forEach((item) => {
    const identity = getEpisodeIdentity(item);
    if (!identity) {
      movies.push(item);
      return;
    }
    const group = groups.get(identity.seriesKey) || {
      key: identity.seriesKey,
      title: identity.seriesTitle,
      posterUrl: item.posterUrl,
      items: [],
    };
    if (!group.posterUrl && item.posterUrl) group.posterUrl = item.posterUrl;
    group.items.push(item);
    groups.set(identity.seriesKey, group);
  });
  return { groups: [...groups.values()], movies };
}

export function sortEpisodesNumerically(items: DownloadItem[]) {
  return [...items].sort((leftItem, rightItem) => {
    const left = getEpisodeIdentity(leftItem);
    const right = getEpisodeIdentity(rightItem);
    return (left?.season || 0) - (right?.season || 0) || (left?.episode || 0) - (right?.episode || 0);
  });
}
