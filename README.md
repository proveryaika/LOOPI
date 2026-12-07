# LOOPI

LOOPI is a mobile-first short-video web app starter powered by Supabase Auth, Postgres and private Storage.

## Current MVP
- Google OAuth and anonymous guest sign-in
- Persistent Supabase Auth session
- Guest likes/saves stored against the anonymous account on the same browser
- Google identity linking to preserve a guest account (requires Manual Identity Linking)
- Approved-video feed, upload submissions held as pending, saved videos and basic profile stats
- GitHub Pages deployment workflow

## Supabase setup
Project URL and publishable key are configured in `config.js`. The publishable key is intended for browser use. Never put a Supabase secret/service-role key in this repository.

In Supabase Dashboard:
1. Authentication → Sign In / Providers: enable **Anonymous Sign-Ins**.
2. Authentication → Sign In / Providers: enable **Google** and add the Google OAuth Client ID and Client Secret.
3. Authentication → URL Configuration: set the Site URL to the deployed Pages URL and add that exact URL to Redirect URLs.
4. Authentication → Settings / User Signups: enable **Manual Identity Linking** so guests can attach Google without losing their anonymous account data.
5. Keep CAPTCHA/rate limiting enabled for anonymous sign-ins before public launch.

Google OAuth requires a Google Cloud OAuth web client. Add the Supabase callback URL shown in the Google provider settings to the Google OAuth client's Authorized redirect URIs. Do not share the client secret in chat or commit it to GitHub.

## Video moderation
Uploaded videos are private and start with status `pending`. They are not shown in the public feed until a moderator changes their status to `approved`. Anonymous accounts cannot upload. The first version does not provide an automated moderation dashboard; approve only content that has been reviewed.

## Deploy
In GitHub → Settings → Pages, select **GitHub Actions** as the build and deployment source. The workflow deploys the static site after a push to `main`.

The database migration is in `supabase/migrations/20261207000100_loopi_mvp.sql` and has been applied to the connected Supabase project.
