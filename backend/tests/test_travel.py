"""Run with: python -m unittest discover -s tests -v (from backend/)."""
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from models import Base, Building, CalendarCommitment, Event, ScheduledEvent, User
from routers.discovery import recommendations
from routers.planning import TRAVEL_CACHE, get_schedule


class TravelTests(unittest.TestCase):
    def setUp(self):
        TRAVEL_CACHE.clear()
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)
        self.user = User(name="Test", email="test@example.org", password_hash="not-used")
        self.db.add(self.user)
        self.db.add(Building(name="Houston Hall", address="Houston", latitude=39.95, longitude=-75.19))
        self.db.add(Building(name="Levine Hall", address="Levine", latitude=39.95, longitude=-75.19))
        self.db.commit()
        self.now = datetime.now(timezone.utc).replace(microsecond=0)

    def tearDown(self):
        self.db.close()
        self.engine.dispose()
        TRAVEL_CACHE.clear()

    def event(self, title, start, end, location):
        row = Event(
            title=title, description="Test", location=location,
            start_time=start, end_time=end, category="Research",
            created_by=self.user.id, status="approved",
        )
        self.db.add(row)
        self.db.commit()
        return row

    def test_recommendations_reuse_a_successful_walk(self):
        start = self.now.replace(tzinfo=None)
        self.db.add(CalendarCommitment(
            user_id=self.user.id, title="Class", location="Houston Hall",
            start_time=start, end_time=start + timedelta(minutes=30),
        ))
        self.db.commit()
        self.event("Panel", start + timedelta(minutes=40), start + timedelta(minutes=90), "Levine Hall")
        window = (self.now, self.now + timedelta(hours=6), None, True, 100, self.user, self.db)
        with patch("routers.planning.valhalla_eta", return_value=11) as route:
            first = recommendations(*window)
            self.assertGreater(route.call_count, 0)
            route.reset_mock()
            second = recommendations(*window)
            self.assertEqual(route.call_count, 0)
        self.assertEqual(first[0]["building"], "Levine Hall")
        self.assertEqual(second[0]["spare_minutes"], first[0]["spare_minutes"])
        self.assertLess(first[0]["spare_minutes"], 0)

    def test_valhalla_sends_the_route_as_json(self):
        from routers.planning import valhalla_eta

        origin = self.db.query(Building).filter_by(name="Houston Hall").one()
        destination = self.db.query(Building).filter_by(name="Levine Hall").one()
        response = unittest.mock.Mock()
        response.json.return_value = {"trip": {"summary": {"time": 125}}}
        with patch("routers.planning.requests.post", return_value=response) as post:
            self.assertEqual(valhalla_eta(origin, destination, "walking"), 3)
        body = post.call_args.kwargs["json"]
        self.assertEqual(body["costing"], "pedestrian")
        self.assertEqual(body["locations"][0]["lat"], origin.latitude)

    def test_a_failed_walk_is_not_cached(self):
        start = self.now.replace(tzinfo=None)
        self.db.add(CalendarCommitment(
            user_id=self.user.id, title="Class", location="Houston Hall",
            start_time=start, end_time=start + timedelta(minutes=30),
        ))
        self.db.commit()
        self.event("Panel", start + timedelta(minutes=40), start + timedelta(minutes=90), "Levine Hall")
        window = (self.now, self.now + timedelta(hours=6), None, True, 100, self.user, self.db)
        with patch("routers.planning.valhalla_eta", return_value=None) as route:
            recommendations(*window)
            first_calls = route.call_count
            self.assertGreater(first_calls, 0)
            recommendations(*window)
            self.assertGreater(route.call_count, first_calls)

    def test_panel_after_coffee_chat_is_short(self):
        start = self.now.replace(tzinfo=None)
        coffee = self.event("Biotech coffee chat", start, start + timedelta(minutes=45), "Houston Hall")
        panel = self.event(
            "Biotech panel",
            start + timedelta(minutes=50),
            start + timedelta(minutes=90),
            "Levine Hall",
        )
        self.db.add(ScheduledEvent(user_id=self.user.id, event_id=coffee.id))
        self.db.add(ScheduledEvent(user_id=self.user.id, event_id=panel.id))
        self.db.commit()
        with patch("routers.planning.valhalla_eta", return_value=11):
            rows = get_schedule(self.user, self.db)
        self.assertIsNone(rows[0]["travel_from_previous"])
        self.assertLess(rows[1]["travel_from_previous"]["spare_minutes"], 0)
        self.assertEqual(rows[1]["travel_from_previous"]["minutes"], 11)
