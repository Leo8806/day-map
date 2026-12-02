"""Run with: python -m unittest discover -s tests -v (from backend/). Google is mocked; no network."""
import os
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs, urlsplit

from cryptography.fernet import Fernet
from fastapi import BackgroundTasks, HTTPException
from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from database import init_db
from models import Base, CalendarCommitment, GoogleCalendarConnection, User
from routers import google_calendar as gc
from schemas import EventResponse

KEY = Fernet.generate_key().decode()
ENV = {"GOOGLE_CLIENT_ID": "client", "GOOGLE_CLIENT_SECRET": "secret",
       "GOOGLE_REDIRECT_URI": "http://localhost:8000/google-calendar/callback",
       "DAYMAP_SECRET_KEY": "test-secret-that-is-long-enough-for-hs256-ok", "GOOGLE_TOKEN_ENCRYPTION_KEY": KEY}


def response(status=200, body=None):
    r = MagicMock()
    r.status_code, r.ok = status, 200 <= status < 300
    r.json.return_value = body or {}
    return r


def timed(event_id, start, minutes=60, **extra):
    return {"id": event_id, "status": "confirmed", "summary": f"Event {event_id}", "location": "Towne",
            "start": {"dateTime": start.replace(tzinfo=timezone.utc).isoformat()},
            "end": {"dateTime": (start + timedelta(minutes=minutes)).replace(tzinfo=timezone.utc).isoformat()},
            **extra}


@patch.dict(os.environ, ENV)
class GoogleCalendarSyncTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)
        self.user = User(name="Test", email="t@example.org", password_hash="x")
        self.db.add(self.user)
        self.db.commit()
        self.connection = GoogleCalendarConnection(
            user_id=self.user.id,
            refresh_token_encrypted=Fernet(KEY.encode()).encrypt(b"refresh").decode())
        self.db.add(self.connection)
        self.db.commit()
        self.soon = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0) + timedelta(hours=3)

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def google_rows(self):
        return {c.external_id: c for c in self.db.scalars(select(CalendarCommitment).where(
            CalendarCommitment.source == "google"))}

    @patch.object(gc.requests, "get")
    def test_full_sync_keeps_only_blocking_timed_events(self, get):
        get.return_value = response(body={"summary": "me@upenn.edu", "nextSyncToken": "tok1", "items": [
            timed("keep", self.soon),
            timed("free", self.soon, transparency="transparent"),
            timed("declined", self.soon, attendees=[{"self": True, "responseStatus": "declined"}]),
            timed("gone", self.soon, status="cancelled"),
            {"id": "allday", "status": "confirmed", "start": {"date": "2026-12-01"}, "end": {"date": "2026-12-02"}},
            timed("old", self.soon - timedelta(days=10)),
        ]})
        result = gc.run_sync(self.db, self.connection, "access")
        self.assertEqual(result["mode"], "full")
        self.assertEqual(set(self.google_rows()), {"google:keep"})
        self.assertNotIn("syncToken", get.call_args.kwargs["params"])
        self.assertEqual(self.connection.sync_token, "tok1")
        self.assertEqual(self.connection.account_label, "me@upenn.edu")
        self.assertEqual(self.google_rows()["google:keep"].start_time, self.soon)

    @patch.object(gc.requests, "get")
    def test_incremental_sync_applies_changes_and_deletions(self, get):
        get.return_value = response(body={"nextSyncToken": "tok1", "items": [
            timed("a", self.soon), timed("b", self.soon + timedelta(hours=2))]})
        gc.run_sync(self.db, self.connection, "access")
        get.return_value = response(body={"nextSyncToken": "tok2", "items": [
            {"id": "a", "status": "cancelled"},
            timed("b", self.soon + timedelta(hours=4), summary="Moved"),
            timed("c", self.soon + timedelta(hours=6))]})
        result = gc.run_sync(self.db, self.connection, "access")
        self.assertEqual(result["mode"], "incremental")
        self.assertEqual(get.call_args.kwargs["params"]["syncToken"], "tok1")
        rows = self.google_rows()
        self.assertEqual(set(rows), {"google:b", "google:c"})
        self.assertEqual(rows["google:b"].title, "Moved")
        self.assertEqual(self.connection.sync_token, "tok2")

    @patch.object(gc.requests, "get")
    def test_expired_sync_token_falls_back_to_full_sync(self, get):
        get.return_value = response(body={"nextSyncToken": "tok1", "items": [timed("a", self.soon)]})
        gc.run_sync(self.db, self.connection, "access")
        get.side_effect = [response(410), response(body={"nextSyncToken": "tok9", "items": [timed("z", self.soon)]})]
        result = gc.run_sync(self.db, self.connection, "access")
        self.assertEqual(result["mode"], "full")
        self.assertEqual(set(self.google_rows()), {"google:z"})  # "a" vanished from Google, so it is removed

    @patch.object(gc.requests, "get")
    def test_google_error_is_reported_and_kept(self, get):
        get.return_value = response(403, {"error": {"message": "Calendar API has not been used in project 1"}})
        with self.assertRaises(HTTPException) as ctx:
            gc.run_sync(self.db, self.connection, "access")
        self.assertEqual(ctx.exception.status_code, 502)
        self.assertIn("Calendar API has not been used", self.connection.last_error)

    @patch.object(gc.requests, "post")
    def test_revoked_grant_drops_connection_and_events(self, post):
        self.db.add(CalendarCommitment(user_id=self.user.id, external_id="google:x", source="google",
                                       title="Old", start_time=self.soon, end_time=self.soon + timedelta(hours=1)))
        self.db.commit()
        post.return_value = response(400, {"error": "invalid_grant"})
        with self.assertRaises(HTTPException) as ctx:
            gc.access_token_for(self.db, gc.config(), self.connection)
        self.assertEqual(ctx.exception.status_code, 409)
        self.assertIsNone(self.db.get(GoogleCalendarConnection, self.user.id))
        self.assertEqual(self.google_rows(), {})

    def test_authorize_only_redirects_to_app_urls(self):
        url = gc.authorize("exp://192.168.1.5:8081/--/google-calendar", self.user)["authorization_url"]
        query = parse_qs(urlsplit(url).query)
        self.assertEqual(query["scope"], [gc.SCOPE])
        self.assertEqual(query["access_type"], ["offline"])
        with self.assertRaises(HTTPException):
            gc.authorize("https://evil.example/steal", self.user)
        with self.assertRaises(HTTPException):
            gc.authorize("http://localhost:8081.evil.example/", self.user)

    @patch.object(gc, "run_sync")
    @patch.object(gc.requests, "post")
    def test_callback_stores_encrypted_token_and_returns_to_app(self, post, run_sync):
        self.db.delete(self.connection)
        self.db.commit()
        app = "http://localhost:8081/google-calendar"
        state = parse_qs(urlsplit(gc.authorize(app, self.user)["authorization_url"]).query)["state"][0]
        post.return_value = response(body={"access_token": "a", "refresh_token": "r", "scope": gc.SCOPE})
        result = gc.callback(BackgroundTasks(), code="c", state=state, error=None, db=self.db)
        self.assertEqual(result.status_code, 302)
        self.assertTrue(result.headers["location"].startswith(app + "?google_calendar=connected"))
        stored = self.db.get(GoogleCalendarConnection, self.user.id)
        self.assertEqual(Fernet(KEY.encode()).decrypt(stored.refresh_token_encrypted.encode()), b"r")
        run_sync.assert_called_once()

    def test_callback_reports_denied_consent(self):
        state = parse_qs(urlsplit(gc.authorize("daymap://google-calendar", self.user)["authorization_url"]).query)["state"][0]
        result = gc.callback(BackgroundTasks(), code=None, state=state, error="access_denied", db=self.db)
        self.assertIn("google_calendar=error", result.headers["location"])


class SchemaTests(unittest.TestCase):
    def test_event_times_serialize_as_utc(self):
        event = EventResponse(id=1, title="t", description="d", location="l", category="c", created_by=1,
                              status="approved", start_time=datetime(2026, 11, 30, 17, 30),
                              end_time=datetime(2026, 11, 30, 18, 0))
        self.assertEqual(event.model_dump(mode="json")["start_time"], "2026-11-30T17:30:00+00:00")

    def test_init_db_adds_new_nullable_columns(self):
        engine = create_engine("sqlite://", poolclass=StaticPool)
        with engine.begin() as conn:
            conn.execute(text("CREATE TABLE google_calendar_connections (user_id INTEGER PRIMARY KEY, "
                              "refresh_token_encrypted TEXT NOT NULL, calendar_id VARCHAR(255) NOT NULL)"))
        init_db(engine)
        with engine.connect() as conn:
            columns = {row[1] for row in conn.execute(text("PRAGMA table_info(google_calendar_connections)"))}
        self.assertTrue({"sync_token", "last_synced_at", "full_synced_at", "account_label"} <= columns)


if __name__ == "__main__":
    unittest.main()
