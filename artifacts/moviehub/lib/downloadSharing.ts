type ShareableDownload = {
  state: string;
  localUri?: string;
};

export type ExportFilenameDownload = ShareableDownload & {
  title: string;
  uri?: string;
  seriesKey?: string;
  seriesTitle?: string;
  season?: number;
  episode?: number;
  episodeTitle?: string;
  baseTitle?: string;
  resolution?: string;
  audioVariantKey?: string;
  audioLabel?: string;
  sourceLabel?: string;
  sourceKind?: 'moviebox' | 'fallback';
};

function safeFilenamePart(value: string): string {
  return value
    .normalize('NFKC')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
    .replace(/[. ]+$/g, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80);
}

function cleanTitle(value: string): string {
  return value.replace(/\.(mp4|m4v|mkv|mov|webm)$/i, '').trim();
}

function exportSourceLabel(item: ExportFilenameDownload): string {
  if (item.sourceLabel?.trim()) return item.sourceLabel.trim();
  return item.sourceKind === 'fallback' ? 'Backup' : 'MovieBox';
}

export function buildExportFilename(item: ExportFilenameDownload): string {
  const parts: string[] = [];
  const isSeries = !!item.seriesKey;
  const mainTitle = isSeries
    ? item.seriesTitle || item.baseTitle || item.title
    : item.baseTitle || item.title;
  const title = safeFilenamePart(cleanTitle(mainTitle));
  if (title) parts.push(title);

  if (isSeries && Number.isFinite(item.season) && Number.isFinite(item.episode)) {
    parts.push(`S${String(item.season).padStart(2, '0')}E${String(item.episode).padStart(2, '0')}`);
    const episodeTitle = safeFilenamePart(item.episodeTitle || '').slice(0, 48);
    if (episodeTitle) parts.push(episodeTitle);
  }

  const resolution = safeFilenamePart(item.resolution || '').slice(0, 12);
  if (resolution) parts.push(/p$/i.test(resolution) ? resolution : `${resolution}p`);
  const audio = item.audioVariantKey === 'auto' ? '' : safeFilenamePart(item.audioLabel || '').slice(0, 30);
  if (audio) parts.push(`${audio}_Audio`);
  const source = safeFilenamePart(exportSourceLabel(item)).slice(0, 24);
  if (source) parts.push(source);

  const rawUri = item.localUri || item.uri || '';
  const extension = rawUri.match(/\.([a-z0-9]{2,5})(?:[?#].*)?$/i)?.[1]?.toLowerCase() || 'mp4';
  const basename = parts.join('_').slice(0, 220).replace(/[_ .]+$/g, '') || 'Moviehub_Video';
  return `${basename}.${extension}`;
}

export function getCompletedLocalFileUri(item: ShareableDownload, platform: string): string | null {
  if (platform !== 'android' || item.state !== 'complete') return null;
  if (!item.localUri?.startsWith('file://')) return null;
  return item.localUri;
}

export function getCompletedLocalFileUris(
  items: readonly ShareableDownload[],
  platform: string,
): string[] {
  if (platform !== 'android') return [];
  const seen = new Set<string>();
  const uris: string[] = [];
  for (const item of items) {
    const uri = getCompletedLocalFileUri(item, platform);
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    uris.push(uri);
  }
  return uris;
}
