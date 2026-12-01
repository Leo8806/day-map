"""Event attendance and opt-in networking. No private contact details are exposed."""
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy import select, func, or_
from sqlalchemy.orm import Session
from auth import get_current_user
from database import get_db
from models import User, Event, EventAttendance, PublicProfile, UserBlock, FriendRequest, ScheduledEvent

router = APIRouter(tags=['community'])

class RSVPInput(BaseModel):
    visible: bool = False
    networking: bool = False

class ProfileInput(BaseModel):
    major: str = Field(default='', max_length=120)
    graduation_year: int | None = Field(default=None, ge=2020, le=2100)
    bio: str = Field(default='', max_length=500)
    interests: str = Field(default='', max_length=500)
    discoverable: bool = False

def public_profile(db, user_id):
    user = db.get(User, user_id)
    profile = db.get(PublicProfile, user_id)
    return {'id': user.id, 'name': user.name, 'major': profile.major if profile else '',
            'graduation_year': profile.graduation_year if profile else None,
            'discoverable': bool(profile and profile.discoverable), 'bio': profile.bio if profile else '', 'interests': profile.interests if profile else ''}

def blocked(db, a, b):
    return db.scalar(select(UserBlock.id).where(or_(
        (UserBlock.blocker_id == a) & (UserBlock.blocked_id == b),
        (UserBlock.blocker_id == b) & (UserBlock.blocked_id == a)))) is not None

@router.put('/users/me/public-profile')
def update_profile(payload: ProfileInput, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    profile = db.get(PublicProfile, user.id)
    if not profile:
        profile = PublicProfile(user_id=user.id)
        db.add(profile)
    for field, value in payload.model_dump().items():
        setattr(profile, field, value)
    if not profile.discoverable:
        hide_attendance(db, user.id)
    db.commit()
    return {**public_profile(db, user.id), 'discoverable': profile.discoverable}

@router.get('/users/{user_id}/public-profile')
def get_profile(user_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    target = db.get(User, user_id)
    if not target or blocked(db, user.id, user_id):
        raise HTTPException(404, 'Profile not available')
    profile = db.get(PublicProfile, user_id)
    if user.id != user_id and not are_friends(db, user.id, user_id) and (not profile or not profile.discoverable):
        raise HTTPException(404, 'Profile not available')
    return public_profile(db, user_id)

@router.put('/events/{event_id}/rsvp')
def rsvp(event_id: int, payload: RSVPInput, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    event = db.get(Event, event_id)
    if not event or event.status != 'approved':
        raise HTTPException(404, 'Event not found')
    if payload.networking and not payload.visible:
        raise HTTPException(422, 'Networking requires visible attendance')
    if payload.networking:
        profile = db.get(PublicProfile, user.id)
        if not profile or not profile.discoverable:
            raise HTTPException(422, 'Enable public profile discovery before networking')
    record = db.scalar(select(EventAttendance).where(EventAttendance.event_id == event_id, EventAttendance.user_id == user.id))
    if not record:
        record = EventAttendance(event_id=event_id, user_id=user.id)
        db.add(record)
    record.visible = payload.visible
    record.networking = payload.networking
    db.commit()
    return {'event_id': event_id, 'going': True, 'visible': record.visible, 'networking': record.networking}

@router.delete('/events/{event_id}/rsvp')
def cancel_rsvp(event_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    record = db.scalar(select(EventAttendance).where(EventAttendance.event_id == event_id, EventAttendance.user_id == user.id))
    if not record:
        raise HTTPException(404, 'RSVP not found')
    db.delete(record)
    db.commit()
    return {'going': False}

@router.get('/events/{event_id}/attendees')
def attendees(event_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    event = db.get(Event, event_id)
    if not event or event.status != 'approved':
        raise HTTPException(404, 'Event not found')
    scheduled = set(db.scalars(select(ScheduledEvent.user_id).where(ScheduledEvent.event_id == event_id)))
    ids = scheduled
    people = [public_profile(db, uid) for uid in sorted(ids) if uid != user.id and db.get(User, uid)
              and are_friends(db, user.id, uid) and not blocked(db, user.id, uid)
              ]
    speaker = None
    if event.speaker_id and db.get(User, event.speaker_id) and not blocked(db, user.id, event.speaker_id):
        speaker = {'id': event.speaker_id, 'name': db.get(User, event.speaker_id).name,
                   'can_message': bool(event.speaker_messages)}
    return {'event_id': event_id, 'going_count': len(ids), 'visible_attendees': people, 'speaker': speaker, 'registration_url': event.registration_url}

class SpeakerPreference(BaseModel):
    enabled: bool

@router.patch('/events/{event_id}/speaker-messaging')
def speaker_preference(event_id: int, body: SpeakerPreference, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    event = db.get(Event, event_id)
    if not event or event.speaker_id != user.id:
        raise HTTPException(404, 'Speaker event not found')
    event.speaker_messages = body.enabled
    db.commit()
    return {'enabled': body.enabled}

@router.get('/events/{event_id}/networking')
def networking(event_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    event = db.get(Event, event_id)
    if not event or event.status != 'approved':
        raise HTTPException(404, 'Event not found')
    own = db.scalar(select(EventAttendance).where(EventAttendance.event_id == event_id, EventAttendance.user_id == user.id))
    if not own or not own.networking or not (db.get(PublicProfile, user.id) and db.get(PublicProfile, user.id).discoverable):
        raise HTTPException(403, 'Opt in to event networking to see other participants')
    records = db.scalars(select(EventAttendance).where(EventAttendance.event_id == event_id, EventAttendance.networking.is_(True), EventAttendance.visible.is_(True))).all()
    return {'attendees': [public_profile(db, r.user_id) for r in records if r.user_id != user.id and
                          not blocked(db, user.id, r.user_id) and
                          (db.get(PublicProfile, r.user_id) and db.get(PublicProfile, r.user_id).discoverable)]}

@router.post('/users/{user_id}/block')
def block_user(user_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user_id == user.id or not db.get(User, user_id):
        raise HTTPException(400, 'Invalid user')
    if not db.scalar(select(UserBlock).where(UserBlock.blocker_id == user.id, UserBlock.blocked_id == user_id)):
        db.add(UserBlock(blocker_id=user.id, blocked_id=user_id))
        db.commit()
    return {'blocked': True}

@router.delete('/users/{user_id}/block')
def unblock_user(user_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    record = db.scalar(select(UserBlock).where(UserBlock.blocker_id == user.id, UserBlock.blocked_id == user_id))
    if record:
        db.delete(record)
        db.commit()
    return {'blocked': False}


def are_friends(db, a, b):
    return db.scalar(select(FriendRequest.id).where(FriendRequest.status == 'accepted', or_(
        (FriendRequest.sender_id == a) & (FriendRequest.receiver_id == b),
        (FriendRequest.sender_id == b) & (FriendRequest.receiver_id == a))).limit(1)) is not None


def hide_attendance(db, uid):
    for row in db.scalars(select(EventAttendance).where(EventAttendance.user_id == uid)):
        row.visible = False
        row.networking = False

class PrivacyInput(BaseModel):
    discoverable: bool

@router.patch('/users/me/privacy')
def privacy(body: PrivacyInput, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    profile = db.get(PublicProfile, user.id)
    if profile is None:
        profile = PublicProfile(user_id=user.id)
        db.add(profile)
    profile.discoverable = body.discoverable
    if not body.discoverable:
        hide_attendance(db, user.id)
    db.commit()
    return public_profile(db, user.id)

@router.get('/social/people')
def people(q: str = Query('', max_length=100), user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(User).join(PublicProfile, PublicProfile.user_id == User.id).where(
        PublicProfile.discoverable.is_(True), User.id != user.id, User.name.ilike('%' + q + '%')).limit(100)).all()
    return [public_profile(db, x.id) for x in rows if not blocked(db, user.id, x.id)]

@router.get('/social/relationships')
def relationships(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(FriendRequest).where(or_(FriendRequest.sender_id == user.id, FriendRequest.receiver_id == user.id))).all()
    return [{'id': r.id, 'status': r.status, 'incoming': r.receiver_id == user.id,
             'person': {'id': other, 'name': db.get(User, other).name}}
            for r in rows if r.status in ('pending', 'accepted')
            for other in [r.receiver_id if r.sender_id == user.id else r.sender_id]
            if not blocked(db, user.id, other)]

@router.delete('/friends/{other_id}')
def remove_friend(other_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    for row in db.scalars(select(FriendRequest).where(or_(
        (FriendRequest.sender_id == user.id) & (FriendRequest.receiver_id == other_id),
        (FriendRequest.sender_id == other_id) & (FriendRequest.receiver_id == user.id)))):
        db.delete(row)
    db.commit()
    return {'removed': True}

@router.get('/events/{event_id}/my-rsvp')
def my_rsvp(event_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    row = db.scalar(select(EventAttendance).where(EventAttendance.event_id == event_id, EventAttendance.user_id == user.id))
    return {'going': row is not None, 'visible': bool(row and row.visible), 'networking': bool(row and row.networking)}
