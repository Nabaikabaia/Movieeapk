import type { VideoThumbnail } from 'expo-video';

type PlayerStatusEvent = { status: string };
type ThumbnailPlayer = {
  status: string;
  addListener: (
    event: 'statusChange',
    listener: (event: PlayerStatusEvent) => void,
  ) => { remove: () => void };
  generateThumbnailsAsync: (
    times: number[],
    options: { maxWidth: number; maxHeight: number },
  ) => Promise<VideoThumbnail[]>;
  release: () => void;
};

type CreateVideoPlayer = (uri: string) => ThumbnailPlayer;

export function createThumbnailExtractor(
  createPlayer: CreateVideoPlayer,
  platform: string,
  timeoutMs = 12_000,
): (uri: string) => Promise<VideoThumbnail | null> {
  let activeJobs = 0;
  const waiters: Array<() => void> = [];

  async function withLimit<T>(job: () => Promise<T>): Promise<T> {
    if (activeJobs >= 2) await new Promise<void>((resolve) => waiters.push(resolve));
    activeJobs++;
    try {
      return await job();
    } finally {
      activeJobs--;
      waiters.shift()?.();
    }
  }

  return async (uri) => {
    if (platform === 'web') return null;
    return withLimit(async () => {
      let player: ThumbnailPlayer | undefined;
      try {
        player = createPlayer(uri);
        if (player.status !== 'readyToPlay') {
          await new Promise<void>((resolve, reject) => {
            let settled = false;
            let timeout: ReturnType<typeof setTimeout> | undefined;
            let subscription: { remove: () => void } | undefined;
            const finish = (error?: Error) => {
              if (settled) return;
              settled = true;
              if (timeout) clearTimeout(timeout);
              subscription?.remove();
              error ? reject(error) : resolve();
            };
            subscription = player!.addListener('statusChange', (event) => {
              if (event.status === 'readyToPlay') finish();
              else if (event.status === 'error') finish(new Error('Video could not be loaded for preview.'));
            });
            timeout = setTimeout(() => finish(new Error('Preview extraction timed out.')), timeoutMs);
            if (player!.status === 'readyToPlay') finish();
            else if (player!.status === 'error') finish(new Error('Video could not be loaded for preview.'));
          });
        }
        const thumbnails = await player.generateThumbnailsAsync([1], { maxWidth: 144, maxHeight: 108 });
        return thumbnails[0] || null;
      } catch {
        return null;
      } finally {
        player?.release();
      }
    });
  };
}
