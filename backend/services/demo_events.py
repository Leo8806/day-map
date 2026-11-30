"""Today's sample campus events, refreshed in place so saved days keep their rows."""
import os
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from models import Event, User

CAMPUS_TZ = ZoneInfo("America/New_York")

# Offsets are minutes from the demo anchor. Locations use full building names.
SEED_EVENTS = (
    ("Biotech coffee chat", "Meet students and researchers in biotech.", "Houston Hall · 2nd floor", 0, 45, "Career"),
    ("Research drop-in", "Drop in to talk with lab groups.", "Huntsman Hall · 2nd floor", 0, 30, "Research"),
    ("Grad info session", "Hear from current students about programs and labs.", "Houston Hall · 2nd floor", 35, 80, "Academic"),
    ("Bioeng lab tour", "A short tour of the bioengineering lab.", "Towne Building · 2nd floor", 50, 80, "Research"),
    ("Biotech panel", "A panel that runs into the next commitment.", "Levine Hall", 50, 90, "Research"),
    ("Student reading group", "A reading group in the library.", "Van Pelt Library · 1st floor", 60, 120, "Academic"),
    ("Econ open house", "An open house for economics students.", "Houston Hall · 1st floor", 70, 120, "Social"),
)


def demo_anchor(now: datetime) -> datetime:
    """Philadelphia wall time the sample day is built around."""
    if now.tzinfo is None:
        now = now.replace(tzinfo=CAMPUS_TZ)
    else:
        now = now.astimezone(CAMPUS_TZ)
    pinned = os.getenv("DAYMAP_DEMO_ANCHOR")
    if pinned:
        hour_text, minute_text = pinned.split(":")
        return now.replace(hour=int(hour_text), minute=int(minute_text), second=0, microsecond=0)
    at_twelve_thirty = now.replace(hour=12, minute=30, second=0, microsecond=0)
    if at_twelve_thirty - now >= timedelta(minutes=45):
        return at_twelve_thirty
    trimmed = now.replace(second=0, microsecond=0)
    minutes_past_quarter = trimmed.minute % 15
    step = 15 if minutes_past_quarter == 0 else 15 - minutes_past_quarter
    return trimmed + timedelta(minutes=step + 30)


def upsert_seed_events(db: Session, user: User, now: datetime) -> None:
    """Create the sample events, or move the existing ones onto `now`'s day."""
    anchor = demo_anchor(now)
    for title, description, location, start_offset, end_offset, category in SEED_EVENTS:
        start = (anchor + timedelta(minutes=start_offset)).astimezone(ZoneInfo("UTC")).replace(tzinfo=None)
        end = (anchor + timedelta(minutes=end_offset)).astimezone(ZoneInfo("UTC")).replace(tzinfo=None)
        existing = db.query(Event).filter(Event.source == "seed", Event.title == title).one_or_none()
        if existing is None:
            db.add(
                Event(
                    title=title,
                    description=description,
                    location=location,
                    start_time=start,
                    end_time=end,
                    category=category,
                    created_by=user.id,
                    status="approved",
                    source="seed",
                )
            )
        else:
            existing.description = description
            existing.location = location
            existing.start_time = start
            existing.end_time = end
            existing.category = category
            existing.status = "approved"
    db.commit()
