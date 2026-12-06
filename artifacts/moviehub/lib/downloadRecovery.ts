export type DownloadNetworkPreference = 'any' | 'wifi' | 'cellular';
export type DownloadNetworkAvailability = 'online' | 'offline' | 'unknown';
export type DownloadNetworkCondition = DownloadNetworkAvailability | 'restricted';

export const DOWNLOAD_STORAGE_WARNING_BYTES = 1024 ** 3;
export const DOWNLOAD_STORAGE_CRITICAL_BYTES = 150 * 1024 ** 2;

export type DownloadStorageLevel = 'ok' | 'low' | 'critical' | 'unknown';
export type DownloadStorageGate = 'allow' | 'warn' | 'block';

export function getDownloadStorageLevel(freeBytes: number): DownloadStorageLevel {
  if (!Number.isFinite(freeBytes) || freeBytes < 0) return 'unknown';
  if (freeBytes <= DOWNLOAD_STORAGE_CRITICAL_BYTES) return 'critical';
  if (freeBytes < DOWNLOAD_STORAGE_WARNING_BYTES) return 'low';
  return 'ok';
}

export function getDownloadStorageGate(freeBytes: number, lowStorageConfirmed = false): DownloadStorageGate {
  const level = getDownloadStorageLevel(freeBytes);
  if (level === 'unknown' || level === 'critical') return 'block';
  if (level === 'low' && !lowStorageConfirmed) return 'warn';
  return 'allow';
}

export const DOWNLOAD_STORAGE_WARNING_MESSAGE =
  'Your phone has less than 1 GB available. A video download may use most of this space.';
export const DOWNLOAD_STORAGE_CRITICAL_MESSAGE =
  'Your phone is almost out of space. The download was stopped safely. Free space before resuming; the saved partial is kept when possible.';

export type DownloadNetworkSnapshot = {
  type?: string;
  isConnected?: boolean;
  isInternetReachable?: boolean;
};

export function getNetworkAvailability(
  state: DownloadNetworkSnapshot | null | undefined,
): DownloadNetworkAvailability {
  if (!state) return 'unknown';
  if (
    state.type === 'NONE'
    || state.isConnected === false
    || state.isInternetReachable === false
  ) return 'offline';
  if (
    state.isConnected === true
    || state.isInternetReachable === true
    || state.type === 'WIFI'
    || state.type === 'CELLULAR'
  ) return 'online';
  return 'unknown';
}

export function getDownloadNetworkCondition(
  state: DownloadNetworkSnapshot | null | undefined,
  preference: DownloadNetworkPreference,
): DownloadNetworkCondition {
  const availability = getNetworkAvailability(state);
  if (availability !== 'online') return availability;
  if (preference === 'wifi' && state?.type !== 'WIFI') return 'restricted';
  if (preference === 'cellular' && state?.type !== 'CELLULAR') return 'restricted';
  return 'online';
}

export function getDownloadPauseMessage(
  condition: DownloadNetworkCondition,
  preference: DownloadNetworkPreference,
): string | undefined {
  if (condition === 'offline') return 'No internet connection';
  if (condition === 'restricted') {
    return preference === 'wifi' ? 'Waiting for Wi-Fi' : 'Waiting for mobile data';
  }
  return undefined;
}

export function shouldAutoResumeDownload(item: {
  state?: string;
  pauseReason?: string;
  resumeUnsupported?: boolean;
}): boolean {
  return item.state === 'paused'
    && ['network', 'policy', 'interrupted'].includes(item.pauseReason || '')
    && item.resumeUnsupported !== true;
}

export function restoreDownloadCheckpoint<T extends {
  state: string;
  bytes?: number;
  resumeData?: string;
  pauseReason?: string;
  resumeUnsupported?: boolean;
}>(
  item: T,
  platform: string,
  fileBytes: number,
): T {
  const bytes = Math.max(Number.isFinite(item.bytes) ? Number(item.bytes) : 0, Math.max(0, fileBytes));
  const wasActive = item.state === 'downloading';
  const resumeData = item.resumeData || (platform === 'android' && fileBytes > 0 ? String(fileBytes) : undefined);
  return {
    ...item,
    state: wasActive ? 'paused' : item.state,
    bytes,
    resumeData,
    pauseReason: wasActive ? 'interrupted' : item.pauseReason,
    resumeUnsupported: item.resumeUnsupported
      || (item.state !== 'complete' && item.state !== 'cancelled' && bytes > 0 && !resumeData),
  };
}

export function isValidRangeResponse(
  status: number,
  contentRange: string | null | undefined,
  offset: number,
): boolean {
  if (!Number.isSafeInteger(offset) || offset <= 0 || status !== 206 || !contentRange) return false;
  const match = contentRange.trim().match(/^bytes\s+(\d+)-\d+\/(?:\d+|\*)$/i);
  return !!match && Number(match[1]) === offset;
}

type RangeProbeResponse = {
  status: number;
  headers: { get: (name: string) => string | null };
  body?: { cancel?: () => Promise<unknown> | unknown } | null;
};

type RangeProbeFetch = (
  url: string,
  init: { method: 'GET'; headers: Record<string, string>; signal: AbortSignal },
) => Promise<RangeProbeResponse>;

export async function checkByteRangeSupport(
  url: string,
  requestHeaders: Record<string, string> | undefined,
  offset: number,
  fetcher: RangeProbeFetch = fetch as unknown as RangeProbeFetch,
): Promise<boolean> {
  if (!url || !Number.isSafeInteger(offset) || offset <= 0) return false;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  let response: RangeProbeResponse | undefined;
  try {
    response = await fetcher(url, {
      method: 'GET',
      headers: { ...requestHeaders, Range: `bytes=${offset}-${offset}` },
      signal: controller.signal,
    });
    return isValidRangeResponse(
      response.status,
      response.headers.get('content-range'),
      offset,
    );
  } finally {
    clearTimeout(timeout);
    controller.abort();
    try {
      await response?.body?.cancel?.();
    } catch {
      // The one-byte probe is already complete; cancellation is best-effort.
    }
  }
}
