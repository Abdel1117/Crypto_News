from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.clients.coingecko_client import CoinGeckoClient
from app.core.config import settings
from app.db.session import get_session
from app.dependencies.auth import get_current_user
from app.models.user import User
from app.repositories.price_schedules.price_schedule_sql_repo import SQLPriceScheduleRepository
from app.schemas.alerts import EmailTokenIn, UnsubscribeOut
from app.schemas.price_schedules import (
    ScheduleCreate,
    ScheduleOut,
    SchedulesOverview,
    ScheduleUpdate,
)
from app.services.email.smtp_email_sender import build_email_sender
from app.services.market_service import MarketService
from app.services.price_schedules.price_schedule_service import PriceScheduleService

router = APIRouter(prefix="/price-schedules", tags=["price-schedules"])


def get_schedule_service(session: AsyncSession = Depends(get_session)) -> PriceScheduleService:
    # Without the background round, nothing would ever be sent: same as no email.
    sender = build_email_sender() if settings.PRICE_SCHEDULE_INTERVAL > 0 else None
    return PriceScheduleService(
        SQLPriceScheduleRepository(session), MarketService(CoinGeckoClient()), sender
    )


@router.get("", response_model=SchedulesOverview)
async def list_schedules(
    user: User = Depends(get_current_user),
    service: PriceScheduleService = Depends(get_schedule_service),
):
    return await service.overview(user)


@router.post("", response_model=ScheduleOut, status_code=status.HTTP_201_CREATED)
async def create_schedule(
    data: ScheduleCreate,
    user: User = Depends(get_current_user),
    service: PriceScheduleService = Depends(get_schedule_service),
):
    return await service.create(user, data)


# Public: the token in the emailed link is the proof.
@router.post("/unsubscribe", response_model=UnsubscribeOut)
async def unsubscribe(
    data: EmailTokenIn,
    service: PriceScheduleService = Depends(get_schedule_service),
):
    return UnsubscribeOut(deactivated=await service.unsubscribe(data.token))


@router.patch("/{schedule_id}", response_model=ScheduleOut)
async def update_schedule(
    schedule_id: int,
    data: ScheduleUpdate,
    user: User = Depends(get_current_user),
    service: PriceScheduleService = Depends(get_schedule_service),
):
    return await service.set_active(user, schedule_id, data.is_active)


@router.delete("/{schedule_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_schedule(
    schedule_id: int,
    user: User = Depends(get_current_user),
    service: PriceScheduleService = Depends(get_schedule_service),
) -> None:
    await service.delete(user, schedule_id)
