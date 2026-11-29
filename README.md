# Movieeapk

## Nabees Moviehub

Android-first movie streaming, live television, downloads, and local video playback.
The app lives in `artifacts/moviehub` in this pnpm workspace. The imported website
remains in the original Replit workspace and is separate from this Android app.

### Preview

Use the managed **artifacts/moviehub: expo** workflow in Replit. Native file
permissions, downloads and local playback need an Android device; browser preview
does not prove those capabilities.

### Get an APK

The active workflow is `.github/workflows/android-apk.yml`; its source template is
`workflow-template/android-apk.yml`. Pushes to `main` build a standalone,
release-mode evaluation APK and SHA-256 checksum as a 14-day Actions artifact.

For a durable GitHub Release, keep the version metadata in sync, increase
`android.versionCode`, and push a matching version tag such as `v1.0.0`. The
workflow checks that version metadata matches and that the Android version code
is greater than the previous tagged release. The APK, checksum, and signed
`update-manifest.json` are attached to the GitHub Release. Release assets must be
publicly readable for installed apps to check them without signing in.
After downloading a release, verify it with
`sha256sum -c Nabees-Moviehub.apk.sha256` before opening the APK.

The installed app's **Me → App updates** section verifies the manifest's Ed25519
signature before showing a newer APK, release notes, and a download link. The
manifest also checks the app ID, version code, Android API requirement, download
host, and SHA-256 format. The app opens the download only after the viewer taps
**Download APK**; Android still asks the viewer to open the file and confirm
installation. The app never installs an APK silently.

**Manifest signing setup:** generate an Ed25519 key pair on a trusted machine,
outside the repository:

```sh
mkdir -p "$HOME/moviehub-release-keys"
openssl genpkey -algorithm ED25519 -out "$HOME/moviehub-release-keys/manifest-private.pem"
openssl pkey -in "$HOME/moviehub-release-keys/manifest-private.pem" -pubout -outform DER \
  | tail -c 32 | base64 | tr -d '\n'
```

Save the final command's output as the GitHub Actions **variable**
`MOVIEHUB_UPDATE_MANIFEST_PUBLIC_KEY`. Save `manifest-private.pem` as the
protected GitHub Actions **secret** `MOVIEHUB_UPDATE_MANIFEST_PRIVATE_KEY`. Keep
the private key outside source control. Tagged releases stop if the matching
public variable and private secret are missing or do not match.

**Small signed updates:** compatible JavaScript and asset updates use Expo
Updates, not code downloaded from the APK manifest. The app uses Expo's
fingerprint runtime policy, disables automatic checks, and applies updates only
after the viewer taps **Restart to apply**. Expo Updates verifies its signed
manifest and only offers updates for the installed native runtime. To enable
this release channel:

1. Create or link the Expo project and copy its project ID.
2. Generate an Expo Updates signing key and public certificate outside the repo:

   ```sh
   pnpm --filter @workspace/moviehub exec expo-updates codesigning:generate \
     --key-output-directory "$HOME/moviehub-ota-keys" \
     --certificate-output-directory "$HOME/moviehub-ota-certs" \
     --certificate-validity-duration-years 5 \
     --certificate-common-name "Nabees Moviehub"
   ```

3. Set GitHub Actions variable `MOVIEHUB_EXPO_PROJECT_ID` to that project ID
   and `MOVIEHUB_EXPO_UPDATE_CERTIFICATE` to the contents of
   `certificate.pem`. Set secrets `EXPO_TOKEN` and
   `MOVIEHUB_EXPO_UPDATE_PRIVATE_KEY` to the Expo access token and matching
   private PEM key.

The release workflow publishes a signed Android OTA update only when all four
values are configured; otherwise OTA publishing is skipped and APK releases
still work. Follow Expo's current code-signing setup and account requirements.
Never commit the OTA private key or signing credentials.

**Signing and installation limits:** these are evaluation APKs built in release
mode with Android debug signing. They are not production-signed or suitable for
Play Store submission. Android only upgrades an installed APK when the signer
matches; debug signing on hosted runners may differ between runs. Do not present
these builds as production updates. A production signing setup is intentionally
not configured here.

### Versioning rules

- The first app version is `1.0.0`, with Android `versionCode` `1`.
- For each future Android release, update the Expo version in
  `artifacts/moviehub/app.json`, the matching version in
  `artifacts/moviehub/package.json` and the workspace `package.json`, and set
  `android.versionCode` to an integer higher than every earlier release.
- Push a tag in the form `v<version>` (for example `v1.0.1`) to create a durable
  APK release. Never reuse an Android version code.

### Content and device compatibility

- Uses the original site's external providers, not an invented movie catalogue.
- Provider availability, regional restrictions, codec support, and permission to
  download determine what can play or be saved. A listed provider is not a
  guarantee of uptime.
- Direct video file downloads and HLS live streams are different: saving a
  playlist is not an offline movie. Unsupported downloads must be shown honestly.
- Android support is bounded by the installed Expo/React Native minimum Android
  version and device codec support, not every historical Android device.
- Use content you own or are authorized to stream and download.

#### Android version and CPU architecture evidence

- The installed app uses Expo SDK 58 and React Native 0.88. React Native's
  installed Android build configuration sets `minSdk` to API 24 (Android 7).
- The installed React Native Gradle configuration defaults to
  `armeabi-v7a`, `arm64-v8a`, `x86`, and `x86_64` when no architecture override
  is supplied. The APK workflow does not set an override, so it requests the
  SDK's default universal architecture set, including 32-bit and 64-bit ARM.
- No APK or Android build output is present in this workspace. Therefore the
  final packaged ABI list and each transitive native library's packaged binary
  have not been independently inspected. Treat the listed ABIs as build
  configuration, not verified device coverage; inspect the APK from a
  successful Android build before making stronger compatibility claims.
- Picture-in-picture is enabled in both the Expo Video plugin configuration
  and the player view. It still requires Android/device support and was not
  verified on a physical device in this workspace.

### Development

```sh
pnpm install --frozen-lockfile
pnpm --filter @workspace/moviehub typecheck
```

Do not run a root `pnpm dev`; Replit's managed workflow supplies Expo's preview
configuration. The GitHub workflow is separate from Replit preview.
