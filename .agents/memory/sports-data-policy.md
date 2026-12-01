---
name: Sports data policy
description: Product rule for live Sport4 data, offline caching, and refresh behavior.
---

All sports fixtures, match details, lineups, statistics, events, highlights, and available streams must come from the live Sport4 API. Do not ship hard-coded sports examples as app content. Cached API data may remain visible offline, but refreshing or reopening the sports screen must request current data. Keep the primary and fallback servers in order.

**Why:** the user explicitly replaced the previous sports API and rejected hard-coded sports content; offline cache is only a fallback.

**How to apply:** fetch sports content from the configured Sport4 servers, retain query data for offline display, and always revalidate after refresh, screen revisit, or app resume. The documented Sport4 contract has highlights/replays but no editorial-news route; show supported live content rather than inventing news.

Date-filtered fixture responses are partial feeds, so a saved match alert must not be deleted just because its match is absent from the currently selected date.

**Why:** browsing one calendar date cannot establish that matches on other dates were cancelled or completed.

**How to apply:** reconcile alert state only for matches present in a successful response; retain unmatched alerts until their own match is returned or the viewer removes them.
