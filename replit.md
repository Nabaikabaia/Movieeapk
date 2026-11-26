# Running Nabees Moviehub on Replit

This imported project is an existing pnpm workspace containing an Expo / React
Native Android app in `artifacts/moviehub`. Keep its structure and stack.

## Development

- Runtime: Node.js 22 (Expo requires at least Node.js 22.13).
- Install dependencies at the workspace root: `pnpm install --frozen-lockfile`.
- Use Replit's Run button or start the managed **artifacts/moviehub: expo**
  workflow. It runs `pnpm --filter @workspace/moviehub run dev`.
- The artifact service supplies `PORT=24622` and the Expo proxy settings.
  Keep its workflow aligned with `artifacts/moviehub/.replit-artifact/artifact.toml`;
  do not create a second development server.
- Open the mobile artifact preview for Expo, or its web preview in the browser.
- Check TypeScript with `pnpm run typecheck` at the workspace root.

## External services and verification limits

The app already includes public configuration for external movie and television
providers. No additional private credentials are needed to start the preview.
Provider uptime, regional availability, browser CORS rules, and device codec
support can affect content and playback independently of the development server.
Do not replace unavailable content with invented results.

Browser preview does not verify Android permissions, downloads, notifications,
or local video playback. Those require Android device testing. APK build setup
and signing requirements are documented in `README.md` and
`workflow-template/android-apk.yml`; starting Replit preview does not build an APK.
