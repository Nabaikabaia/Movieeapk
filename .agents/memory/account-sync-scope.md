---
name: Account sync scope
description: The user's chosen boundary for cross-device Moviehub account data.
---

Supabase account sync is limited to download network choice, preferred genres, download-notification preference, and parental-controls preference. Downloads, local videos, watch history, favorites, onboarding/tour progress, and device notification permission stay local to each device.

**Why:** The user explicitly chose settings-only sync and specified these device-local data categories.

**How to apply:** When changing account sync, include only those selected preferences. Keep media, activity history, onboarding, and OS permission state out of cloud storage.
