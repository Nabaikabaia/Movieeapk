---
name: Expo Android download resume safety
description: Byte-range validation needed before resuming a partial Expo Android download.
---

On the installed Expo SDK 58 Android download implementation, resumed file output appends the response body to the existing partial file without first proving the server returned a partial response.

**Why:** A server that ignores the Range header can return the full file, which would corrupt the saved partial by appending from byte zero.

**How to apply:** Before resuming a non-empty Android partial, request a one-byte range at its exact offset and require HTTP 206 plus a matching Content-Range. If the source does not support this, preserve the partial and tell the viewer that restarting begins at zero.
