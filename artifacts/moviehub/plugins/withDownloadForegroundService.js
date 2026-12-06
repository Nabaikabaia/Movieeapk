const fs = require('node:fs');
const path = require('node:path');
const {
  withAndroidManifest,
  withDangerousMod,
  withMainApplication,
} = require('@expo/config-plugins');

const nativePackagePath = path.join(
  'online',
  'nabees',
  'moviehub',
);
const nativeFiles = [
  'DownloadTransferStore.kt',
  'DownloadForegroundModule.kt',
  'DownloadForegroundService.kt',
  'DailyRecommendationNotificationModule.kt',
  'DailyRecommendationNotificationReceiver.kt',
];

function withDownloadForegroundService(config) {
  config = withAndroidManifest(config, (mod) => {
    const manifest = mod.modResults.manifest;
    const permissions = manifest['uses-permission'] || [];
    for (const name of [
      'android.permission.ACCESS_NETWORK_STATE',
      'android.permission.FOREGROUND_SERVICE',
      'android.permission.FOREGROUND_SERVICE_DATA_SYNC',
      'android.permission.RECEIVE_BOOT_COMPLETED',
    ]) {
      if (!permissions.some((permission) => permission.$?.['android:name'] === name)) {
        permissions.push({ $: { 'android:name': name } });
      }
    }
    manifest['uses-permission'] = permissions;

    const application = manifest.application?.[0];
    if (!application) throw new Error('Moviehub Android manifest has no application element.');
    application.service = application.service || [];
    if (!application.service.some((service) => service.$?.['android:name'] === '.DownloadForegroundService')) {
      application.service.push({
        $: {
          'android:name': '.DownloadForegroundService',
          'android:exported': 'false',
          'android:foregroundServiceType': 'dataSync',
        },
      });
    }
    application.receiver = application.receiver || [];
    if (!application.receiver.some((receiver) => receiver.$?.['android:name'] === '.DailyRecommendationNotificationReceiver')) {
      application.receiver.push({
        $: {
          'android:name': '.DailyRecommendationNotificationReceiver',
          'android:enabled': 'true',
          'android:exported': 'false',
        },
      });
    }
    if (!application.receiver.some((receiver) => receiver.$?.['android:name'] === '.DailyRecommendationBootReceiver')) {
      application.receiver.push({
        $: {
          'android:name': '.DailyRecommendationBootReceiver',
          'android:enabled': 'true',
          'android:exported': 'false',
        },
        'intent-filter': [{
          action: [
            { $: { 'android:name': 'android.intent.action.BOOT_COMPLETED' } },
            { $: { 'android:name': 'android.intent.action.MY_PACKAGE_REPLACED' } },
            { $: { 'android:name': 'android.intent.action.TIME_SET' } },
            { $: { 'android:name': 'android.intent.action.TIMEZONE_CHANGED' } },
          ],
        }],
      });
    }
    return mod;
  });

  config = withMainApplication(config, (mod) => {
    const source = mod.modResults.contents;
    const marker = 'PackageList(this).packages.apply {';
    if (!source.includes('add(DownloadForegroundPackage())')) {
      if (!source.includes(marker)) throw new Error('Could not register Moviehub background downloads in MainApplication.');
      mod.modResults.contents = source.replace(marker, `${marker}\n          add(DownloadForegroundPackage())`);
    }
      if (!mod.modResults.contents.includes('add(DailyRecommendationNotificationPackage())')) {
        if (!mod.modResults.contents.includes(marker)) throw new Error('Could not register Moviehub daily recommendations in MainApplication.');
        mod.modResults.contents = mod.modResults.contents.replace(
          marker,
          `${marker}\n          add(DailyRecommendationNotificationPackage())`,
        );
      }
    return mod;
  });

  config = withDangerousMod(config, [
    'android',
    async (mod) => {
      const projectRoot = mod.modRequest.projectRoot;
      const sourceRoot = path.join(projectRoot, 'modules', 'download-foreground', 'android', 'src', 'main', 'java', nativePackagePath);
      const destinationRoot = path.join(projectRoot, 'android', 'app', 'src', 'main', 'java', nativePackagePath);
      fs.mkdirSync(destinationRoot, { recursive: true });
      for (const file of nativeFiles) {
        const source = path.join(sourceRoot, file);
        if (!fs.existsSync(source)) throw new Error(`Missing Moviehub background download source: ${file}`);
        fs.copyFileSync(source, path.join(destinationRoot, file));
      }
      return mod;
    },
  ]);

  return config;
}

module.exports = withDownloadForegroundService;
