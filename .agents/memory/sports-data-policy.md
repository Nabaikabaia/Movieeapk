---
name: Sports data policy
description: Product rule for live Sports2 data, offline caching, and refresh behavior.
---

All sports fixtures, match details, news, and available streams must come from the live Sports2 API. Do not ship hard-coded sports examples as app content. Cached API data may remain visible offline, but refreshing or reopening the sports screen must request current data.

**Why:** the user explicitly rejected hard-coded sports content and requires live API data with offline cache only as a fallback.

**How to apply:** fetch sports content from the configured API servers, retain query data for offline display, and always revalidate after refresh, screen revisit, or app resume. Do not put sample match or news content in visual previews.
