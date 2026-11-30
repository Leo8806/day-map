"""Run with: python -m unittest discover -s tests -v (from backend/)."""
import unittest
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from models import Base, Building, Event, ScheduledEvent, User
from routers.planning import find_building
from services.demo_events import CAMPUS_BUILDINGS, CAMPUS_TZ, ensure_campus_buildings, upsert_seed_events


class BuildingMatchTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)
        for name in (
            "Houston Hall",
            "Huntsman Hall",
            "Towne Building",
            "Levine Hall",
            "Van Pelt Library",
            "David Rittenhouse Laboratory",
        ):
            self.db.add(Building(name=name, address=name, latitude=39.95, longitude=-75.19))
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def assert_building(self, location, name):
        match = find_building(self.db, location)
        self.assertIsNotNone(match)
        self.assertEqual(match.name, name)

    def test_short_names_resolve_to_campus_buildings(self):
        self.assert_building("Houston Hall · 2nd floor", "Houston Hall")
        self.assert_building("Huntsman · 2nd floor", "Huntsman Hall")
        self.assert_building("JMHH G06", "Huntsman Hall")
        self.assert_building("Towne 100", "Towne Building")
        self.assert_building("Levine", "Levine Hall")
        self.assert_building("Van Pelt · 1st floor", "Van Pelt Library")

    def test_hall_alone_matches_nothing(self):
        self.assertIsNone(find_building(self.db, "Hall"))

    def test_existing_aliases_still_match(self):
        self.assert_building("talk at DRL", "David Rittenhouse Laboratory")


class DemoSeedTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)
        self.user = User(name="Demo", email="demo@daymap.app", password_hash="not-used", is_admin=True)
        self.db.add(self.user)
        self.db.commit()

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_a_later_day_moves_events_and_keeps_the_schedule(self):
        morning = datetime(2026, 11, 30, 9, 0, tzinfo=CAMPUS_TZ)
        upsert_seed_events(self.db, self.user, morning)
        coffee = self.db.query(Event).filter(Event.title == "Biotech coffee chat").one()
        self.db.add(ScheduledEvent(user_id=self.user.id, event_id=coffee.id))
        self.db.commit()
        event_id = coffee.id

        upsert_seed_events(self.db, self.user, morning + timedelta(days=3))
        self.db.refresh(coffee)
        scheduled = self.db.query(ScheduledEvent).filter_by(user_id=self.user.id, event_id=event_id).one()
        local_start = coffee.start_time.replace(tzinfo=ZoneInfo("UTC")).astimezone(CAMPUS_TZ)

        self.assertEqual(scheduled.event_id, event_id)
        self.assertEqual(local_start.date(), datetime(2026, 12, 3).date())
        self.assertEqual((local_start.hour, local_start.minute), (9, 0))
        self.assertEqual(coffee.location, "Houston Hall · 2nd floor")
        self.assertEqual(self.db.query(Event).filter(Event.source == "seed").count(), 7)
        panel = self.db.query(Event).filter(Event.title == "Biotech panel").one()
        self.assertEqual(panel.location, "Levine Hall")


class CampusBuildingTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
        Base.metadata.create_all(self.engine)
        self.db = Session(self.engine)

    def tearDown(self):
        self.db.close()
        self.engine.dispose()

    def test_event_buildings_are_inserted_once(self):
        ensure_campus_buildings(self.db)
        ensure_campus_buildings(self.db)
        names = {row.name for row in self.db.query(Building).all()}
        self.assertEqual(names, {name for name, _address, _lat, _lon in CAMPUS_BUILDINGS})
        self.assertEqual(self.db.query(Building).count(), len(CAMPUS_BUILDINGS))
