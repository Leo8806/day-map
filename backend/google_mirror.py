"""Copy what a user adds in Day Map into their Google Calendar.

Runs after the HTTP response (FastAPI BackgroundTasks), so Day Map actions never
wait on Google and never fail because Google is slow or down.

- reconcile(user_id): every upcoming Day Map item (an event added to My Day, or a
  personal commitment created in Day Map) that has no Google copy yet gets one.
  Because it looks for anything still missing, a copy that failed earlier is
  retried the next time reconcile runs (after any add, and after every sync).
- delete_remote / update_remote: keep the Google copy in step when the item is
  removed, swapped, or edited in Day Map.

Copies are tagged with extendedProperties.private.daymapSource, and the import in
routers/google_calendar.py skips tagged events, so they never come back into Day
Map as duplicate fixed blocks. Edits made to a copy inside Google are not pulled
back; Day Map stays the source of truth for its own items.
"""
import threading
from collections import defaultdict
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
from urllib.parse import quote

import requests
from fastapi import HTTPException
from sqlalchemy import select

from database import SessionLocal
from models import CalendarCommitment, Event, GoogleCalendarConnection, ScheduledEvent
from routers import google_calendar as gc

MAX_PER_RUN = 400  # a daily commitment for a year is 366 events
CAMPUS_ZONE = "America/New_York"
SOURCE_KEY = "daymapSource"
REQUEST_TIMEOUT = 10

# Two reconciles for the same user at once could both copy the same item.
_user_locks: defaultdict[int, threading.Lock] = defaultdict(threading.Lock)


class NeedsReconnect(Exception):
    """The stored Google grant cannot write to the calendar."""


def _stamp(naive_utc: datetime) -> dict:
    return {"dateTime": naive_utc.replace(tzinfo=timezone.utc).isoformat().replace("+00:00", "Z"),
            "timeZone": CAMPUS_ZONE}


def event_body(title: str, location: str, description: str, start: datetime, end: datetime,
               source: str, local_id: int) -> dict:
    return {
        "summary": title,
        "location": location or None,
        "description": (description + "\n\n" if description else "") + "Added from Day Map",
        "start": _stamp(start),
        "end": _stamp(end),
        "extendedProperties": {"private": {SOURCE_KEY: source, "daymapId": str(local_id)}},
    }


def _writable_connection(db, user_id: int) -> GoogleCalendarConnection | None:
    if not gc.is_configured():
        return None
    connection = db.get(GoogleCalendarConnection, user_id)
    return connection if connection is not None and gc.can_write(connection) else None


def _token(db, connection: GoogleCalendarConnection) -> str | None:
    try:
        return gc.access_token_for(db, gc.config(), connection)
    except HTTPException:
        # Revoked (the connection is already dropped) or Google unreachable; try again later.
        return None


def _call(method: str, url: str, token: str, body: dict | None = None) -> requests.Response:
    response = requests.request(method, url, json=body, timeout=REQUEST_TIMEOUT,
                                headers={"Authorization": f"Bearer {token}"})
    if response.status_code == 403 and "scope" in gc.google_error_message(response).lower():
        raise NeedsReconnect()
    return response


def _events_url(connection: GoogleCalendarConnection, google_id: str | None = None) -> str:
    url = gc.EVENTS_URL.format(calendar=quote(connection.calendar_id, safe=""))
    return f"{url}/{quote(google_id, safe='')}" if google_id else url


def _mark_needs_reconnect(db, connection: GoogleCalendarConnection) -> None:
    connection.scopes = " ".join(s for s in (connection.scopes or "").split() if s != gc.SCOPE)
    connection.last_error = "Reconnect Google Calendar so Day Map can add events to it"
    db.commit()


CAMPUS_TZ = ZoneInfo("America/New_York")


def _pending(db, user_id: int) -> list[tuple[object, dict]]:
    """Day Map items from today onward without a Google copy, soonest first.

    Items earlier today count too: the map lists all of today's events, so something
    added after it ended should still show up in Google Calendar.
    """
    now = gc.utc_now()
    start_of_today = (datetime.now(CAMPUS_TZ).replace(hour=0, minute=0, second=0, microsecond=0)
                      .astimezone(timezone.utc).replace(tzinfo=None))
    horizon = now + gc.KEEP_FUTURE
    items: list[tuple[object, dict]] = []
    rows = db.execute(
        select(ScheduledEvent, Event).join(Event, Event.id == ScheduledEvent.event_id).where(
            ScheduledEvent.user_id == user_id, ScheduledEvent.google_event_id.is_(None),
            Event.end_time > start_of_today, Event.start_time < horizon))
    for scheduled, event in rows:
        items.append((scheduled, event_body(event.title, event.location, event.description,
                                            event.start_time, event.end_time, "event", event.id)))
    commitments = db.scalars(select(CalendarCommitment).where(
        CalendarCommitment.user_id == user_id, CalendarCommitment.source == "manual",
        CalendarCommitment.google_event_id.is_(None),
        CalendarCommitment.end_time > start_of_today, CalendarCommitment.start_time < horizon))
    for commitment in commitments:
        items.append((commitment, event_body(commitment.title, commitment.location, "",
                                             commitment.start_time, commitment.end_time,
                                             "commitment", commitment.id)))
    items.sort(key=lambda item: item[1]["start"]["dateTime"])
    return items[:MAX_PER_RUN]


def reconcile(user_id: int, session_factory=SessionLocal) -> int:
    """Copy every upcoming Day Map item that has no Google copy yet. Returns how many were copied."""
    with _user_locks[user_id], session_factory() as db:
        connection = _writable_connection(db, user_id)
        if connection is None:
            return 0
        pending = _pending(db, user_id)
        if not pending:
            return 0
        token = _token(db, connection)
        if token is None:
            return 0
        copied = 0
        try:
            for row, body in pending:
                try:
                    response = _call("POST", _events_url(connection), token, body)
                except requests.RequestException:
                    break  # Google unreachable; the next reconcile retries.
                if not response.ok:
                    connection.last_error = ("Couldn't copy some events to Google Calendar: "
                                             + gc.google_error_message(response))[:255]
                    db.commit()
                    break
                row.google_event_id = response.json()["id"]
                db.commit()
                copied += 1
        except NeedsReconnect:
            _mark_needs_reconnect(db, connection)
        return copied


def delete_remote(user_id: int, google_ids: list[str], session_factory=SessionLocal) -> None:
    """Remove Google copies of items that were removed from Day Map."""
    google_ids = [g for g in google_ids if g]
    if not google_ids:
        return
    with _user_locks[user_id], session_factory() as db:
        connection = _writable_connection(db, user_id)
        token = _token(db, connection) if connection else None
        if token is None:
            return
        for google_id in google_ids:
            try:
                # 404/410 mean it is already gone in Google, which is the goal.
                _call("DELETE", _events_url(connection, google_id), token)
            except requests.RequestException:
                return
            except NeedsReconnect:
                _mark_needs_reconnect(db, connection)
                return


def update_remote(user_id: int, commitment_id: int, session_factory=SessionLocal) -> None:
    """Push an edited personal commitment to its Google copy (or create one if it has none)."""
    with _user_locks[user_id], session_factory() as db:
        commitment = db.get(CalendarCommitment, commitment_id)
        connection = _writable_connection(db, user_id)
        if commitment is None or connection is None or not commitment.google_event_id:
            pass
        else:
            token = _token(db, connection)
            if token is None:
                return
            body = event_body(commitment.title, commitment.location, "", commitment.start_time,
                              commitment.end_time, "commitment", commitment.id)
            try:
                response = _call("PATCH", _events_url(connection, commitment.google_event_id), token, body)
            except requests.RequestException:
                return
            except NeedsReconnect:
                _mark_needs_reconnect(db, connection)
                return
            if response.status_code not in (404, 410):
                return
            # The copy was deleted in Google; forget it so reconcile makes a fresh one.
            commitment.google_event_id = None
            db.commit()
    reconcile(user_id, session_factory)


def forget_copies(db, user_id: int) -> None:
    """After disconnecting, the stored Google ids point at an account Day Map can no longer reach."""
    for model in (ScheduledEvent, CalendarCommitment):
        for row in db.scalars(select(model).where(model.user_id == user_id, model.google_event_id.is_not(None))):
            row.google_event_id = None
