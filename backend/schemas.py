from datetime import datetime, timezone, date, timedelta
from zoneinfo import ZoneInfo
from typing import Literal

from pydantic import (
    BaseModel,
    EmailStr,
    Field,
    ConfigDict,
    field_serializer,
    model_validator,
)


# --------------------------------------------------
# User Registration
# --------------------------------------------------

class UserCreate(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    email: EmailStr
    password: str = Field(min_length=8)


# --------------------------------------------------
# User Authentication
# --------------------------------------------------

class UserLogin(BaseModel):
    email: EmailStr
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"


# --------------------------------------------------
# User Profiles
# --------------------------------------------------

class UserResponse(BaseModel):
    id: int
    name: str
    email: EmailStr
    is_admin: bool
    interests: str

    model_config = ConfigDict(from_attributes=True)


class UserUpdate(BaseModel):
    name: str | None = Field(
        default=None,
        min_length=1,
        max_length=100
    )

    interests: str | None = Field(
        default=None,
        max_length=500
    )


# --------------------------------------------------
# Event Creation
# --------------------------------------------------

class RepeatInput(BaseModel):
    repeat: Literal['never', 'daily', 'weekly', 'weekdays', 'custom'] = 'never'
    repeat_until: date | None = None
    repeat_days: list[int] = Field(default_factory=list)

    def occurrences(self):
        zone = ZoneInfo('America/New_York')
        start = self.start_time.astimezone(zone)
        end = self.end_time.astimezone(zone)
        if self.repeat == 'never':
            return [(start, end)]
        if self.repeat_until is None or not 0 <= (self.repeat_until - start.date()).days <= 366:
            raise ValueError('Choose an end date within one year of the start')
        if self.repeat == 'custom' and (not self.repeat_days or any(d not in range(7) for d in self.repeat_days)):
            raise ValueError('Choose valid repeat days')
        result = []
        for n in range((self.repeat_until - start.date()).days + 1):
            a = start + timedelta(days=n)
            if self.repeat == 'daily' or self.repeat == 'weekly' and n % 7 == 0 or self.repeat == 'weekdays' and a.weekday() < 5 or self.repeat == 'custom' and a.weekday() in self.repeat_days:
                result.append((a, end + timedelta(days=n)))
        if not result:
            raise ValueError('No occurrences in the selected date range')
        return result

    @model_validator(mode='after')
    def validate_repeat(self):
        if self.start_time.tzinfo and self.end_time.tzinfo:
            self.occurrences()
        return self


class EventCreate(RepeatInput):
    speaker_messages: bool = False
    registration_url: str | None = Field(default=None, max_length=500, pattern=r"^https?://[^\s]+$")
    title: str = Field(min_length=1, max_length=200)
    description: str = Field(min_length=1)
    location: str = Field(min_length=1, max_length=200)
    start_time: datetime
    end_time: datetime
    category: str = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def validate_times(self):
        if (
            self.start_time.tzinfo is None
            or self.end_time.tzinfo is None
        ):
            raise ValueError(
                "Event times must include a timezone"
            )

        if self.end_time <= self.start_time:
            raise ValueError(
                "End time must be after start time"
            )

        return self


# --------------------------------------------------
# Event Responses
# --------------------------------------------------

class EventResponse(BaseModel):
    id: int
    title: str
    description: str
    location: str
    start_time: datetime
    end_time: datetime
    category: str
    created_by: int
    status: Literal[
        "pending",
        "approved",
        "rejected"
    ]

    model_config = ConfigDict(from_attributes=True)

    source: str | None = None
    source_url: str | None = None
    external_id: str | None = None

    # The database stores naive UTC. Mark it as UTC so clients do not read it as local time.
    @field_serializer("start_time", "end_time")
    def serialize_utc(self, value: datetime) -> str:
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(timezone.utc).isoformat()


class TravelPreferencesInput(BaseModel):
    mode: Literal["walking", "driving", "bicycling", "transit"] = "walking"
    buffer_minutes: int = Field(default=5, ge=0, le=120)


class ScheduleAddInput(BaseModel):
    event_id: int
    override_conflicts: bool = False


class ScheduleCheckInput(BaseModel):
    event_id: int


class CommitmentInput(RepeatInput):
    title: str = Field(min_length=1, max_length=200)
    location: str = Field(default="", max_length=200)
    start_time: datetime
    end_time: datetime

    @model_validator(mode="after")
    def validate_dates(self):
        if not self.start_time.tzinfo or not self.end_time.tzinfo or self.end_time <= self.start_time:
            raise ValueError("Provide timezone-aware start/end times, with end after start")
        return self


class BuildingInput(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    address: str = Field(min_length=1, max_length=300)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
