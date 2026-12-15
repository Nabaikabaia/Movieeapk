export type PlutoPlaybackHealth = {
  status: 'idle' | 'loading' | 'readyToPlay' | 'error';
  isPlaying: boolean;
  userPaused: boolean;
  elapsedSinceProgressMs: number;
};

export const PLUTO_STALL_TIMEOUT_MS = 45_000;
export const PLUTO_STARTUP_TIMEOUT_MS = 22_000;
export const PLUTO_MAX_RETRY_DELAY_MS = 30_000;
export const PLUTO_LINK_REFRESH_INTERVAL_MS = 90_000;
export const PLUTO_MAX_RECOVERY_ATTEMPTS = 4;

export function getFreshPlutoPlaybackUrl(
  cached: { url: string; refreshedAt: number } | null,
  now = Date.now(),
  maxAgeMs = PLUTO_LINK_REFRESH_INTERVAL_MS * 2,
): string | undefined {
  if (!cached?.url) return undefined;
  const ageMs = now - cached.refreshedAt;
  return ageMs >= 0 && ageMs <= maxAgeMs ? cached.url : undefined;
}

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
