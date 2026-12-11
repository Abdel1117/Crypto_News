"""A coin's current market data, for features that store a coin chosen by the user."""

import httpx
from fastapi import HTTPException, status

from app.services.market_service import MarketService


async def current_coin(market: MarketService, currency: str, coin_id: str) -> dict:
    """The coin as CoinGecko describes it now; refuses unknown or unpriced coins."""
    try:
        coin = await market.get_market_by_id(currency, coin_id)
    except httpx.HTTPError as exc:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "Prix indisponible pour le moment. Réessayez dans un instant.",
        ) from exc
    if coin is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Crypto introuvable.")
    if not coin.get("price") or coin["price"] <= 0:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, "Aucun prix disponible pour cette crypto."
        )
    return coin
