---
name: Sports data policy
description: Product rule for live Sport4 data, offline caching, and refresh behavior.
---

All sports fixtures, match details, lineups, statistics, events, highlights, and available streams must come from the live Sport4 API. Do not ship hard-coded sports examples as app content. Cached API data may remain visible offline, but refreshing or reopening the sports screen must request current data. Keep the primary and fallback servers in order.

**Why:** the user explicitly replaced the previous sports API and rejected hard-coded sports content; offline cache is only a fallback.

**How to apply:** fetch sports content from the configured Sport4 servers, retain query data for offline display, and always revalidate after refresh, screen revisit, or app resume. The documented Sport4 contract has highlights/replays but no editorial-news route; show supported live content rather than inventing news.
