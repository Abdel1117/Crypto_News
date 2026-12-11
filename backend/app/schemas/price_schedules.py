from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.schemas.simulation import COIN_ID_PATTERN, PortfolioCurrency
from app.services.price_schedules.schedule_time import is_valid_timezone

ScheduleFrequency = Literal["daily", "weekly"]


class ScheduleCreate(BaseModel):
    coin_id: str = Field(pattern=COIN_ID_PATTERN)
    currency: PortfolioCurrency
    frequency: ScheduleFrequency
    weekday: int | None = Field(default=None, ge=0, le=6)  # Monday = 0
    hour: int = Field(ge=0, le=23)
    minute: int = Field(ge=0, le=59)
    # The browser's time zone, an IANA name such as "Europe/Paris".
    timezone: str = Field(min_length=1, max_length=64)

    @model_validator(mode="after")
    def _check(self) -> "ScheduleCreate":
        if not is_valid_timezone(self.timezone):
            raise ValueError("Fuseau horaire inconnu.")
        if self.frequency == "weekly" and self.weekday is None:
            raise ValueError("Choisissez le jour de l'envoi.")
        if self.frequency == "daily" and self.weekday is not None:
            raise ValueError("Un envoi quotidien n'a pas de jour.")
        return self


class ScheduleUpdate(BaseModel):
    is_active: bool


class ScheduleOut(BaseModel):
    id: int
    coin_id: str
    symbol: str
    name: str
    image: str
    currency: PortfolioCurrency
    frequency: ScheduleFrequency
    weekday: int | None
    hour: int
    minute: int
    timezone: str
    is_active: bool
    created_at: datetime
    next_send_at: datetime
    last_sent_at: datetime | None
    last_sent_price: float | None


class SchedulesOverview(BaseModel):
    items: list[ScheduleOut]
    email: str
    email_verified: bool
    schedules_available: bool  # false when the server can't send them
    max_schedules: int
