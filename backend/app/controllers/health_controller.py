import asyncio
import logging
from typing import Annotated

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import get_session

router = APIRouter(tags=["health"])
logger = logging.getLogger(__name__)

# Seconds. A database that hangs must give an answer, not a request that hangs too.
DB_TIMEOUT = 3.0


@router.get("/health")
async def get_health(session: Annotated[AsyncSession, Depends(get_session)]) -> JSONResponse:
    """Whether the API can do its job, i.e. reach the database.

    Read every minute by the uptime monitor, through the site's own /health, and
    by Docker. CoinGecko isn't checked: its outages aren't the site's, and each
    call would come out of the shared quota.
    """
    try:
        await asyncio.wait_for(session.execute(text("SELECT 1")), DB_TIMEOUT)
    except Exception as exc:
        logger.warning("Health check failed: %s", type(exc).__name__)
        return JSONResponse({"status": "unavailable"}, status_code=503)
    return JSONResponse({"status": "ok"})
