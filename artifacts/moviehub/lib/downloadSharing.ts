type ShareableDownload = {
  state: string;
  localUri?: string;
};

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
