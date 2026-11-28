---
name: Android support target
description: Moviehub's agreed minimum Android OS target and cross-device expectation.
---

Moviehub should target Android 7 (API 24) and newer across common Android phone brands. Android 6 is not supported by the current Expo SDK 58 baseline.

**Why:** The user initially requested Android 6+, then chose Android 7+ after learning Expo SDK 58 officially requires Android 7 or newer.

**How to apply:** Check operating-system minimums separately from CPU ABI coverage. Preserve supported ARM architectures where the native dependencies allow them, and do not claim every phone or stream was verified.
