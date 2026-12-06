import type { AudioOption } from './providers';
import type { DownloadItem } from './Downloads';

export type DownloadVariantSelection = {
  kind: 'movie' | 'episode';
  sourceSubjectId: string;
  sourceDetailPath?: string;
  seriesKey?: string;
  seriesTitle?: string;
  season?: number;
  episode?: number;
  baseTitle: string;
  audioVariantKey: string;
  audioLabel: string;
  resolution: string;
};

type EpisodeIdentity = {
  seriesKey: string;
  seriesTitle: string;
  season: number;
  episode: number;
};

function normalizeLabel(value: string): string {
  return value.replace(/\s+/g, ' ').trim().toLocaleLowerCase();
}

export function normalizeDownloadResolution(value: unknown): string {
  const raw = String(value || '').trim().toLocaleLowerCase();
  const pixels = raw.match(/(\d{3,4})\s*p?/);
  if (pixels) return pixels[1];
  const cinema = raw.match(/\b(2k|4k|8k)\b/);
  if (cinema) return cinema[1];
  return raw.replace(/\s+/g, '');
}

export function getDownloadVariantLabels(item: Pick<DownloadItem, 'audioLabel' | 'resolution'>): string[] {
  const labels: string[] = [];
  const audioLabel = typeof item.audioLabel === 'string' ? item.audioLabel.trim() : '';
  if (audioLabel && audioLabel.toLocaleLowerCase() !== 'selected audio') labels.push(`Audio · ${audioLabel}`);

  const resolution = normalizeDownloadResolution(item.resolution);
  if (resolution) {
    labels.push(/^\d{3,4}$/.test(resolution)
      ? `${resolution}p`
      : resolution.toLocaleUpperCase());
  }
  return labels;
}

export function getDownloadAudioVariantKey(
  selectedAudio: string,
  tracks: AudioOption[],
): string {
  if (!selectedAudio || selectedAudio === 'auto') return 'auto';
  const track = tracks.find((item) => item.id === selectedAudio || item.code === selectedAudio);
  if (!track) return `track:${normalizeLabel(selectedAudio)}`;
  if (track.kind === 'dub') {
    return `dub:${track.sourceSubjectId || track.id || track.code}`;
  }
  return `track:${track.code || track.id || selectedAudio}`;
}

export function getDownloadAudioLabel(selectedAudio: string, tracks: AudioOption[]): string {
  if (!selectedAudio || selectedAudio === 'auto') return 'Auto';
  const track = tracks.find((item) => item.id === selectedAudio || item.code === selectedAudio);
  return track?.language || track?.label || 'Selected audio';
}

function getEpisodeIdentity(item: DownloadItem): EpisodeIdentity | null {
  if (item.seriesKey && item.seriesTitle && typeof item.season === 'number' && typeof item.episode === 'number') {
    return {
      seriesKey: item.seriesKey,
      seriesTitle: item.seriesTitle,
      season: item.season,
      episode: item.episode,
    };
  }
  const match = String(item.title || '').match(/^(.*?)\s+S(\d+)\s+E(\d+)\s*·\s*([^·]*)/i);
  if (!match) return null;
  const seriesTitle = match[1].trim();
  return {
    seriesKey: `legacy:${seriesTitle.toLocaleLowerCase()}`,
    seriesTitle,
    season: Number(match[2]),
    episode: Number(match[3]),
  };
}

function getStoredResolution(item: DownloadItem): string {
  if (item.resolution) return normalizeDownloadResolution(item.resolution);
  const match = String(item.title || '').match(/(?:·\s*)(\d{3,4})\s*p\s*$/i);
  return match ? normalizeDownloadResolution(match[1]) : '';
}

function getLegacyAudioLabel(item: DownloadItem, baseTitle: string): string | null {
  const withoutResolution = String(item.title || '').replace(/(?:·\s*)\d{3,4}\s*p\s*$/i, '').trim();
  const base = normalizeLabel(baseTitle);
  const stored = normalizeLabel(withoutResolution);
  if (stored === base) return 'auto';
  const prefix = `${base} · `;
  if (!stored.startsWith(prefix)) return null;
  return withoutResolution.slice(withoutResolution.toLocaleLowerCase().indexOf(prefix) + prefix.length).trim();
}

export function matchesDownloadVariant(
  item: DownloadItem,
  selection: DownloadVariantSelection,
): boolean {
  if (item.state === 'cancelled') return false;

  if (selection.kind === 'episode') {
    const identity = getEpisodeIdentity(item);
    if (!identity || identity.season !== selection.season || identity.episode !== selection.episode) return false;
    const sameSeries = identity.seriesKey === selection.seriesKey
      || (identity.seriesKey.startsWith('legacy:')
        && normalizeLabel(identity.seriesTitle) === normalizeLabel(selection.seriesTitle || ''));
    if (!sameSeries) return false;
  } else if (getEpisodeIdentity(item)) {
    return false;
  }

  if (item.sourceSubjectId && item.sourceSubjectId !== selection.sourceSubjectId) return false;
  if (
    item.sourceDetailPath
    && selection.sourceDetailPath
    && item.sourceDetailPath !== selection.sourceDetailPath
  ) return false;
  if (getStoredResolution(item) !== normalizeDownloadResolution(selection.resolution)) return false;

  if (item.audioVariantKey) return item.audioVariantKey === selection.audioVariantKey;
  const legacyAudio = getLegacyAudioLabel(item, selection.baseTitle);
  if (legacyAudio === 'auto') return selection.audioVariantKey === 'auto';
  return Boolean(
    legacyAudio
    && selection.audioVariantKey !== 'auto'
    && normalizeLabel(legacyAudio) === normalizeLabel(selection.audioLabel),
  );
}

export function findMatchingDownloadVariant(
  items: DownloadItem[],
  selection: DownloadVariantSelection,
): DownloadItem | undefined {
  return items.find((item) => matchesDownloadVariant(item, selection));
}
