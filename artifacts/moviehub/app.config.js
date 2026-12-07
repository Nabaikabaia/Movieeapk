const fs = require('node:fs');
const path = require('node:path');

const updateCertificate = process.env.EXPO_UPDATES_CODE_SIGNING_CERTIFICATE;
const easProjectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
const certificatePath = path.join(__dirname, '.expo', 'updates-certificate.pem');

if (updateCertificate) {
  fs.mkdirSync(path.dirname(certificatePath), { recursive: true });
  fs.writeFileSync(certificatePath, updateCertificate.endsWith('\n') ? updateCertificate : `${updateCertificate}\n`, {
    mode: 0o600,
  });
}

module.exports = ({ config }) => {
  const updatesEnabled = Boolean(easProjectId && updateCertificate);
  const updates = {
    enabled: updatesEnabled,
    checkAutomatically: 'NEVER',
  };

  if (updatesEnabled) {
    updates.url = `https://u.expo.dev/${easProjectId}`;
    updates.requestHeaders = { 'expo-channel-name': 'production' };
    updates.codeSigningCertificate = './.expo/updates-certificate.pem';
    updates.codeSigningMetadata = {
      keyid: 'moviehub-production',
      alg: 'rsa-v1_5-sha256',
    };
  }

  return {
    ...config,
    updates,
    extra: {
      ...config.extra,
      eas: easProjectId ? { projectId: easProjectId } : undefined,
      moviehubUpdates: {
        androidManifestUrl: process.env.EXPO_PUBLIC_ANDROID_UPDATE_MANIFEST_URL
          || 'https://apk.nabeestech.com/api/update-manifest',
        androidManifestFallbackUrl: process.env.EXPO_PUBLIC_ANDROID_UPDATE_MANIFEST_FALLBACK_URL
          || 'https://github.com/Nabaikabaia/Movieeapk/releases/latest/download/update-manifest.json',
        androidManifestPublicKey: process.env.EXPO_PUBLIC_ANDROID_UPDATE_MANIFEST_PUBLIC_KEY || '',
      },
    },
  };
};
