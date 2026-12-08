export type PlutoPlaybackHealth = {
  status: 'idle' | 'loading' | 'readyToPlay' | 'error';
  isPlaying: boolean;
  userPaused: boolean;
  elapsedSinceProgressMs: number;
};

export const PLUTO_STALL_TIMEOUT_MS = 18_000;
export const PLUTO_STARTUP_TIMEOUT_MS = 22_000;
export const PLUTO_MAX_RETRY_DELAY_MS = 30_000;

export function getPlutoRetryDelay(attempt: number): number {
  const safeAttempt = Math.max(1, Math.floor(attempt));
  return Math.min(1_500 * (2 ** (safeAttempt - 1)), PLUTO_MAX_RETRY_DELAY_MS);
}

export function shouldRetryPlutoPlayback(health: PlutoPlaybackHealth): boolean {
  if (health.userPaused || health.status === 'error') return false;
  if (health.status === 'loading' || health.status === 'idle') {
    return health.elapsedSinceProgressMs >= PLUTO_STARTUP_TIMEOUT_MS;
  }
  if (health.status === 'readyToPlay') {
    const timeout = health.isPlaying ? PLUTO_STALL_TIMEOUT_MS : PLUTO_STARTUP_TIMEOUT_MS;
    return health.elapsedSinceProgressMs >= timeout;
  }
  return false;
}
