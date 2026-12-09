import Hls from 'hls.js';
import { PLUTO_WEB_STREAM_PROXY_URL } from './config';
import type { PlutoWebPlaybackErrorHandler } from './plutoWebPlayback';

const MAX_NETWORK_RECOVERIES = 3;
const MAX_MEDIA_RECOVERIES = 3;

export function attachPlutoWebPlayback(
  video: HTMLVideoElement,
  streamUrl: string,
  onFatalError: PlutoWebPlaybackErrorHandler,
): () => void {
  let hls: Hls | undefined;
  let active = true;
  let networkRecoveries = 0;
  let mediaRecoveries = 0;
  const proxyUrl = `${PLUTO_WEB_STREAM_PROXY_URL}?url=${encodeURIComponent(streamUrl)}`;

  video.crossOrigin = 'anonymous';
  video.playsInline = true;

  if (Hls.isSupported()) {
    hls = new Hls({
      enableWorker: true,
      lowLatencyMode: true,
      manifestLoadingMaxRetry: 6,
      manifestLoadingRetryDelay: 1000,
      levelLoadingMaxRetry: 6,
      levelLoadingRetryDelay: 1000,
      fragLoadingMaxRetry: 8,
      fragLoadingRetryDelay: 1000,
      backBufferLength: 90,
    });

    hls.on(Hls.Events.ERROR, (_event, data) => {
      if (!active || !data.fatal) return;
      const status = Number(data.response?.code || 0);
      if (status === 401 || status === 403) {
        onFatalError();
        return;
      }
      if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRecoveries < MAX_NETWORK_RECOVERIES) {
        networkRecoveries += 1;
        hls?.startLoad();
        return;
      }
      if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveries < MAX_MEDIA_RECOVERIES) {
        mediaRecoveries += 1;
        hls?.recoverMediaError();
        return;
      }
      onFatalError();
    });

    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      if (!active) return;
      void video.play().catch(async () => {
        // Browsers block autoplay with sound; start silently so the web preview can render live frames.
        video.muted = true;
        await video.play().catch(() => undefined);
      });
    });

    hls.attachMedia(video);
    hls.loadSource(proxyUrl);
  } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
    video.src = proxyUrl;
    void video.play().catch(() => undefined);
  } else {
    onFatalError();
  }

  return () => {
    active = false;
    hls?.destroy();
    video.pause();
    video.removeAttribute('src');
    video.load();
  };
}
