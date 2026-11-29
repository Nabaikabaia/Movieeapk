type ShareableDownload = {
  state: string;
  localUri?: string;
};

export function getCompletedLocalFileUri(item: ShareableDownload, platform: string): string | null {
  if (platform !== 'android' || item.state !== 'complete') return null;
  if (!item.localUri?.startsWith('file://')) return null;
  return item.localUri;
}
