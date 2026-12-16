---
name: Novel reading progress
description: Persistence boundary between reading progress and offline chapter downloads.
---

Keep each novel's reading position in its own local persistence record, separate from downloaded chapter content and the offline-library index.

**Why:** Reading progress remains useful for online chapters and should not disappear when someone removes downloaded copies to free device storage.

**How to apply:** When changing offline novel storage or shelf actions, do not couple deleting offline chapters with deleting reading progress unless the user explicitly asks to erase both.
