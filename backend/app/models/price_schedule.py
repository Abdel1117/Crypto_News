"""Scheduled price emails: a coin's price, every day or every week, at a set time."""

from datetime import datetime
from decimal import Decimal
from typing import Optional

from sqlalchemy import Column, DateTime
from sqlmodel import Field, SQLModel

from app.models.price_alert import PRICE
from app.utils.dates import utcnow


class PriceSchedule(SQLModel, table=True):
    __tablename__ = "price_schedule"

    id: Optional[int] = Field(default=None, primary_key=True)
    user_id: int = Field(foreign_key="user.id", index=True, nullable=False)
    coin_id: str = Field(max_length=100, nullable=False)
    coin_symbol: str = Field(max_length=50, nullable=False)
    coin_name: str = Field(max_length=200, nullable=False)
    coin_image: str = Field(default="", max_length=500)
    currency: str = Field(max_length=3, nullable=False)  # "eur" or "usd"
    frequency: str = Field(max_length=6, nullable=False)  # "daily" or "weekly"
    weekday: Optional[int] = Field(default=None, nullable=True)  # Monday = 0; weekly only
    # The local time and its time zone, never a fixed UTC time: 10:00 in Paris
    # stays 10:00 in Paris when the clocks change.
    hour: int = Field(nullable=False)
    minute: int = Field(nullable=False)
    timezone: str = Field(max_length=64, nullable=False)  # IANA name, e.g. "Europe/Paris"
    is_active: bool = Field(default=True, index=True, nullable=False)
    # The only column the background task reads to know what is due.
    next_send_at: datetime = Field(
        sa_column=Column(DateTime(timezone=True), nullable=False, index=True)
    )
    last_sent_at: Optional[datetime] = Field(
        default=None, sa_column=Column(DateTime(timezone=True), nullable=True)
    )
    last_sent_price: Optional[Decimal] = Field(default=None, sa_column=Column(PRICE, nullable=True))
    created_at: datetime = Field(
        default_factory=utcnow, sa_column=Column(DateTime(timezone=True), nullable=False)
    )
