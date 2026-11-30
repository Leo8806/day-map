"""Today's campus events and the buildings they use. Refreshed in place so a saved day keeps its rows."""
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from models import Building, Event, User

CAMPUS_TZ = ZoneInfo("America/New_York")

# Points are campus locations so a walk between buildings can be calculated.
CAMPUS_BUILDINGS = (
    ("Houston Hall", "3417 Spruce Street, Philadelphia, PA 19104", 39.95086, -75.19326),
    ("Huntsman Hall", "3730 Walnut Street, Philadelphia, PA 19104", 39.95291, -75.19827),
    ("Towne Building", "220 South 33rd Street, Philadelphia, PA 19104", 39.95234, -75.19058),
    ("Van Pelt Library", "3420 Walnut Street, Philadelphia, PA 19104", 39.95258, -75.19349),
    ("Levine Hall", "3330 Walnut Street, Philadelphia, PA 19104", 39.95218, -75.19022),
)

# Offsets are minutes after 9:00 AM Philadelphia time. Locations use full building names.
# The day is arranged so a schedule can hit each case: a real overlap, a comfortable
# gap, a short walk, and a gap that is too small once the walk and buffer are counted.
SEED_EVENTS = (
    ("Biotech coffee chat", "Meet students and researchers in biotech.", "Houston Hall · 2nd floor", 0, 45, "Career"),
    ("Grad info session", "Hear from current students about programs and labs.", "Houston Hall · 2nd floor", 30, 75, "Academic"),
    ("Research drop-in", "Drop in to talk with lab groups.", "Huntsman Hall · 2nd floor", 120, 160, "Research"),
    ("Econ open house", "An open house for economics students.", "Houston Hall · 1st floor", 145, 190, "Social"),
    ("Bioeng lab tour", "A short tour of the bioengineering lab.", "Towne Building · 2nd floor", 300, 340, "Research"),
    ("Biotech panel", "A panel with researchers from nearby labs.", "Levine Hall", 346, 385, "Research"),
    ("Student reading group", "A reading group in the library.", "Van Pelt Library · 1st floor", 391, 435, "Academic"),
)


def campus_morning(now: datetime) -> datetime:
    """9:00 AM Philadelphia time on the same calendar day as `now`."""
    if now.tzinfo is None:
        now = now.replace(tzinfo=CAMPUS_TZ)
    else:
        now = now.astimezone(CAMPUS_TZ)
    return now.replace(hour=9, minute=0, second=0, microsecond=0)


def ensure_campus_buildings(db: Session) -> None:
    """Insert the buildings the campus events use. Leave an existing row alone."""
    for name, address, latitude, longitude in CAMPUS_BUILDINGS:
        existing = db.query(Building).filter(Building.name == name).one_or_none()
        if existing is None:
            db.add(Building(name=name, address=address, latitude=latitude, longitude=longitude))
    db.commit()


def upsert_seed_events(db: Session, user: User, now: datetime) -> None:
    """Create the campus events, or move the existing ones onto `now`'s day."""
    anchor = campus_morning(now)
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
