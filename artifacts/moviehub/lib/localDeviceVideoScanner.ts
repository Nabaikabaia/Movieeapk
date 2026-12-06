import AsyncStorage from '@react-native-async-storage/async-storage';
import * as MediaLibrary from 'expo-media-library/next';
import type { LocalVideo } from './localVideoLibrary';

export const DEVICE_VIDEO_CACHE_KEY = 'moviehub-device-videos-v1';

const SCAN_PAGE_SIZE = 100;
const RESOLVE_BATCH_SIZE = 12;
const RECENT_SCAN_TTL_MS = 30_000;

type ScanOptions = {
  requestPermission?: boolean;
  force?: boolean;
  onProgress?: (count: number) => void;
};

let recentScan: { videos: LocalVideo[]; scannedAt: number } | null = null;
let scanInFlight: Promise<LocalVideo[] | null> | null = null;

export async function scanDeviceVideos({
  requestPermission = false,
  force = false,
  onProgress,
}: ScanOptions = {}): Promise<LocalVideo[] | null> {
  if (!force && recentScan && Date.now() - recentScan.scannedAt < RECENT_SCAN_TTL_MS) {
    return recentScan.videos;
  }

  if (scanInFlight) {
    const existing = await scanInFlight;
    if (existing || !requestPermission) return existing;
  }

  const currentScan = (async () => {
    const existingPermission = await MediaLibrary.getPermissionsAsync(false, ['video']);
    const permission = existingPermission.granted || !requestPermission
      ? existingPermission
      : await MediaLibrary.requestPermissionsAsync(false, ['video']);
    if (!permission.granted) return null;

    const all: LocalVideo[] = [];
    for (let offset = 0; ; offset += SCAN_PAGE_SIZE) {
      const rows = await new MediaLibrary.Query()
        .eq(MediaLibrary.AssetField.MEDIA_TYPE, MediaLibrary.MediaType.VIDEO)
        .orderBy({ key: MediaLibrary.AssetField.MODIFICATION_TIME, ascending: false })
        .limit(SCAN_PAGE_SIZE)
        .offset(offset)
        .exeForMetadata();
      const resolved: (LocalVideo | null)[] = [];

      for (let batchOffset = 0; batchOffset < rows.length; batchOffset += RESOLVE_BATCH_SIZE) {
        const batch = rows.slice(batchOffset, batchOffset + RESOLVE_BATCH_SIZE);
        resolved.push(...await Promise.all(batch.map(async (asset): Promise<LocalVideo | null> => {
          if (!asset.filename) return null;
          try {
            const mediaAsset = new MediaLibrary.Asset(asset.id);
            const uri = await mediaAsset.getUri();
            let albumTitles: string[] = [];
            try {
              const albums = await mediaAsset.getAlbums();
              albumTitles = await Promise.all(albums.map((album) => album.getTitle().catch(() => '')));
            } catch {
              // A video can still be listed even if Android has no album metadata for it.
            }
            const folder = albumTitles.find((title) => title.trim()) || 'Other videos';
            return {
              id: asset.id,
              name: asset.filename,
              uri,
              modifiedAt: asset.modificationTime || asset.creationTime || 0,
              source: 'device',
              folder,
            };
          } catch {
            return null;
          }
        })));
      }

      all.push(...resolved.filter((video): video is LocalVideo => !!video));
      onProgress?.(all.length);
      if (rows.length < SCAN_PAGE_SIZE) break;
    }

    await AsyncStorage.setItem(DEVICE_VIDEO_CACHE_KEY, JSON.stringify(all));
    recentScan = { videos: all, scannedAt: Date.now() };
    return all;
  })();

  scanInFlight = currentScan;
  try {
    return await currentScan;
  } finally {
    if (scanInFlight === currentScan) scanInFlight = null;
  }
}
