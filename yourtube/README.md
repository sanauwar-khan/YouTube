# YourTube 2.0

YourTube is a Next.js frontend and Express/MongoDB backend. The internship additions are integrated into this project; videos and user data are not seeded with fake records.

## Local setup

1. Copy `server/.env.example` to `server/.env`.
2. Set `DB_URL`, `JWT_SECRET` (at least 32 random characters), `FIREBASE_PROJECT_ID`, and Firebase Admin credentials.
3. Optionally configure Razorpay test credentials, Resend email, and TURN/STUN as described below.
4. Copy `yourtube/.env.local.example` to `yourtube/.env.local`; set `NEXT_PUBLIC_BACKEND_URL=http://localhost:5050`.
5. In separate terminals, run `cd server && npm install && npm start` and `cd yourtube && npm install && npm run dev`.
6. Open `http://localhost:3000`. The backend listens on port `5050`.

The Firebase web app configured in `yourtube/src/lib/firebase.js` and backend `FIREBASE_PROJECT_ID` must refer to the same Firebase project. Backend authentication requires either `GOOGLE_APPLICATION_CREDENTIALS` pointing to a service-account JSON file or `FIREBASE_SERVICE_ACCOUNT_JSON` containing its JSON. Keep credentials outside source control.

## Implemented local workflows

- **Authentication:** Firebase ID token verification and verified-email check at login; application sessions are stored in MongoDB, delivered as HttpOnly cookies and revoked on logout. The security page lists active sessions and can revoke other sessions. Automatic/manual theme preferences are stored per account. New/untrusted browser or IP verification needs configured email.
- **Comments:** nested replies, reactions, moderation reports/actions, edit history and basic profanity/link/repetition/duplicate validation. Admin routes require a trusted Firebase `admin: true` custom claim.
- **Video reactions:** Like and Dislike toggle per authenticated user/video, switch mutually exclusively, and return authoritative counts. Reaction state is included in `/video/getall`; `POST /like/:videoId` accepts `{ "reaction": "like" | "dislike" }` and derives the user from the server session.
- **Downloads/media:** server-checked subscription quotas and duplicate suppression; private range streaming and short-lived signed watch/download/subtitle URLs; interrupted reservations are reusable only during their IST quota day.
- **Subscriptions:** Free/Bronze/Silver/Gold plan display, billing cycles, Razorpay order creation, signature and captured-payment verification, idempotency, billing history, expiry and cancellation-at-period-end.
- **Player:** custom controls, speed/volume/seeking, fullscreen/theater/PiP, keyboard shortcuts, persisted watch progress, configurable completion threshold, signed media-token renewal, next-video countdown, WebVTT subtitle selection and hover-frame previews.
- **Meetings:** authenticated meeting-room admission, invitation token, participant cap, short-lived server-signed peer grants checked before incoming PeerJS calls/data connections, room lock, host removal/cooperative mute, camera switching, raise hand, PeerJS audio/video, screen sharing and chat relay.

## Environment variables

Required backend settings:

```text
PORT=5050
CLIENT_URL=http://localhost:3000
DB_URL=mongodb://127.0.0.1:27017/yourtube
JWT_SECRET=<at-least-32-random-characters>
FIREBASE_PROJECT_ID=yourtube-8cda9
GOOGLE_APPLICATION_CREDENTIALS=<path-to-service-account-json>
```

`GOOGLE_APPLICATION_CREDENTIALS` is an alternative to `FIREBASE_SERVICE_ACCOUNT_JSON`. Use a project-matching Firebase Admin service account or Application Default Credentials. Do not commit credentials or environment files.

Optional backend settings:

```text
SESSION_TTL=7d
TRUST_PROXY=false
RAZORPAY_KEY_ID=<Razorpay-test-key-id>
RAZORPAY_KEY_SECRET=<Razorpay-test-key-secret>
RESEND_API_KEY=<Resend-api-key>
MAIL_FROM=<verified-sender>
PROFANITY_WORDS=term1,term2
STUN_URLS=stun:stun.example.net:3478
TURN_URLS=turn:turn.example.net:3478,turns:turn.example.net:5349
TURN_SHARED_SECRET=<coturn-shared-secret>
MEETING_MAX_PARTICIPANTS=8
VIDEO_COMPLETION_THRESHOLD=0.9
```

Set `TRUST_PROXY=true` only when the application is behind exactly one trusted reverse proxy; Express then derives the client IP from the trusted proxy chain rather than reading a client-provided header directly. Trusted hosting location headers remain approximate. `TURN_SHARED_SECRET` is used to generate time-limited TURN credentials. Frontend settings:

```text
NEXT_PUBLIC_BACKEND_URL=http://localhost:5050
```

Never expose `JWT_SECRET`, Firebase service-account credentials, `RAZORPAY_KEY_SECRET`, Resend keys or TURN shared secret in the frontend.

## Provider and production boundaries

- Razorpay checkout is test-mode only when test credentials are configured. Successful activation requires a valid server-side signature plus a Razorpay payment lookup confirming captured status, order, amount and currency. No live credentials are included. Recurring billing, refunds, PDF invoices and webhook reconciliation are not implemented.
- New-device email OTP and payment email receipts require a configured Resend API key and verified sender. OTP login fails closed if delivery fails. SMS OTP and external IP geolocation are not configured.
- The moderation dashboard is protected by Firebase custom claim `admin: true`; grant that claim only with trusted Firebase Admin tooling. Comment filtering is basic, configurable and not an ML moderation service. Rate limiting/math CAPTCHA are process-local and are not suitable for multi-instance production.
- Media is private in the app, but stored on the local filesystem. Use private object storage and signed object access for multi-host production. Verify storage backup, quotas and index migration on existing databases before deployment.
- Meetings still use the public PeerJS signaling broker. Short-lived peer grants are checked against active room membership before the UI answers incoming media or data connections, but this is not a substitute for an authenticated signaling service/SFU; host mute remains cooperative browser behavior. Group calls, reconnects and host controls need separate-browser testing before production use.
- TURN/STUN infrastructure is not provided. Configure a TURN server for restrictive networks. WebRTC transport encryption is not application-level end-to-end encryption.
- Local unit tests and frontend builds do not verify provider payment, outbound email, MongoDB-backed authenticated workflows or real two-browser WebRTC calls.

## MongoDB and tests

Use local MongoDB or Atlas and set `DB_URL` to a database the application can read/write. No fake video data is inserted. Before deploying the Like/Dislike change to an existing database, back it up and run the reaction migration once; it removes duplicate user/video reaction records, recalculates cached Like/Dislike counts, and creates the unique user/video index:

```bash
cd server
npm run migrate:reactions
npm test
cd ../yourtube
npm run build
```

Reaction updates use MongoDB transactions when supported and compare-and-set updates with the unique index on standalone MongoDB. Keep the migration index in place in every environment. Backend unit tests cover reaction transitions, count changes, cross-user isolation, authenticated reaction-state loading, comment validation/sorting, media-token scope, download quota-day boundaries, Razorpay signature/payment-state checks, billing-cycle expiry, IST theme selection, trusted client-IP extraction and meeting peer grants. Provider-dependent and cross-browser integration tests must be run separately.
