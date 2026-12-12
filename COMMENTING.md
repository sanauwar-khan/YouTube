# Commenting system configuration

Comment rate windows use the existing MongoDB deployment so that limits are shared by application instances and survive restarts. Configure `DB_URL` as for the backend and run `node scripts/migrateCommentSafety.js` from `server/` once during a planned deployment. It backfills only missing usernames for existing accounts and creates unique username and TTL cleanup indexes. It does not delete comments or users. Review and approve it as a production data change before running it.

Repeated or suspicious posting requires Cloudflare Turnstile. Configure `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` in the backend environment. The backend returns the public site key to authenticated clients and verifies every token with Turnstile Siteverify, including the requesting IP. Missing configuration or provider failure blocks suspicious submissions; it does not bypass CAPTCHA. Turnstile is an external service and requires account/site configuration.

Comment translation is provider-backed and cached on each comment. Configure `GOOGLE_TRANSLATE_API_KEY` in the backend only to enable Google Cloud Translation Basic. Comment text is sent to Google for translation, and this API may incur charges under the associated Google Cloud project. Without the key, comments remain available and translation returns a clear unavailable message. Translation never changes the original comment text.

The new comment fields (`mentions`, `translations`, `originalLanguage`, and `version`) are additive and old records remain readable without backfilling. Account usernames are generated from the public channel/name field plus a stable short ID suffix; autocomplete returns only the user ID and username.
