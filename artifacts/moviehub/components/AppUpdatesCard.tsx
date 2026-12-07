import React, { useState } from 'react';
import { ActivityIndicator, Linking, Platform, Pressable, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { Ionicons } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import {
  AndroidReleasePayload,
  fetchSignedAndroidReleaseManifest,
  getAndroidReleaseCompatibility,
} from '@/lib/androidReleaseManifest';

const APP_ID = 'online.nabees.moviehub';

function getVersionCode(): number {
  const nativeBuildVersion = Number(Constants.nativeBuildVersion);
  if (Number.isSafeInteger(nativeBuildVersion) && nativeBuildVersion > 0) return nativeBuildVersion;
  const configuredCode = Number(Constants.expoConfig?.android?.versionCode);
  return Number.isSafeInteger(configuredCode) && configuredCode > 0 ? configuredCode : 1;
}

export default function AppUpdatesCard() {
  const colors = useColors();
  const [checking, setChecking] = useState(false);
  const [apkUpdate, setApkUpdate] = useState<AndroidReleasePayload | null>(null);
  const [otaReady, setOtaReady] = useState(false);
  const [message, setMessage] = useState('');

  const checkForUpdates = async () => {
    setChecking(true);
    setMessage('');
    setApkUpdate(null);
    setOtaReady(false);
    let foundApk = false;
    let foundOta = false;
    let checkedManifest = false;
    let otaEnabled = false;

    let updateMessage = '';
    try {
      if (Platform.OS === 'android') {
        const updateConfig = Constants.expoConfig?.extra?.moviehubUpdates;
        const manifestUrl = typeof updateConfig?.androidManifestUrl === 'string' && updateConfig.androidManifestUrl.length > 0
          ? updateConfig.androidManifestUrl
          : 'https://apk.nabeestech.com/api/update-manifest';
        const fallbackManifestUrl = typeof updateConfig?.androidManifestFallbackUrl === 'string' && updateConfig.androidManifestFallbackUrl.length > 0
          ? updateConfig.androidManifestFallbackUrl
          : 'https://github.com/Nabaikabaia/Movieeapk/releases/latest/download/update-manifest.json';
        const publicKey = updateConfig?.androidManifestPublicKey;
        if (typeof manifestUrl === 'string' && typeof publicKey === 'string' && publicKey.length > 0) {
          const manifestUrls = [...new Set([manifestUrl, fallbackManifestUrl])];
          const failures: Error[] = [];
          let manifest: AndroidReleasePayload | null = null;
          for (const url of manifestUrls) {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 15_000);
            try {
              manifest = await fetchSignedAndroidReleaseManifest(url, publicKey, controller.signal);
              break;
            } catch (error) {
              failures.push(error instanceof Error ? error : new Error('Release verification failed.'));
            } finally {
              clearTimeout(timeout);
            }
          }
          if (!manifest) {
            if (failures.length > 0 && failures.every((error) => error.message.includes('HTTP 404'))) {
              updateMessage = 'No signed APK update manifest has been published yet.';
            } else {
              throw failures.at(-1) ?? new Error('Could not verify an APK release.');
            }
          } else {
            if (manifest.appId !== APP_ID) throw new Error('This update is for a different app.');
            checkedManifest = true;
            const compatibility = getAndroidReleaseCompatibility(
              manifest,
              getVersionCode(),
              Number(Platform.Version),
            );
            if (compatibility === 'unsupported') {
              updateMessage = 'A newer release is available, but this phone does not meet its Android requirement.';
            } else if (compatibility === 'available') {
              foundApk = true;
              setApkUpdate(manifest);
            }
          }
        } else {
          updateMessage = 'APK update checks are not configured in this build.';
        }

        try {
          const Updates = await import('expo-updates');
          if (Updates.isEnabled) {
            otaEnabled = true;
            const result = await Updates.checkForUpdateAsync();
            if (result.isAvailable) {
              const fetched = await Updates.fetchUpdateAsync();
              if (fetched.isNew) {
                foundOta = true;
                setOtaReady(true);
              }
            }
          }
        } catch {
          updateMessage = updateMessage || 'Could not check secure app updates. Your installed version is unchanged.';
        }
      } else {
        updateMessage = 'Update checks are available in the installed Android app.';
      }

      if (!foundApk && !foundOta && !updateMessage) {
        setMessage(checkedManifest && !otaEnabled
          ? 'No newer APK was found. Signed small app updates are not configured in this build.'
          : 'No newer APK or compatible signed app update was found.');
      } else if (updateMessage) {
        setMessage(updateMessage);
      }
    } catch (error) {
      setMessage(error instanceof Error
        ? `${error.message} Your installed version is unchanged.`
        : 'Could not check for updates. Your installed version is unchanged.');
    } finally {
      setChecking(false);
    }
  };

  const installOtaUpdate = async () => {
    setChecking(true);
    try {
      const Updates = await import('expo-updates');
      await Updates.reloadAsync();
    } catch {
      setMessage('The update could not be applied. Close and reopen the app to try again.');
      setChecking(false);
    }
  };

  const openReleasePage = async (url: string) => {
    try {
      await Linking.openURL(url);
    } catch {
      setMessage('Could not open the release download. Try again later.');
    }
  };

  const currentVersion = Constants.nativeAppVersion || Constants.expoConfig?.version || '1.0.0';
  const currentBuild = getVersionCode();

  return (
    <View style={{ marginTop: 26, padding: 15, borderRadius: 18, backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(228,17,17,.12)' }}>
          <Ionicons name="cloud-download-outline" size={19} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 14 }}>App updates</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 10, marginTop: 3 }}>
            Version {currentVersion} · Android build {currentBuild}
          </Text>
        </View>
      </View>

      {apkUpdate ? (
        <View style={{ marginTop: 13, padding: 12, borderRadius: 14, backgroundColor: 'rgba(228,17,17,.09)', borderWidth: 1, borderColor: 'rgba(228,17,17,.26)' }}>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 13 }}>
            Version {apkUpdate.version} is available
          </Text>
          {apkUpdate.releaseNotes.map((note, index) => (
            <Text key={`${index}-${note}`} style={{ color: colors.mutedForeground, fontSize: 11, lineHeight: 16, marginTop: 5 }}>
              {note}
            </Text>
          ))}
          <Text selectable style={{ color: colors.mutedForeground, fontSize: 9, lineHeight: 14, marginTop: 7 }}>
            SHA-256: {apkUpdate.sha256}
          </Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15, marginTop: 8 }}>
            The APK will download from GitHub. Open the downloaded file and confirm Android&apos;s install prompt; Moviehub never installs it automatically.
          </Text>
          <Pressable
            onPress={() => void openReleasePage(apkUpdate.apkUrl)}
            accessibilityRole="button"
            testID="download-apk-update"
            style={{ minHeight: 42, marginTop: 10, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}
          >
            <Text style={{ color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 12 }}>Download APK</Text>
          </Pressable>
          <Pressable
            onPress={() => void openReleasePage(apkUpdate.releaseUrl)}
            accessibilityRole="link"
            style={{ alignSelf: 'center', paddingVertical: 9 }}
          >
            <Text style={{ color: colors.primary, fontFamily: 'Outfit_600SemiBold', fontSize: 10 }}>View release notes</Text>
          </Pressable>
        </View>
      ) : null}

      {otaReady ? (
        <View style={{ marginTop: 12, padding: 12, borderRadius: 14, backgroundColor: 'rgba(228,17,17,.09)', borderWidth: 1, borderColor: 'rgba(228,17,17,.26)' }}>
          <Text style={{ color: colors.foreground, fontFamily: 'Outfit_700Bold', fontSize: 12 }}>A signed app update is ready</Text>
          <Text style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15, marginTop: 4 }}>
            This compatible update was downloaded and verified. Restart Moviehub when you are ready to apply it.
          </Text>
          <Pressable
            onPress={() => void installOtaUpdate()}
            disabled={checking}
            accessibilityRole="button"
            testID="apply-ota-update"
            style={{ minHeight: 42, marginTop: 10, borderRadius: 12, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', opacity: checking ? 0.65 : 1 }}
          >
            <Text style={{ color: '#fff', fontFamily: 'Outfit_700Bold', fontSize: 12 }}>Restart to apply</Text>
          </Pressable>
        </View>
      ) : null}

      {message ? (
        <Text accessibilityRole="text" testID="app-update-status" style={{ color: colors.mutedForeground, fontSize: 10, lineHeight: 15, marginTop: 10 }}>
          {message}
        </Text>
      ) : null}

      <Pressable
        onPress={() => void checkForUpdates()}
        disabled={checking}
        accessibilityRole="button"
        testID="check-app-updates"
        style={{ minHeight: 42, marginTop: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8, opacity: checking ? 0.65 : 1 }}
      >
        {checking ? <ActivityIndicator size="small" color={colors.primary} /> : null}
        <Text style={{ color: colors.foreground, fontFamily: 'Outfit_600SemiBold', fontSize: 11 }}>
          {checking ? 'Checking…' : 'Check for updates'}
        </Text>
      </Pressable>
    </View>
  );
}
