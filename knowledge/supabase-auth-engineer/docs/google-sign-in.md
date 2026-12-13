# Continue with Google

Sources (fetched 2026-12-13):
- https://supabase.com/docs/guides/auth/social-sign-in/auth-google
- https://supabase.com/docs/reference/javascript/auth-signinwithoauth
- https://developers.google.com/identity/protocols/oauth2/web-server
- https://support.google.com/cloud/answer/15549049

## Google Cloud side (owner does this once)
1. Google Cloud project, then the **Google Auth Platform** console: set
   **Audience** (who may sign in), **Data Access (Scopes)** and **Branding**.
2. Scopes: `openid` (add by hand), `.../auth/userinfo.email` and
   `.../auth/userinfo.profile` (added by default). Extra sensitive scopes can
   trigger a long Google verification. We add none.
3. **Clients → Create OAuth client ID → Web application.**
   - **Authorized JavaScript origins:** the app's origin (e.g. `https://example.netlify.app`).
     Add `http://localhost:<port>` only while developing, and remove it for production.
   - **Authorized redirect URIs:** the **Supabase project callback URL**, shown on
     the Google provider page in the Supabase dashboard (`https://<project-ref>.supabase.co/auth/v1/callback`).
     Local CLI stack: `http://127.0.0.1:54321/auth/v1/callback`.
4. Copy the **Client ID and Client Secret into the Supabase dashboard** Google
   provider page. The Google client secret lives only in Supabase. It never goes
   in this repo, Netlify, or the front end.

## Google's redirect URI rules
Must be HTTPS (localhost exempt); no raw IP hosts (localhost exempt); no
userinfo; no `/..`; no open redirects; **no fragment; no `*` wildcards**; must
**exactly match** a registered URI. So Google only ever sees Supabase's one
callback URL. Wildcards for Netlify previews live on the Supabase side
(`redirect-urls-and-site-url.md`), never at Google.

## Consent screen branding
- Users see `<project-id>.supabase.co` on the consent screen unless a custom
  domain is set up for the Supabase project, which Supabase "strongly
  recommends" to make phishing easier to spot.
- For **External** apps in production, the app name and logo appear only after
  Google verification. That needs a homepage on a verified domain (not just a login page),
  a privacy policy linked from the homepage and the consent screen, and a
  monitored support email. Logo: square, 120×120 px, ≤ 1 MB, JPG/PNG/BMP.
- App name must not use Google brand names.

## App code
```js
await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })
```
- Browser `createClient` defaults to the **implicit** flow: tokens come back in
  the URL fragment and are stored in `localStorage`.
- **PKCE** (our choice, ADR 0003): `redirectTo` points at our callback route,
  which must be on the Supabase redirect allow list ("If the URL isn't allowed,
  Supabase Auth ignores it and redirects elsewhere, usually to your Site URL").
  The callback exchanges `?code=` with `exchangeCodeForSession(code)`, using the
  code verifier saved when sign-in started (kept in a cookie in the SSR pattern).
- We don't need Google's own tokens (`provider_token`). Don't request offline
  access, and don't store them.
