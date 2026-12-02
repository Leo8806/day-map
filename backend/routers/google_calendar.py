"""Google Calendar connection: incremental import, plus copying Day Map items back.

Flow (Day Map spec, "Google Calendar sync"):
1. The app calls GET /google-calendar/authorize?app_redirect=<deep link> and opens
   the returned URL in a browser.
2. Google sends the browser to /google-calendar/callback. The refresh token is
   stored encrypted, a first sync runs, and the browser is sent back to the app.
3. The app calls POST /google-calendar/sync when it opens and from the "Sync"
   button. The first sync is a full pull that returns a syncToken; later syncs
   send that token and receive only what changed, including deletions.

Synced events become CalendarCommitment rows with source="google", which the
planning and discovery routers already treat as fixed blocks in the user's day.

The other direction lives in google_mirror.py: events a user adds in Day Map are
copied into their Google Calendar after connecting, after each add, and after
each sync. Those copies are tagged and skipped here, so they are never imported.

Requires: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI,
DAYMAP_SECRET_KEY and GOOGLE_TOKEN_ENCRYPTION_KEY (see .env.example).
"""
import os
from datetime import datetime, timedelta, timezone
from html import escape
from typing import NamedTuple
from urllib.parse import parse_qsl, quote, urlencode, urlsplit, urlunsplit

import jwt
import requests
from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from fastapi.responses import HTMLResponse, RedirectResponse
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from auth import get_current_user
from database import get_db
from models import CalendarCommitment, GoogleCalendarConnection, User

router = APIRouter(prefix="/google-calendar", tags=["google-calendar"])

# Read and write events. Connections made before Day Map wrote to Google only have
# the read-only scope; they keep importing, and the app asks them to reconnect.
SCOPE = "https://www.googleapis.com/auth/calendar.events"
READONLY_SCOPE = "https://www.googleapis.com/auth/calendar.events.readonly"
AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
REVOKE_URL = "https://oauth2.googleapis.com/revoke"
EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/{calendar}/events"

# Only events in this window are stored; older ones are pruned on every sync.
KEEP_PAST = timedelta(days=1)
KEEP_FUTURE = timedelta(days=365)
# Incremental sync never resends unchanged events, so an instance that was past
# KEEP_FUTURE at the last full sync would never arrive. A monthly full sync fixes that.
FULL_RESYNC_AFTER = timedelta(days=30)
MAX_PAGES = 20  # 20 x 2500 events; a calendar bigger than this gets a partial sync.

DEFAULT_APP_REDIRECTS = "daymap://,exp://,http://localhost:8081/,http://localhost:19006/"


class GoogleConfig(NamedTuple):
    client_id: str
    client_secret: str
    redirect_uri: str
    state_secret: str
    encryption_key: str


class SyncTokenExpired(Exception):
    """Google answered 410 Gone: the stored syncToken is no longer valid."""


class GoogleApiError(Exception):
    """A Google API call failed; the message is safe to show to the user."""


# --------------------------------------------------
# Configuration helpers
# --------------------------------------------------

def _config_values() -> list[str | None]:
    return [os.getenv(k) for k in ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REDIRECT_URI",
                                   "DAYMAP_SECRET_KEY", "GOOGLE_TOKEN_ENCRYPTION_KEY")]


def is_configured() -> bool:
    return all(_config_values())


def config() -> GoogleConfig:
    values = _config_values()
    if not all(values):
        raise HTTPException(503, "Google Calendar integration is not configured on the server")
    return GoogleConfig(*values)  # type: ignore[arg-type]


def can_write(connection: GoogleCalendarConnection) -> bool:
    return SCOPE in (connection.scopes or "").split()


def cipher(key: str) -> Fernet:
    try:
        return Fernet(key.encode())
    except (ValueError, TypeError) as e:
        raise HTTPException(503, "Invalid GOOGLE_TOKEN_ENCRYPTION_KEY") from e


def allowed_app_redirect(url: str) -> bool:
    """Only send users (and OAuth results) back to known app URLs, never an arbitrary site."""
    prefixes = os.getenv("DAYMAP_APP_REDIRECT_PREFIXES", DEFAULT_APP_REDIRECTS)
    return any(url.startswith(p.strip()) for p in prefixes.split(",") if p.strip())


def with_params(url: str, **params: str) -> str:
    parts = urlsplit(url)
    query = parse_qsl(parts.query) + list(params.items())
    return urlunsplit(parts._replace(query=urlencode(query)))


def utc_now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def iso(dt: datetime | None) -> str | None:
    return dt.replace(tzinfo=timezone.utc).isoformat() if dt else None


def google_error_message(response: requests.Response) -> str:
    """Pull Google's own explanation (e.g. 'Calendar API has not been used in project ...')."""
    try:
        error = response.json().get("error")
        if isinstance(error, dict) and error.get("message"):
            return str(error["message"])[:250]
        if isinstance(error, str):
            return error[:250]
    except ValueError:
        pass
    return f"Google returned HTTP {response.status_code}"


# --------------------------------------------------
# Token handling
# --------------------------------------------------

def drop_connection(db: Session, user_id: int) -> None:
    """Forget the Google connection and every event imported from it.

    Used on disconnect and when Google reports the grant was revoked, so the
    user's day never shows stale Google events after access is gone.
    """
    from google_mirror import forget_copies  # google_mirror imports this module

    connection = db.get(GoogleCalendarConnection, user_id)
    if connection:
        db.delete(connection)
    forget_copies(db, user_id)
    db.execute(delete(CalendarCommitment).where(
        CalendarCommitment.user_id == user_id, CalendarCommitment.source == "google"))
    db.commit()


def access_token_for(db: Session, cfg: GoogleConfig, connection: GoogleCalendarConnection) -> str:
    try:
        refresh = cipher(cfg.encryption_key).decrypt(connection.refresh_token_encrypted.encode()).decode()
    except InvalidToken:
        # The encryption key changed, so the stored token is unreadable. Treat like a revocation.
        drop_connection(db, connection.user_id)
        raise HTTPException(409, "Google Calendar needs to be connected again")
    try:
        response = requests.post(TOKEN_URL, data={
            "client_id": cfg.client_id, "client_secret": cfg.client_secret,
            "refresh_token": refresh, "grant_type": "refresh_token"}, timeout=12)
    except requests.RequestException as e:
        raise HTTPException(502, "Could not reach Google") from e
    if response.status_code in (400, 401) and google_error_message(response) == "invalid_grant":
        drop_connection(db, connection.user_id)
        raise HTTPException(409, "Google Calendar access was revoked or expired. Connect it again.")
    if not response.ok:
        raise HTTPException(502, f"Google token refresh failed: {google_error_message(response)}")
    return response.json()["access_token"]


# --------------------------------------------------
# Event fetching and mapping
# --------------------------------------------------

def fetch_events(access_token: str, calendar_id: str, sync_token: str | None):
    """Return (items, next_sync_token, calendar_summary, complete).

    A full sync sends no time bounds: Google only returns a nextSyncToken when
    timeMin/timeMax are absent. Items outside the keep-window are filtered later.
    """
    params: dict[str, str | int] = {"singleEvents": "true", "maxResults": 2500}
    if sync_token:
        params["syncToken"] = sync_token
    url = EVENTS_URL.format(calendar=quote(calendar_id, safe=""))
    items: list[dict] = []
    summary = None
    for _ in range(MAX_PAGES):
        try:
            response = requests.get(url, headers={"Authorization": f"Bearer {access_token}"},
                                    params=params, timeout=20)
        except requests.RequestException as e:
            raise GoogleApiError("Could not reach Google Calendar") from e
        if response.status_code == 410:
            raise SyncTokenExpired()
        if not response.ok:
            raise GoogleApiError(google_error_message(response))
        data = response.json()
        items.extend(data.get("items", []))
        summary = data.get("summary") or summary
        page_token = data.get("nextPageToken")
        if not page_token:
            return items, data.get("nextSyncToken"), summary, True
        params["pageToken"] = page_token
    return items, None, summary, False


def parse_google_datetime(value: str) -> datetime:
    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc).replace(tzinfo=None)


def to_commitment(item: dict, now: datetime) -> dict | None:
    """Map a Google event to commitment fields, or None if it should not block time.

    Skipped: cancelled events, events marked "free", invitations the user
    declined, and all-day events. An all-day entry such as a birthday would
    otherwise conflict with every event that day.
    """
    if item.get("status") == "cancelled" or item.get("transparency") == "transparent":
        return None
    if (item.get("extendedProperties") or {}).get("private", {}).get("daymapSource"):
        return None  # a copy Day Map made of its own item (google_mirror.py)
    if any(a.get("self") and a.get("responseStatus") == "declined" for a in item.get("attendees", [])):
        return None
    start, end = item.get("start") or {}, item.get("end") or {}
    if "dateTime" not in start or "dateTime" not in end:
        return None
    try:
        start_time, end_time = parse_google_datetime(start["dateTime"]), parse_google_datetime(end["dateTime"])
    except ValueError:
        return None
    if end_time <= start_time or end_time < now - KEEP_PAST or start_time > now + KEEP_FUTURE:
        return None
    return {"title": (item.get("summary") or "Busy")[:200],
            "location": (item.get("location") or "")[:200],
            "start_time": start_time, "end_time": end_time}


def run_sync(db: Session, connection: GoogleCalendarConnection, access_token: str,
             force_full: bool = False) -> dict:
    now = utc_now()
    full = (force_full or not connection.sync_token or connection.full_synced_at is None
            or now - connection.full_synced_at > FULL_RESYNC_AFTER)
    try:
        try:
            items, next_token, summary, complete = fetch_events(
                access_token, connection.calendar_id, None if full else connection.sync_token)
        except SyncTokenExpired:
            full = True
            items, next_token, summary, complete = fetch_events(access_token, connection.calendar_id, None)
    except (GoogleApiError, SyncTokenExpired) as e:
        connection.last_error = (str(e) or "Google Calendar sync failed")[:255]
        db.commit()
        raise HTTPException(502, f"Google Calendar sync failed: {connection.last_error}") from e

    user_id = connection.user_id
    existing = {c.external_id: c for c in db.scalars(select(CalendarCommitment).where(
        CalendarCommitment.user_id == user_id, CalendarCommitment.source == "google"))}
    seen: set[str] = set()
    added = updated = removed = 0
    for item in items:
        if "id" not in item:
            continue
        external_id = "google:" + item["id"]
        fields = to_commitment(item, now)
        current = existing.get(external_id)
        if fields is None:
            if current is not None:
                db.delete(current)
                del existing[external_id]
                removed += 1
            continue
        seen.add(external_id)
        if current is None:
            current = CalendarCommitment(user_id=user_id, external_id=external_id, source="google")
            db.add(current)
            existing[external_id] = current
            added += 1
        else:
            updated += 1
        for field, value in fields.items():
            setattr(current, field, value)

    for external_id, commitment in list(existing.items()):
        # A complete full sync lists every live event, so anything unseen was deleted in Google.
        stale = full and complete and external_id not in seen
        if stale or commitment.end_time < now - KEEP_PAST:
            db.delete(commitment)
            removed += 1

    connection.sync_token = next_token
    if full and complete:
        connection.full_synced_at = now
    connection.last_synced_at = now
    connection.last_error = None if complete else "Calendar too large; synced partially"
    if summary:
        connection.account_label = str(summary)[:255]
    db.commit()
    return {"mode": "full" if full else "incremental", "added": added, "updated": updated,
            "removed": removed, "complete": complete, "last_synced_at": iso(now)}


# --------------------------------------------------
# Routes
# --------------------------------------------------

@router.get("/status")
def status(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    connection = db.get(GoogleCalendarConnection, user.id)
    return {"configured": is_configured(), "connected": connection is not None,
            "account": connection.account_label if connection else None,
            "can_write": can_write(connection) if connection else False,
            "last_synced_at": iso(connection.last_synced_at) if connection else None,
            "last_error": connection.last_error if connection else None}


@router.get("/authorize")
def authorize(app_redirect: str | None = Query(default=None, max_length=500),
              user: User = Depends(get_current_user)):
    """Return the Google consent URL. app_redirect is where the browser lands afterwards."""
    cfg = config()
    if app_redirect and not allowed_app_redirect(app_redirect):
        raise HTTPException(400, "app_redirect is not an allowed Day Map URL")
    state = jwt.encode({"sub": str(user.id), "purpose": "google-calendar", "app": app_redirect,
                        "exp": datetime.now(timezone.utc) + timedelta(minutes=10)},
                       cfg.state_secret, algorithm="HS256")
    params = {"client_id": cfg.client_id, "redirect_uri": cfg.redirect_uri, "response_type": "code",
              "scope": SCOPE, "access_type": "offline", "prompt": "consent",
              "include_granted_scopes": "true", "state": state}
    return {"authorization_url": AUTH_URL + "?" + urlencode(params)}


def _result_page(title: str, message: str) -> HTMLResponse:
    body = (f"<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width'>"
            f"<title>Day Map</title><body style='font-family:system-ui;background:#F4EFE7;color:#1C1916;"
            f"padding:48px 24px;text-align:center'><h1>{escape(title)}</h1><p>{escape(message)}</p>"
            f"<p>You can close this window and return to Day Map.</p></body>")
    return HTMLResponse(body)


@router.get("/callback")
def callback(background_tasks: BackgroundTasks, code: str | None = None, state: str | None = None,
             error: str | None = None, db: Session = Depends(get_db)):
    cfg = config()
    try:
        payload = jwt.decode(state or "", cfg.state_secret, algorithms=["HS256"])
        if payload.get("purpose") != "google-calendar":
            raise ValueError("Invalid purpose")
        user_id = int(payload["sub"])
    except (jwt.PyJWTError, ValueError, KeyError, TypeError):
        return _result_page("Link expired", "Start connecting Google Calendar again from Day Map.")
    app_redirect = payload.get("app")
    if app_redirect and not allowed_app_redirect(app_redirect):
        app_redirect = None

    def finish(outcome: str, message: str):
        if app_redirect:
            return RedirectResponse(with_params(app_redirect, google_calendar=outcome, message=message),
                                    status_code=302)
        return _result_page("Google Calendar connected" if outcome == "connected" else "Not connected",
                            message)

    if error or not code:
        return finish("error", "Google Calendar access was not granted")
    if not db.get(User, user_id):
        return finish("error", "Day Map account not found")
    try:
        response = requests.post(TOKEN_URL, data={
            "code": code, "client_id": cfg.client_id, "client_secret": cfg.client_secret,
            "redirect_uri": cfg.redirect_uri, "grant_type": "authorization_code"}, timeout=12)
    except requests.RequestException:
        return finish("error", "Could not reach Google")
    if not response.ok:
        return finish("error", f"Google sign-in failed: {google_error_message(response)}")
    tokens = response.json()
    granted = (tokens.get("scope") or "").split()
    if SCOPE not in granted and READONLY_SCOPE not in granted:
        return finish("error", "Calendar access was not granted. Tick the calendar box when asked.")
    if not tokens.get("refresh_token"):
        return finish("error", "Google did not grant offline access; try connecting again")

    connection = db.get(GoogleCalendarConnection, user_id)
    if connection is None:
        connection = GoogleCalendarConnection(user_id=user_id)
        db.add(connection)
    connection.refresh_token_encrypted = cipher(cfg.encryption_key).encrypt(
        tokens["refresh_token"].encode()).decode()
    connection.scopes = " ".join(granted)
    connection.sync_token = None
    connection.full_synced_at = None
    connection.last_error = None
    db.commit()
    # Copy what is already on the user's Day Map into Google, after the redirect.
    from google_mirror import reconcile
    background_tasks.add_task(reconcile, user_id)

    # Pull events right away so the user's day is filled when they land back in the app.
    try:
        run_sync(db, connection, tokens["access_token"], force_full=True)
    except HTTPException:
        return finish("connected", "Connected, but the first sync failed. Tap Sync to retry.")
    return finish("connected", "Google Calendar connected")


@router.post("/sync")
def sync_calendar(background_tasks: BackgroundTasks,
                  full: bool = Query(default=False, description="Ignore the syncToken and re-pull everything"),
                  user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    cfg = config()
    connection = db.get(GoogleCalendarConnection, user.id)
    if connection is None:
        raise HTTPException(404, "Google Calendar not connected")
    result = run_sync(db, connection, access_token_for(db, cfg, connection), force_full=full)
    # Retry any Day Map items that have not been copied to Google yet.
    from google_mirror import reconcile
    background_tasks.add_task(reconcile, user.id)
    return result


@router.delete("/disconnect")
def disconnect(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    connection = db.get(GoogleCalendarConnection, user.id)
    key = os.getenv("GOOGLE_TOKEN_ENCRYPTION_KEY")
    if connection and key:
        # Best effort: also revoke the grant at Google so it disappears from the user's account.
        try:
            token = cipher(key).decrypt(connection.refresh_token_encrypted.encode()).decode()
            requests.post(REVOKE_URL, data={"token": token}, timeout=8)
        except (InvalidToken, HTTPException, requests.RequestException):
            pass
    drop_connection(db, user.id)
    return {"message": "Google Calendar disconnected and imported events removed"}
