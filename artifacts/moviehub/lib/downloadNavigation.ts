export const DOWNLOADING_TAB_ROUTE = {
  pathname: '/(tabs)/downloads',
  params: { tab: 'downloading' },
} as const;

export function createViewDownloadsAction(
  navigate: (route: typeof DOWNLOADING_TAB_ROUTE) => void,
) {
  return {
    text: 'View Downloads',
    onPress: () => navigate(DOWNLOADING_TAB_ROUTE),
  };
}
