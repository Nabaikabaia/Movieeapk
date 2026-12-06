export type NativeDownloadTransferState = {
  id: string;
  title?: string;
  state: 'queued' | 'downloading' | 'paused' | 'complete' | 'error' | 'cancelled';
  bytes: number;
  total: number;
  pauseReason?: 'user' | 'network' | 'policy' | 'interrupted' | 'storage';
  error?: string;
};

export function mergeForegroundDownloadState<T extends {
  state: string;
  bytes: number;
  total: number;
  resumeData?: string;
  pauseReason?: string;
  resumeUnsupported?: boolean;
  error?: string;
  localUri?: string;
  uri?: string;
}>(item: T, transfer: NativeDownloadTransferState): T {
  if (transfer.state === 'complete') {
    return {
      ...item,
      state: 'complete',
      localUri: item.localUri || item.uri,
      bytes: transfer.bytes,
      total: transfer.total,
      resumeData: undefined,
      pauseReason: undefined,
      resumeUnsupported: false,
      error: undefined,
    };
  }
  return {
    ...item,
    state: transfer.state,
    bytes: transfer.bytes,
    total: transfer.total,
    resumeData: transfer.bytes > 0 ? String(transfer.bytes) : undefined,
    pauseReason: transfer.pauseReason,
    resumeUnsupported: false,
    error: transfer.error,
  };
}
