---
name: Expo deep-link screenshots
description: Capturing a newly opened Expo Router screen in the Replit web preview.
---

The first screenshot of an unvisited Expo Router screen may show a bundling overlay or an empty page because Metro compiles the route on demand. **Why:** preview capture can finish before that route's first bundle completes. **How to apply:** check the Expo workflow logs for the route's completed web bundle, then capture the same route again before diagnosing it as a rendering failure.
