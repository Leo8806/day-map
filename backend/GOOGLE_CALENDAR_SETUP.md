# Google Calendar setup

Day Map syncs both ways with your Google Calendar:

- **Google → Day Map:** classes and meetings show up as fixed blocks in your day.
- **Day Map → Google:** events you add to My Day, and personal commitments you create in Day Map, are copied into your Google Calendar (tagged "Added from Day Map"). Removing, swapping or editing them in Day Map updates the copy. Edits made to a copy inside Google are not pulled back.

Details:

- **Scope:** `calendar.events` (read and write events). Connections made with the older read-only scope keep importing; the Profile tab asks them to reconnect to turn on copying.
- **Incremental sync:** the first sync is a full pull that returns a `syncToken`. Every later sync sends that token and gets back only what changed, including deletions. A full re-sync runs automatically every 30 days, or when Google expires the token.
- **When sync runs:** when the app opens, when it comes back to the foreground, and when you tap **Sync with Google Calendar** on the Profile tab.
- **Revocation:** if you remove Day Map's access in your Google account, the next sync deletes the imported events and asks you to reconnect, so the app never shows stale events.
- **Skipped events:** all-day events, events marked "Free", and invitations you declined don't block time, so they aren't imported.

## One-time Google Cloud setup (about 10 minutes)

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create a project (e.g. "Day Map").
2. **APIs & Services → Library**, search for **Google Calendar API**, and click **Enable**.
3. **APIs & Services → OAuth consent screen** (called "Google Auth Platform" in newer consoles):
   - User type **External**, app name "Day Map", and your email as support/developer contact.
   - Under **Data access / Scopes**, add `.../auth/calendar.events`.
   - Under **Audience / Test users**, add the Google account(s) you'll test with. While the
     app is in "Testing" mode, only these accounts can connect.
4. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**
   - Authorized redirect URI: `http://localhost:8000/google-calendar/callback`
5. Copy the **Client ID** and **Client secret** into `backend/.env`:
   ```
   GOOGLE_CLIENT_ID=....apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=...
   ```
   Make sure `DAYMAP_SECRET_KEY` and `GOOGLE_TOKEN_ENCRYPTION_KEY` are also set (see `.env.example` for how to generate them).

## Run it

```bash
# backend
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn main:app --reload --port 8000

# frontend (another terminal)
cd frontend
npm install
npx expo start --web        # or press "i" for the iOS simulator
```

Sign up in the app, open the **Profile** tab, and tap **Connect Google Calendar**. You'll see
Google's "this app isn't verified" warning while the app is in testing mode; click
**Continue**. When you land back in Day Map, your events are already synced.

## Testing on a physical phone

Google only accepts `http://localhost` (or an `https://` URL) as a redirect URI, and a phone
can't reach your laptop's `localhost`. Two options:

- Test the Google connection with **web** (`npx expo start --web`) or the **iOS simulator**.
  Both share your laptop's `localhost`.
- Or expose the backend over HTTPS with a tunnel (e.g. `ngrok http 8000`). Then set
  `GOOGLE_REDIRECT_URI=https://<tunnel>/google-calendar/callback` in `.env`, add that same
  URI in Google Cloud, and start Expo with `EXPO_PUBLIC_API_URL=https://<tunnel>`.

## Troubleshooting

| Message | Fix |
| --- | --- |
| "Not set up yet" on the Profile tab | One of the five Google/secret values in `backend/.env` is empty; restart the backend after filling them. |
| `redirect_uri_mismatch` from Google | The redirect URI in Google Cloud must match `GOOGLE_REDIRECT_URI` exactly. |
| "Access blocked: app has not completed verification" | Add your account under OAuth consent screen → Test users. |
| "Calendar API has not been used in project …" | Enable the Google Calendar API (step 2) and wait a minute. |
| "access was revoked or expired" | Tap **Connect Google Calendar** again. In testing mode Google expires grants after 7 days. |

## API

| Endpoint | Purpose |
| --- | --- |
| `GET /google-calendar/status` | `configured`, `connected`, `account`, `last_synced_at`, `last_error` |
| `GET /google-calendar/authorize?app_redirect=…` | Returns the Google consent URL |
| `GET /google-calendar/callback` | Google redirects here; stores the token, runs the first sync, returns to the app |
| `POST /google-calendar/sync[?full=true]` | Incremental sync (or forced full sync) |
| `DELETE /google-calendar/disconnect` | Revokes the grant at Google and deletes imported events |

Synced events are stored as `CalendarCommitment` rows with `source="google"`, so
`/schedule`, the conflict checks, and `/discovery/*` already account for them.

## Letting anyone connect (not just test users)

While the app is in **Testing**, only the accounts listed under **Audience → Test users** can
connect (up to 100), and their access expires every 7 days. To let any Google account connect:

1. Google Cloud → **Google Auth Platform → Audience** → **Publish app** → confirm.
2. That's it for up to 100 users. Because `calendar.events` is a *sensitive* scope and the app is
   not verified, people see a "Google hasn't verified this app" screen and click
   **Advanced → Go to Day Map**. Access no longer expires after 7 days.
3. For more than 100 users, or to remove the warning, submit the app for verification
   (**Verification Center**). Google requires a homepage and privacy policy on a domain you own,
   and a short video of the consent flow. Expect days to weeks.

Each person still needs a running Day Map backend. Teammates running it on their own laptop can
use the same Client ID and secret in their own `backend/.env`; the
`http://localhost:8000/google-calendar/callback` redirect works on every laptop. For people
outside the team, deploy the backend to an `https://` address and add
`https://<your-domain>/google-calendar/callback` as another redirect URI.
