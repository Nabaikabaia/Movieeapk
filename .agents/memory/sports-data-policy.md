---
name: Sports data policy
description: Product rule for Sport808 live data, match details, playback resolution, and refresh behavior.
---

All sports content shown in Moviehub must come from the supplied Sport808 service. The live list uses its documented `/matches/live` endpoint; match details and channel IDs come from its sport-specific detail endpoint; playback resolves the selected channel using the documented resolver fields. Do not ship hard-coded fixtures or call the retired Sport3 API. No second Sport808 server has been approved, so do not add a fallback server without the user's direction.

**Why:** the user explicitly replaced the previous sports API and rejected hard-coded sports content. The live list, detail payload, and signed HLS resolver were verified from the service documentation and live responses.

**How to apply:** retain query data for offline display, and revalidate after refresh, screen revisit, or app resume. Use the detail response's channel list, then resolve the signed HLS URL at playback time; keep provider and stream URLs out of user-facing errors.

Sport808's resolver returns short-lived HLS links. Its docs say the CDN blocks server-side probing and the end-user browser should play the URL through HLS.js.

**Why:** HLS URLs expire and the provider documents browser-side playback as the supported route.

**How to apply:** resolve a fresh URL only when playback starts; do not fetch or inspect HLS segments from the Replit server.

Saved match alerts should not be deleted only because their match is absent from the live-only response.

**Why:** a live-only feed cannot establish whether a previously saved scheduled match was cancelled or completed.

**How to apply:** reconcile alert state only for matches present in a successful response; retain unmatched alerts until their own match is returned or the viewer removes them.
