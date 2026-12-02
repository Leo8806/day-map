import os
from contextlib import asynccontextmanager
from datetime import datetime, timezone

from fastapi import FastAPI, Depends, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from database import get_db, init_db, SessionLocal
from models import User, Event, SavedEvent, ScheduledEvent, CalendarCommitment, Building, TravelPreference, FriendRequest, GoogleCalendarConnection
from schemas import (
    UserCreate,
    UserLogin,
    UserResponse,
    UserUpdate,
    TokenResponse,
    EventCreate,
    EventResponse,
)
from auth import (
    create_access_token,
    get_current_user,
    get_current_admin,
)
from services.demo_events import CAMPUS_TZ, ensure_campus_buildings, upsert_seed_events
from services.scheduler import start_scheduler, stop_scheduler

from pwdlib import PasswordHash


# --------------------------------------------------
# Database Setup
# --------------------------------------------------

init_db()

password_hash = PasswordHash.recommended()

CATALOG_EMAIL = "catalog@daymap.app"


def to_utc_naive(dt: datetime) -> datetime:
    return dt.astimezone(timezone.utc).replace(tzinfo=None)


def load_campus_catalog() -> None:
    """Keep today's events and their buildings in the database. Nobody's day is filled in."""
    db = SessionLocal()
    try:
        ensure_campus_buildings(db)
        owner = db.query(User).filter(User.email == CATALOG_EMAIL).first()
        if owner is None:
            owner = User(
                name="Day Map",
                email=CATALOG_EMAIL,
                password_hash=password_hash.hash(os.urandom(32).hex()),
                is_admin=False,
            )
            db.add(owner)
            db.commit()
            db.refresh(owner)
        upsert_seed_events(db, owner, datetime.now(CAMPUS_TZ))
    finally:
        db.close()


load_campus_catalog()


# --------------------------------------------------
# Scheduler
# --------------------------------------------------

@asynccontextmanager
async def lifespan(app: FastAPI):
    if os.getenv("DAYMAP_ENABLE_SCHEDULER") == "1":
        start_scheduler()

    yield

    if os.getenv("DAYMAP_ENABLE_SCHEDULER") == "1":
        stop_scheduler()


# --------------------------------------------------
# FastAPI Application
# --------------------------------------------------

app = FastAPI(
    title="Day Map API",
    description="Backend API for the Day Map campus event planner",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in os.getenv("DAYMAP_CORS_ORIGINS", "http://localhost:8081,http://localhost:19006").split(",") if origin.strip()],
    allow_methods=["*"],
    allow_headers=["*"],
)


# --------------------------------------------------
# Helpers
# --------------------------------------------------

# --------------------------------------------------
# Health
# --------------------------------------------------

@app.get("/")
def root():
    return {"message": "Welcome to Day Map API"}


@app.get("/health")
def health():
    return {"status": "ok"}


# --------------------------------------------------
# Authentication
# --------------------------------------------------

@app.post(
    "/auth/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
)
def register(
    user_data: UserCreate,
    db: Session = Depends(get_db),
):
    existing_user = db.scalar(
        select(User).where(User.email == user_data.email)
    )

    if existing_user:
        raise HTTPException(
            status_code=400,
            detail="Email already registered",
        )

    user = User(
        name=user_data.name,
        email=user_data.email,
        password_hash=password_hash.hash(user_data.password),
        is_admin=False,
    )

    db.add(user)
    db.commit()
    db.refresh(user)

    return user


@app.post("/auth/login", response_model=TokenResponse)
def login(
    credentials: UserLogin,
    db: Session = Depends(get_db),
):
    user = db.scalar(
        select(User).where(User.email == credentials.email)
    )

    if not user or not password_hash.verify(
        credentials.password,
        user.password_hash,
    ):
        raise HTTPException(
            status_code=401,
            detail="Invalid email or password",
        )

    token = create_access_token(user.id)

    return {
        "access_token": token,
        "token_type": "bearer",
    }


# --------------------------------------------------
# User Profile
# --------------------------------------------------

@app.get("/users/me", response_model=UserResponse)
def get_my_profile(
    current_user: User = Depends(get_current_user),
):
    return current_user


@app.patch("/users/me", response_model=UserResponse)
def update_my_profile(
    updates: UserUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    update_data = updates.model_dump(exclude_unset=True)

    for field, value in update_data.items():
        setattr(current_user, field, value)

    db.commit()
    db.refresh(current_user)

    return current_user


# --------------------------------------------------
# Create Event
# --------------------------------------------------

@app.post(
    "/events",
    response_model=EventResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_event(
    event_data: EventCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    events = []
    for start, end in event_data.occurrences():
        event = Event(
            title=event_data.title,
            description=event_data.description,
            location=event_data.location,
            start_time=to_utc_naive(start),
            end_time=to_utc_naive(end),
            category=event_data.category,
            created_by=current_user.id,
            speaker_id=current_user.id if event_data.speaker_messages else None,
            speaker_messages=event_data.speaker_messages,
            registration_url=event_data.registration_url,
            # Admins are the moderators, so their own events skip the approval queue.
            status="approved" if current_user.is_admin else "pending",
        )
    
        events.append(event)
    db.add_all(events)
    db.commit()
    event = events[0]
    db.refresh(event)

    return event


# --------------------------------------------------
# Get Approved Events + Search
# --------------------------------------------------



@app.get("/events", response_model=list[EventResponse])
def get_events(
    search: str | None = Query(default=None),
    category: str | None = Query(default=None),
    start_date: datetime | None = Query(default=None),
    end_date: datetime | None = Query(default=None),
    upcoming: bool = Query(
        default=False,
        description="Only show events that have not ended",
    ),
    db: Session = Depends(get_db),
):

    query = db.query(Event).filter(
        Event.status == "approved"
    )

    # Search by keyword
    if search and search.strip():
        search_term = f"%{search.strip()}%"

        query = query.filter(
            or_(
                Event.title.ilike(search_term),
                Event.description.ilike(search_term),
                Event.location.ilike(search_term),
            )
        )

    # Filter by category
    if category and category.strip():
        query = query.filter(
            Event.category.ilike(category.strip())
        )

    # Events starting on or after this date/time
    if start_date:
        if start_date.tzinfo is None:
            raise HTTPException(
                status_code=422,
                detail="start_date must include a timezone",
            )
        query = query.filter(
            Event.start_time >= to_utc_naive(start_date)
        )

    # Events starting before this date/time
    if end_date:
        if end_date.tzinfo is None:
            raise HTTPException(
                status_code=422,
                detail="end_date must include a timezone",
            )
        query = query.filter(
            Event.start_time < to_utc_naive(end_date)
        )

    # Only show events that have not ended
    if upcoming:
        now = datetime.now(timezone.utc).replace(tzinfo=None)

        query = query.filter(
            Event.end_time > now
        )

    return query.order_by(Event.start_time.asc()).all()

# --------------------------------------------------
# Admin: Pending Events
# --------------------------------------------------

@app.get(
    "/admin/events/pending",
    response_model=list[EventResponse],
)
def get_pending_events(
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    return db.scalars(
        select(Event)
        .where(Event.status == "pending")
        .order_by(Event.start_time.asc())
    ).all()


# --------------------------------------------------
# Admin: Approve Event
# --------------------------------------------------

@app.patch(
    "/admin/events/{event_id}/approve",
    response_model=EventResponse,
)
def approve_event(
    event_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    event = db.get(Event, event_id)

    if not event:
        raise HTTPException(
            status_code=404,
            detail="Event not found",
        )

    event.status = "approved"

    db.commit()
    db.refresh(event)

    return event


# --------------------------------------------------
# Admin: Reject Event
# --------------------------------------------------

@app.patch(
    "/admin/events/{event_id}/reject",
    response_model=EventResponse,
)
def reject_event(
    event_id: int,
    current_admin: User = Depends(get_current_admin),
    db: Session = Depends(get_db),
):
    event = db.get(Event, event_id)

    if not event:
        raise HTTPException(
            status_code=404,
            detail="Event not found",
        )

    event.status = "rejected"

    db.commit()
    db.refresh(event)

    return event


# --------------------------------------------------
# Save Event
# --------------------------------------------------

@app.post(
    "/users/me/saved-events/{event_id}",
    status_code=status.HTTP_201_CREATED,
)
def save_event(
    event_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    event = db.get(Event, event_id)

    if not event or event.status != "approved":
        raise HTTPException(
            status_code=404,
            detail="Event not found",
        )

    existing = db.scalar(
        select(SavedEvent).where(
            SavedEvent.user_id == current_user.id,
            SavedEvent.event_id == event_id,
        )
    )

    if existing:
        raise HTTPException(
            status_code=409,
            detail="Event already saved",
        )

    saved_event = SavedEvent(
        user_id=current_user.id,
        event_id=event_id,
    )

    db.add(saved_event)
    db.commit()

    return {"message": "Event saved successfully"}


# --------------------------------------------------
# Get My Submitted Events
# --------------------------------------------------

@app.get(
    "/users/me/events",
    response_model=list[EventResponse],
)
def get_my_events(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Events this user submitted, in every status, so organizers can see what is still pending."""
    return db.scalars(
        select(Event)
        .where(Event.created_by == current_user.id)
        .order_by(Event.start_time.desc())
    ).all()


# --------------------------------------------------
# Get Saved Events
# --------------------------------------------------

@app.get(
    "/users/me/saved-events",
    response_model=list[EventResponse],
)
def get_saved_events(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    query = (
        select(Event)
        .join(SavedEvent, SavedEvent.event_id == Event.id)
        .where(
            SavedEvent.user_id == current_user.id,
            Event.status == "approved",
        )
        .order_by(Event.start_time.asc())
    )

    return db.scalars(query).all()


# --------------------------------------------------
# Remove Saved Event
# --------------------------------------------------

@app.delete("/users/me/saved-events/{event_id}")
def remove_saved_event(
    event_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    saved_event = db.scalar(
        select(SavedEvent).where(
            SavedEvent.user_id == current_user.id,
            SavedEvent.event_id == event_id,
        )
    )

    if not saved_event:
        raise HTTPException(
            status_code=404,
            detail="Saved event not found",
        )

    db.delete(saved_event)
    db.commit()

    return {"message": "Event removed successfully"}


# Extended schedule, routing, profile and friends APIs
from routers.planning import router as planning_router
app.include_router(planning_router)
from routers.google_calendar import router as google_calendar_router
app.include_router(google_calendar_router)

from routers.community import router as community_router
app.include_router(community_router)
from routers.calendar_files import router as calendar_files_router
app.include_router(calendar_files_router)

from routers.messaging import router as messaging_router
app.include_router(messaging_router)

from routers.discovery import router as discovery_router
app.include_router(discovery_router)
