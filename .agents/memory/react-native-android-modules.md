---
name: React Native Android module compatibility
description: Compatibility notes for Moviehub's custom Kotlin modules and Expo config plugins.
---

Use `ReactContext` from `com.facebook.react.bridge`. Get the current activity through the `ReactApplicationContext` instance (`context.currentActivity`), not the removed native-module accessor.

Custom Expo config plugins that import `@expo/config-plugins` must declare it directly in the app package. pnpm's strict dependency layout does not guarantee that a transitive Expo dependency can be required from the plugin file.

**Why:** The Android build runs against React Native 0.88 and pnpm's isolated dependency layout; older imports/accessors failed Kotlin compilation and an undeclared config-plugin dependency failed when Expo regenerated release config.

**How to apply:** When changing Kotlin bridges or config plugins, verify package paths against the installed React Native version and declare every package imported by the plugin directly.
