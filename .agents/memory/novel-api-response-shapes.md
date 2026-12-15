---
name: Novel API response shapes
description: Differences between the Nabees Reads live responses and the source repository's client typings.
---

The Nabees Reads genre response may identify a genre with `name` rather than `title`. Its chapter endpoint may return `chapterList` without a `pager`, even when paging parameters were sent. Do not assume the source client's TypeScript interfaces exactly match every live response.

**Why:** the live native integration returned blank genre labels and crashed when it dereferenced a missing chapter pager.

**How to apply:** normalize genre labels from live fields, guard optional pagination metadata, and compare a returned chapter count with the novel's reported total before treating an unpaged response as a complete offline download.
