# Moviehub account settings

Moviehub account sign-in is connected to the dedicated Supabase project
**Moviesignup** (`uuhhxpkwtnanqsgujidr`, region `eu-west-1`). Its project URL is
`https://uuhhxpkwtnanqsgujidr.supabase.co`. Keep this separate from the Supabase
projects used for public content APIs.

For Replit preview, set these Replit Secrets:
- `EXPO_PUBLIC_AUTH_SUPABASE_URL`
- `EXPO_PUBLIC_AUTH_SUPABASE_PUBLISHABLE_KEY`

For APK builds from GitHub Actions, add these repository Actions **secrets**:
- `MOVIEHUB_AUTH_SUPABASE_URL`
- `MOVIEHUB_AUTH_SUPABASE_PUBLISHABLE_KEY`

Use the project's publishable key (or legacy anon key), never a `service_role`
or secret key in the mobile app or repository. The APK workflow now reads the
two GitHub secrets at build time and stops with a clear error if either is
missing.

## Supabase project setup

1. In the Supabase dashboard, select the account project you control.
2. Use the project URL above and copy the project's publishable key into the
   matching Replit Secrets and GitHub Actions secrets. Do not commit either
   value to source control.
3. The `moviehub_user_settings` table has been created in Moviesignup with RLS
   enabled and three owner-only policies (select, insert, update). The matching
   migration is `supabase/migrations/20261201000000_moviehub_user_settings.sql`.
4. In Supabase **Authentication → URL Configuration**, add these allowed
   redirect URLs:
   - `moviehub://auth/callback`
   - `moviehub://auth/reset-password`
5. In **Authentication → Sign In / Providers → Email**, make sure email
   sign-up is enabled. Configure email confirmation and SMTP/email delivery
   according to the behavior you want. With confirmation enabled, users must
   click the email link before they can sign in. Confirmation and recovery
   links open Moviehub through its existing `moviehub` URL scheme.

## Data that syncs

Only download network choice, preferred genres, the download-notification
preference, and parental-controls preference are stored in the account table.
OS notification permission remains device-specific. Downloads, local videos,
watch history, favorites, and onboarding/tour progress remain local.

Existing guest settings are preserved locally. If they differ from settings
already stored in the account, Moviehub asks which set to keep before changing
the cloud copy. When offline, settings continue to work locally and sync is
retried when the app returns online or becomes active.
