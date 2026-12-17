import asyncio
import mimetypes
import logging
import os
from pathlib import Path

import httpx
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from app.controllers import api_router
from app.core.config import settings
from app.core.jwt_config import JWT_SECRET_KEY, check_jwt_secret
from app.core.monitoring import init_sentry
from app.clients.coingecko_client import CoinGeckoClient
from app.db.session import async_session, init_db
from app.services.alerts.price_alert_service import price_alert_loop
from app.services.email.smtp_email_sender import build_email_sender
from app.services.price_schedules.price_schedule_service import price_schedule_loop
from app.services.market_service import MarketService
from app.services.simulation.simulation_service import snapshot_loop

check_jwt_secret(os.getenv("ENV"), JWT_SECRET_KEY)
# Before the app exists, so that Sentry hooks into FastAPI from the start.
init_sentry(settings.SENTRY_DSN, settings.ENV)

logger = logging.getLogger(__name__)



def api_docs_settings(env: str) -> dict:
    """Where FastAPI serves its interactive docs and its OpenAPI schema.

    They list every route and parameter of the API, so they are only served in
    development. Any other value of ENV (a typo included) keeps them off.
    """
    if env == "development":
        return {}
    return {"docs_url": None, "redoc_url": None, "openapi_url": None}


app = FastAPI(**api_docs_settings(settings.ENV))
_background_tasks: set[asyncio.Task] = set()


@app.exception_handler(httpx.HTTPStatusError)
async def coingecko_error_handler(request: Request, exc: httpx.HTTPStatusError):
    if exc.response.status_code == 429:
        return JSONResponse(
            status_code=503,
            content={
                "detail": "Market data provider is rate-limited, please retry shortly."
            },
        )
    return JSONResponse(
        status_code=502, content={"detail": "Upstream market data error."}
    )


app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS_LIST,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def on_startup() -> None:
    await init_db()
    Path(settings.MEDIA_DIR).mkdir(parents=True, exist_ok=True)
    if settings.ENV == "production" and settings.MISSING_MONITORING:
        logger.warning(
            "Monitoring is off, variables not set: %s",
            ", ".join(settings.MISSING_MONITORING),
        )
    if settings.SIM_SNAPSHOT_INTERVAL > 0:
        # Records each simulated portfolio's daily value, for the chart and
        # the risk stats, even on days its owner doesn't visit.
        task = asyncio.create_task(
            snapshot_loop(
                async_session,
                lambda: MarketService(CoinGeckoClient()),
                settings.SIM_SNAPSHOT_INTERVAL,
                heartbeat_url=settings.HEALTHCHECK_SNAPSHOTS_URL,
            )
        )
        _background_tasks.add(task)

    # Both loops send emails: without SMTP, neither starts.
    email_loops = [
        (
            price_alert_loop,
            settings.PRICE_ALERT_INTERVAL,
            settings.HEALTHCHECK_PRICE_ALERTS_URL,
        ),
        (
            price_schedule_loop,
            settings.PRICE_SCHEDULE_INTERVAL,
            settings.HEALTHCHECK_PRICE_SCHEDULES_URL,
        ),
    ]
    wanted = [entry for entry in email_loops if entry[1] > 0]
    if wanted and not settings.EMAIL_ENABLED:
        logger.warning(
            "Price alerts and scheduled emails are off: SMTP_HOST and SMTP_USER are not set"
        )
    else:
        for loop, interval, heartbeat_url in wanted:
            task = asyncio.create_task(
                loop(
                    async_session,
                    lambda: MarketService(CoinGeckoClient()),
                    build_email_sender,
                    interval,
                    heartbeat_url=heartbeat_url,
                )
            )
            _background_tasks.add(task)


@app.on_event("shutdown")
async def on_shutdown() -> None:
    for task in _background_tasks:
        task.cancel()


app.include_router(api_router)

# Uploaded files (blog cover images). In production nginx serves this folder
# itself, from the shared volume; this mount serves them in development.
# Python < 3.13 doesn't know .webp: it would be sent as application/octet-stream.
mimetypes.add_type("image/webp", ".webp")
app.mount(
    "/media", StaticFiles(directory=settings.MEDIA_DIR, check_dir=False), name="media"
)
