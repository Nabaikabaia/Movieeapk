# Moviehub account settings

Moviehub uses the dedicated Replit Secrets `EXPO_PUBLIC_AUTH_SUPABASE_URL` and
`EXPO_PUBLIC_AUTH_SUPABASE_PUBLISHABLE_KEY` for account sign-in. These settings
are separate from the Supabase projects used for public content APIs. The app
must use a publishable (or legacy anon) key; never put a `service_role` key in
the mobile app.

## Supabase project setup

1. In the Supabase dashboard, select the account project you control.
2. Open its API settings and copy the Project URL and publishable key into the
   two Replit Secrets named above. Do not share values in chat or commit them.
3. Run `supabase/migrations/20261201000000_moviehub_user_settings.sql` in that
   project's SQL editor. The migration grants access only to authenticated
   users and applies row-level policies using the signed-in user's ID.
4. In Supabase Auth URL configuration, add these allowed redirect URLs:
   - `moviehub://auth/callback`
   - `moviehub://auth/reset-password`
5. Enable email/password sign-up and configure email confirmation and delivery
   for the project. Confirmation and recovery links open Moviehub using its
   existing `moviehub` URL scheme.

## Data that syncs

Only download network choice, preferred genres, the download-notification
preference, and parental-controls preference are stored in the account table.
OS notification permission remains device-specific. Downloads, local videos,
watch history, favorites, and onboarding/tour progress remain local.

Existing guest settings are preserved locally. If they differ from settings
already stored in the account, Moviehub asks which set to keep before changing
the cloud copy. When offline, settings continue to work locally and sync is
retried when the app returns online or becomes active.
