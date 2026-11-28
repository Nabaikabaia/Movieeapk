const URL_PATTERN = /\b(?:https?:\/\/|www\.)[^\s"'<>`]+/gi;
const HOST_PATTERN = /\b(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z]{2,}(?::\d+)?(?:\/[^\s"'<>`]*)?/gi;

export function stripNetworkAddresses(value: unknown): string {
  const raw = typeof value === 'string'
    ? value
    : value instanceof Error
      ? value.message
      : '';

  return raw
    .replace(URL_PATTERN, '')
    .replace(HOST_PATTERN, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,.;!?])/g, '$1')
    .trim();
}

export function userSafeErrorMessage(error: unknown, fallback: string): string {
  const message = stripNetworkAddresses(error);
  if (
    !message ||
    /network request failed|fetch failed|failed to fetch|request failed|timed?\s*out|abort/i.test(message)
  ) {
    return fallback;
  }
  return message;
}
