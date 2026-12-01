# Android compatibility

Moviehub's supported Android floor is Android 7 (API 24). Expo SDK 58 itself
supports Android 7 and newer; Android 6 is outside the current SDK's support.

The Android build explicitly requests all four React Native ABIs:

- `armeabi-v7a` — 32-bit ARM phones
- `arm64-v8a` — 64-bit ARM phones
- `x86` and `x86_64` — emulator and other supported x86 devices

The GitHub Actions release workflow builds one `app-release.apk` without ABI
splits. Before publishing the workflow artifact, it checks the APK package,
version, minimum/target SDK metadata, and confirms that both ARM ABIs are
actually present in the APK. A follow-up install matrix checks Android API 24,
31, and 36 on x86_64 emulators. The emulator checks validate installability by
OS version; ARM support is checked from the APK's packaged native libraries.

No release APK or Android device is available in this workspace to inspect or
install directly. In particular, installation on the Infinix X665C has not been
verified on physical hardware; the CI checks will run when the updated workflow
is executed in the connected GitHub repository.

## Physical ARMv7 / Android 7 verification

Not verified: this workspace has no Android SDK tools (`adb`), release APK, or
connected physical device. The device's Android version and ABI could not be
recorded, and APK installation and app launch were not performed. Do not treat
the x86_64 API 24 emulator check or APK ABI inspection as a substitute for this
physical-device result.
