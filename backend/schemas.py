from datetime import datetime, timezone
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

class EventCreate(BaseModel):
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


class CommitmentInput(BaseModel):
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
