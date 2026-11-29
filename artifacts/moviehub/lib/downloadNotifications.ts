export type DownloadNotificationApi = {
  AndroidImportance: { LOW: unknown; DEFAULT: unknown };
  AndroidNotificationPriority: { MIN: unknown };
  getPermissionsAsync: () => Promise<{ granted: boolean }>;
  requestPermissionsAsync: () => Promise<{ granted: boolean }>;
  setNotificationChannelAsync: (id: string, channel: Record<string, unknown>) => Promise<unknown>;
  scheduleNotificationAsync: (request: {
    content: Record<string, unknown>;
    trigger: null;
  }) => Promise<string>;
  dismissNotificationAsync: (id: string) => Promise<void>;
};

export async function enableDownloadNotifications(
  notifications: DownloadNotificationApi,
  platform: string,
): Promise<boolean> {
  let permission = await notifications.getPermissionsAsync();
  if (!permission.granted) permission = await notifications.requestPermissionsAsync();
  if (!permission.granted) return false;

  if (platform === 'android') {
    await notifications.setNotificationChannelAsync('downloads', {
      name: 'Downloads',
      importance: notifications.AndroidImportance.DEFAULT,
      vibrationPattern: [0, 180, 120, 180],
    });
    await notifications.setNotificationChannelAsync('download-progress', {
      name: 'Download progress',
      description: 'Quiet updates as your downloads progress.',
      importance: notifications.AndroidImportance.LOW,
      vibrationPattern: [],
      enableVibrate: false,
      sound: null,
    });
  }
  return true;
}

type ProgressItem = { id: string; title: string; bytes: number; total: number };

export function createDownloadNotificationManager(options: {
  platform: string;
  isEnabled: () => boolean;
  loadNotifications: () => Promise<DownloadNotificationApi>;
}) {
  const progressMilestones = new Map<string, number>();
  const progressNotificationIds = new Map<string, string>();
  const queues = new Map<string, Promise<void>>();

  const enqueue = (id: string, operation: () => Promise<void>) => {
    const previous = queues.get(id) || Promise.resolve();
    const current = previous.then(operation, operation);
    queues.set(id, current);
    void current.finally(() => {
      if (queues.get(id) === current) queues.delete(id);
    }).catch(() => undefined);
    return current;
  };

  const clearNow = async (notifications: DownloadNotificationApi, id: string, resetMilestone: boolean) => {
    const notificationId = progressNotificationIds.get(id);
    progressNotificationIds.delete(id);
    if (resetMilestone) progressMilestones.delete(id);
    if (notificationId) await notifications.dismissNotificationAsync(notificationId);
  };

  return {
    seedProgress(id: string, bytes: number, total: number) {
      const percent = total > 0 ? Math.floor(bytes / total * 100) : 0;
      progressMilestones.set(id, Math.min(75, Math.floor(percent / 25) * 25));
    },

    progress(item: ProgressItem): Promise<void> {
      if (!options.isEnabled() || options.platform !== 'android') return Promise.resolve();
      return enqueue(item.id, async () => {
        const percent = item.total > 0 ? Math.min(100, Math.floor(item.bytes / item.total * 100)) : undefined;
        const milestone = percent === undefined
          ? item.bytes < 25 * 1024 ** 2 ? 0 : item.bytes < 100 * 1024 ** 2 ? 25 : item.bytes < 300 * 1024 ** 2 ? 50 : 75
          : Math.min(75, Math.floor(percent / 25) * 25);
        if (milestone < 25 || milestone <= (progressMilestones.get(item.id) || 0)) return;

        try {
          const notifications = await options.loadNotifications();
          if (!(await notifications.getPermissionsAsync()).granted) return;
          await notifications.setNotificationChannelAsync('download-progress', {
            name: 'Download progress',
            description: 'Quiet updates as your downloads progress.',
            importance: notifications.AndroidImportance.LOW,
            vibrationPattern: [],
            enableVibrate: false,
            sound: null,
          });
          await clearNow(notifications, item.id, false);
          const identifier = await notifications.scheduleNotificationAsync({
            content: {
              title: 'Download in progress',
              body: percent === undefined
                ? `${item.title} · ${Math.round(item.bytes / 1024 ** 2)} MB downloaded`
                : `${item.title} · ${percent}% downloaded`,
              data: { screen: 'downloads', tab: 'downloading', downloadId: item.id },
              sound: false,
              sticky: true,
              autoDismiss: false,
              priority: notifications.AndroidNotificationPriority.MIN,
            },
            trigger: null,
          });
          progressMilestones.set(item.id, milestone);
          progressNotificationIds.set(item.id, identifier);
        } catch {
          // Notifications are optional; a failed alert must not interrupt a download.
        }
      });
    },

    complete(title: string, id: string): Promise<void> {
      return enqueue(id, async () => {
        try {
          const notifications = await options.loadNotifications();
          await clearNow(notifications, id, true);
          if (options.platform === 'web' || !options.isEnabled()) return;
          if (!(await notifications.getPermissionsAsync()).granted) return;
          if (options.platform === 'android') {
            await notifications.setNotificationChannelAsync('downloads', {
              name: 'Downloads',
              importance: notifications.AndroidImportance.DEFAULT,
              vibrationPattern: [0, 180, 120, 180],
            });
          }
          await notifications.scheduleNotificationAsync({
            content: {
              title: 'Download complete',
              body: `${title} is ready to watch.`,
              data: { screen: 'downloads', tab: 'downloaded', downloadId: id },
            },
            trigger: null,
          });
        } catch {
          // Notifications are optional; a failed alert must not interrupt a download.
        }
      });
    },

    clear(id: string, resetMilestone = true): Promise<void> {
      if (options.platform === 'web') return Promise.resolve();
      return enqueue(id, async () => {
        try {
          const notifications = await options.loadNotifications();
          await clearNow(notifications, id, resetMilestone);
        } catch {
          progressNotificationIds.delete(id);
          if (resetMilestone) progressMilestones.delete(id);
        }
      });
    },
  };
}
