export type PlayerBufferingState = {
  url: string;
  status: 'idle' | 'loading' | 'readyToPlay' | 'error';
  failure: string;
  playing: boolean;
  currentTime: number;
  duration: number;
};

export function shouldShowBufferingIndicator(state: PlayerBufferingState): boolean {
  if (!state.url || state.failure || state.playing || state.status === 'readyToPlay' || state.status === 'error') {
    return false;
  }
  const playbackHasProgress = Number.isFinite(state.currentTime) && state.currentTime > 0;
  const durationIsKnown = Number.isFinite(state.duration) && state.duration > 0;
  return !playbackHasProgress && !durationIsKnown;
}
