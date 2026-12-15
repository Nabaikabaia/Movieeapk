import assert from 'node:assert/strict';
import {
  getFreshPlutoPlaybackUrl,
  getPlutoRetryDelay,
  PLUTO_LINK_REFRESH_INTERVAL_MS,
  PLUTO_MAX_RECOVERY_ATTEMPTS,
  PLUTO_MAX_RETRY_DELAY_MS,
  PLUTO_STARTUP_TIMEOUT_MS,
  PLUTO_STALL_TIMEOUT_MS,
  shouldRetryPlutoPlayback,
} from '../lib/plutoPlaybackRecovery.ts';

assert.equal(getPlutoRetryDelay(1), 1_500);
assert.equal(getPlutoRetryDelay(2), 3_000);
assert.equal(getPlutoRetryDelay(3), 6_000);
assert.equal(getPlutoRetryDelay(99), PLUTO_MAX_RETRY_DELAY_MS,
  'retry waits should cap instead of hammering the stream API');
assert.equal(getPlutoRetryDelay(0), 1_500);
assert.equal(PLUTO_LINK_REFRESH_INTERVAL_MS, 90_000);
assert.equal(PLUTO_MAX_RECOVERY_ATTEMPTS, 4);
assert.equal(getFreshPlutoPlaybackUrl({ url: 'fresh', refreshedAt: 10_000 }, 20_000), 'fresh');
assert.equal(getFreshPlutoPlaybackUrl({ url: 'stale', refreshedAt: 1 }, 200_000), undefined);
assert.equal(getFreshPlutoPlaybackUrl({ url: 'future', refreshedAt: 30_000 }, 20_000), undefined);

const health = (overrides = {}) => ({
  status: 'loading',
  isPlaying: false,
  userPaused: false,
  elapsedSinceProgressMs: 0,
  ...overrides,
});

assert.equal(shouldRetryPlutoPlayback(health({
  elapsedSinceProgressMs: PLUTO_STARTUP_TIMEOUT_MS - 1,
})), false, 'a slow stream should get a startup grace period');
assert.equal(shouldRetryPlutoPlayback(health({
  elapsedSinceProgressMs: PLUTO_STARTUP_TIMEOUT_MS,
})), true, 'a stream that never starts should reconnect automatically');
assert.equal(shouldRetryPlutoPlayback(health({
  status: 'readyToPlay',
  isPlaying: true,
  elapsedSinceProgressMs: PLUTO_STALL_TIMEOUT_MS - 1,
})), false, 'healthy live playback should not be interrupted before the longer stall threshold');
assert.equal(shouldRetryPlutoPlayback(health({
  status: 'readyToPlay',
  isPlaying: true,
  elapsedSinceProgressMs: PLUTO_STALL_TIMEOUT_MS,
})), true, 'a stalled live stream should reconnect automatically');
assert.equal(shouldRetryPlutoPlayback(health({
  status: 'readyToPlay',
  isPlaying: false,
  userPaused: true,
  elapsedSinceProgressMs: PLUTO_STARTUP_TIMEOUT_MS * 2,
})), false, 'a viewer pause must not trigger automatic reloads');
assert.equal(shouldRetryPlutoPlayback(health({
  status: 'error',
  elapsedSinceProgressMs: PLUTO_STARTUP_TIMEOUT_MS * 2,
})), false, 'errors use the dedicated reconnect path');

console.log('Pluto recovery checks passed: background-link cache, delayed stall detection, bounded retries, and pause handling.');
