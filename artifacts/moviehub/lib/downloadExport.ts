import * as FS from 'expo-file-system/legacy';
import type { DownloadItem } from './Downloads';
import { buildExportFilename, getCompletedLocalFileUri } from './downloadSharing';

const EXPORT_DIRECTORY_NAME = 'moviehub-exports/';
const EXPORTED_FILE_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const reservedExportUris = new Set<string>();

function getExportDirectory(): string {
  if (!FS.cacheDirectory) throw new Error('The temporary export folder is unavailable.');
  return `${FS.cacheDirectory}${EXPORT_DIRECTORY_NAME}`;
}

function addCollisionSuffix(filename: string, suffix: number): string {
  if (suffix === 1) return filename;
  const extensionIndex = filename.lastIndexOf('.');
  const base = extensionIndex > 0 ? filename.slice(0, extensionIndex) : filename;
  const extension = extensionIndex > 0 ? filename.slice(extensionIndex) : '';
  return `${base} (${suffix})${extension}`;
}

export async function createDownloadExportCopy(item: DownloadItem): Promise<string> {
  const sourceUri = getCompletedLocalFileUri(item, 'android');
  if (!sourceUri) throw new Error('Only completed downloads saved on this device can be exported.');

  const directory = getExportDirectory();
  await FS.makeDirectoryAsync(directory, { intermediates: true });
  const filename = buildExportFilename(item);

  for (let suffix = 1; suffix <= 500; suffix += 1) {
    const targetUri = `${directory}${addCollisionSuffix(filename, suffix)}`;
    if (reservedExportUris.has(targetUri)) continue;
    const targetInfo = await FS.getInfoAsync(targetUri);
    if (targetInfo.exists) continue;
    reservedExportUris.add(targetUri);
    try {
      await FS.copyAsync({ from: sourceUri, to: targetUri });
      return targetUri;
    } catch (error) {
      reservedExportUris.delete(targetUri);
      throw error;
    }
  }

  throw new Error('Could not create a unique export filename. Remove older export copies and try again.');
}

export async function removeDownloadExportCopy(uri: string): Promise<void> {
  if (!uri.startsWith(getExportDirectory())) return;
  try {
    await FS.deleteAsync(uri, { idempotent: true });
  } finally {
    reservedExportUris.delete(uri);
  }
}

export async function cleanupExpiredDownloadExports(now = Date.now()): Promise<void> {
  let directory: string;
  try {
    directory = getExportDirectory();
    const directoryInfo = await FS.getInfoAsync(directory);
    if (!directoryInfo.exists || !directoryInfo.isDirectory) return;
    const entries = await FS.readDirectoryAsync(directory);
    await Promise.all(entries.map(async (entry) => {
      const uri = `${directory}${entry}`;
      try {
        const info = await FS.getInfoAsync(uri);
        if (!info.exists || info.isDirectory || !info.modificationTime) return;
        const modifiedAt = info.modificationTime * 1000;
        if (now - modifiedAt > EXPORTED_FILE_RETENTION_MS) {
          await FS.deleteAsync(uri, { idempotent: true });
          reservedExportUris.delete(uri);
        }
      } catch {
        // Keep an export when its age cannot be checked safely.
      }
    }));
  } catch {
    // Cleanup is best-effort and must not block the download manager.
  }
}
