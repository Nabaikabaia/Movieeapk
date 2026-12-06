import { DeviceEventEmitter, NativeModules, Platform } from 'react-native';
import { mergeForegroundDownloadState, type NativeDownloadTransferState } from './downloadTransferState';

export { mergeForegroundDownloadState } from './downloadTransferState';

export type NativeDownloadTransfer = NativeDownloadTransferState;

type ForegroundDownloadNativeModule = {
  startTransfer: (options: {
    id: string;
    title: string;
    url: string;
    path: string;
    headers: Record<string, string>;
    networkConstraint: 'any' | 'wifi' | 'cellular';
  }) => Promise<boolean>;
  pauseTransfer: (id: string, reason: string) => Promise<boolean>;
  cancelTransfer: (id: string, path: string) => Promise<boolean>;
  getTransfers: () => Promise<NativeDownloadTransfer[]>;
};

const nativeModule = NativeModules.MoviehubDownloadForeground as ForegroundDownloadNativeModule | undefined;

export const supportsAndroidBackgroundDownloads = Platform.OS === 'android' && !!nativeModule;

function localFilePath(uri: string) {
  if (!uri.startsWith('file://')) throw new Error('The download destination is not a local file.');
  return decodeURIComponent(new URL(uri).pathname);
}

export async function startForegroundDownload(options: {
  id: string;
  title: string;
  url: string;
  uri: string;
  headers?: Record<string, string>;
  networkConstraint: 'any' | 'wifi' | 'cellular';
}) {
  if (!nativeModule) throw new Error('Android background downloads are unavailable in this build.');
  return nativeModule.startTransfer({
    id: options.id,
    title: options.title,
    url: options.url,
    path: localFilePath(options.uri),
    headers: options.headers || {},
    networkConstraint: options.networkConstraint,
  });
}

export async function pauseForegroundDownload(id: string, reason: string) {
  if (!nativeModule) return false;
  return nativeModule.pauseTransfer(id, reason);
}

export async function cancelForegroundDownload(id: string, uri?: string) {
  if (!nativeModule) return false;
  return nativeModule.cancelTransfer(id, uri ? localFilePath(uri) : '');
}

export async function getForegroundDownloadStates() {
  if (!nativeModule) return [];
  return nativeModule.getTransfers();
}

export function subscribeToForegroundDownloads(listener: (transfer: NativeDownloadTransfer) => void) {
  if (!supportsAndroidBackgroundDownloads) return { remove() {} };
  return DeviceEventEmitter.addListener('moviehubDownloadTransfer', listener);
}

