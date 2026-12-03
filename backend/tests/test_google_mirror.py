"""Copying Day Map items into Google Calendar. Google is mocked; no network."""
import os
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock, patch

from cryptography.fernet import Fernet
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import google_mirror as gm
from models import Base, CalendarCommitment, Event, GoogleCalendarConnection, ScheduledEvent, User
from routers import google_calendar as gc

KEY = Fernet.generate_key().decode()
ENV = {"GOOGLE_CLIENT_ID": "client", "GOOGLE_CLIENT_SECRET": "secret",
       "GOOGLE_REDIRECT_URI": "http://localhost:8000/google-calendar/callback",
       "DAYMAP_SECRET_KEY": "test-secret-that-is-long-enough-for-hs256-ok", "GOOGLE_TOKEN_ENCRYPTION_KEY": KEY}


def response(status=200, body=None):
    r = MagicMock()
    r.status_code, r.ok = status, 200 <= status < 300
    r.json.return_value = body or {}
    return r


@patch.dict(os.environ, ENV)
@patch.object(gm.gc, "access_token_for", return_value="access")
class GoogleMirrorTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.Session = sessionmaker(bind=self.engine)
        self.db = self.Session()
        self.soon = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0) + timedelta(hours=3)
        user = User(name="Test", email="t@example.org", password_hash="x")
        self.db.add(user)
        self.db.commit()
        self.user_id = user.id
        self.connection = GoogleCalendarConnection(
            user_id=user.id, refresh_token_encrypted="x", scopes=gc.SCOPE)
        event = Event(title="Biotech panel", description="Talk", location="Levine Hall", category="Career",
                      start_time=self.soon, end_time=self.soon + timedelta(hours=1), created_by=user.id,
                      status="approved")
        self.db.add_all([self.connection, event])
        self.db.commit()
        self.scheduled = ScheduledEvent(user_id=user.id, event_id=event.id)
        self.commitment = CalendarCommitment(user_id=user.id, title="Gym", location="Pottruck", source="manual",
                                             start_time=self.soon + timedelta(hours=2),
                                             end_time=self.soon + timedelta(hours=3))
        self.db.add_all([self.scheduled, self.commitment])
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def reload(self, row):
        self.db.expire_all()
        return self.db.get(type(row), row.id)

    @patch.object(gm.requests, "request")
    def test_reconcile_copies_events_and_commitments_once(self, request, _token):
        request.side_effect = [response(body={"id": "g1"}), response(body={"id": "g2"})]
        self.assertEqual(gm.reconcile(self.user_id, self.Session), 2)
        self.assertEqual(self.reload(self.scheduled).google_event_id, "g1")
        self.assertEqual(self.reload(self.commitment).google_event_id, "g2")
        first = request.call_args_list[0]
        self.assertEqual(first.args[0], "POST")
        self.assertEqual(first.kwargs["json"]["summary"], "Biotech panel")
        self.assertEqual(first.kwargs["json"]["extendedProperties"]["private"]["daymapSource"], "event")
        self.assertTrue(first.kwargs["json"]["start"]["dateTime"].endswith("Z"))
        # Nothing left to copy, so a second run does not call Google.
        self.assertEqual(gm.reconcile(self.user_id, self.Session), 0)
        self.assertEqual(request.call_count, 2)

    @patch.object(gm.requests, "request")
    def test_copies_items_from_earlier_today_but_not_yesterday(self, request, _token):
        now = datetime.now(timezone.utc).replace(tzinfo=None, microsecond=0)
        midnight = (datetime.now(gm.CAMPUS_TZ).replace(hour=0, minute=0, second=0, microsecond=0)
                    .astimezone(timezone.utc).replace(tzinfo=None))
        if now - midnight < timedelta(minutes=3):
            self.skipTest("Too close to midnight in Philadelphia for an 'earlier today' item")
        self.db.delete(self.scheduled)
        self.commitment.start_time, self.commitment.end_time = now - timedelta(minutes=2), now - timedelta(minutes=1)
        self.db.add(CalendarCommitment(user_id=self.user_id, title="Yesterday", source="manual",
                                       start_time=midnight - timedelta(hours=2),
                                       end_time=midnight - timedelta(hours=1)))
        self.db.commit()
        request.return_value = response(body={"id": "g-today"})
        self.assertEqual(gm.reconcile(self.user_id, self.Session), 1)
        self.assertEqual(request.call_args.kwargs["json"]["summary"], "Gym")

    @patch.object(gm.requests, "request")
    def test_read_only_connection_copies_nothing(self, request, _token):
        self.connection.scopes = gc.READONLY_SCOPE
        self.db.commit()
        self.assertEqual(gm.reconcile(self.user_id, self.Session), 0)
        request.assert_not_called()

    @patch.object(gm.requests, "request")
    def test_missing_scope_asks_user_to_reconnect(self, request, _token):
        request.return_value = response(403, {"error": {"message": "Request had insufficient authentication scopes."}})
        gm.reconcile(self.user_id, self.Session)
        self.db.expire_all()
        connection = self.db.get(GoogleCalendarConnection, self.user_id)
        self.assertFalse(gc.can_write(connection))
        self.assertIn("Reconnect", connection.last_error)
        self.assertIsNone(self.reload(self.scheduled).google_event_id)

    @patch.object(gm.requests, "request")
    def test_failed_copy_is_retried_later(self, request, _token):
        request.side_effect = [response(500, {"error": {"message": "Backend Error"}})]
        self.assertEqual(gm.reconcile(self.user_id, self.Session), 0)
        request.side_effect = [response(body={"id": "g1"}), response(body={"id": "g2"})]
        self.assertEqual(gm.reconcile(self.user_id, self.Session), 2)

    @patch.object(gm.requests, "request")
    def test_delete_and_update_follow_day_map(self, request, _token):
        request.return_value = response(204)
        gm.delete_remote(self.user_id, ["g1", None], self.Session)
        self.assertEqual(request.call_args.args[0], "DELETE")
        self.assertTrue(request.call_args.args[1].endswith("/events/g1"))

        self.commitment.google_event_id = "g2"
        self.db.commit()
        request.return_value = response(200, {"id": "g2"})
        gm.update_remote(self.user_id, self.commitment.id, self.Session)
        patch_call = [c for c in request.call_args_list if c.args[0] == "PATCH"][0]
        self.assertEqual(patch_call.kwargs["json"]["summary"], "Gym")

    @patch.object(gm.requests, "request")
    def test_update_recreates_copy_deleted_in_google(self, request, _token):
        self.commitment.google_event_id = "gone"
        self.scheduled.google_event_id = "g1"
        self.db.commit()
        request.side_effect = [response(404), response(body={"id": "fresh"})]
        gm.update_remote(self.user_id, self.commitment.id, self.Session)
        self.assertEqual(self.reload(self.commitment).google_event_id, "fresh")

    def test_import_skips_day_map_copies(self, _token):
        item = {"id": "x", "status": "confirmed", "summary": "Biotech panel",
                "start": {"dateTime": self.soon.replace(tzinfo=timezone.utc).isoformat()},
                "end": {"dateTime": (self.soon + timedelta(hours=1)).replace(tzinfo=timezone.utc).isoformat()},
                "extendedProperties": {"private": {"daymapSource": "event"}}}
        self.assertIsNone(gc.to_commitment(item, gc.utc_now()))
        del item["extendedProperties"]
        self.assertIsNotNone(gc.to_commitment(item, gc.utc_now()))

    def test_disconnect_forgets_copies(self, _token):
        self.scheduled.google_event_id = "g1"
        self.db.commit()
        gc.drop_connection(self.db, self.user_id)
        self.assertIsNone(self.reload(self.scheduled).google_event_id)
        self.assertIsNone(self.db.get(GoogleCalendarConnection, self.user_id))


if __name__ == "__main__":
    unittest.main()
