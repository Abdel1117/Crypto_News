"""The signal sent to Healthchecks.io: it must never disturb the task it reports on."""

import httpx
import pytest

from app.services.heartbeat import ping

URL = "https://hc-ping.com/11111111-2222-3333-4444-555555555555"


@pytest.fixture
def network(monkeypatch):
    """Real httpx clients on a fake network: the requests made, and the answer to give."""

    class Network:
        def __init__(self):
            self.requests: list[httpx.Request] = []
            self.answer: httpx.Response | Exception = httpx.Response(200)

        def handle(self, request: httpx.Request) -> httpx.Response:
            self.requests.append(request)
            if isinstance(self.answer, Exception):
                raise self.answer
            return self.answer

    network = Network()
    client = httpx.AsyncClient
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **options: client(transport=httpx.MockTransport(network.handle), **options),
    )
    return network


async def test_no_url_sends_nothing(network):
    await ping("")
    assert network.requests == []


async def test_calls_the_url_once_and_waits_ten_seconds_at_most(network, caplog):
    await ping(URL)
    assert [(r.method, str(r.url)) for r in network.requests] == [("GET", URL)]
    assert set(network.requests[0].extensions["timeout"].values()) == {10.0}
    assert caplog.text == ""


def assert_only_logged(caplog):
    assert "Heartbeat could not be sent" in caplog.text
    # Whoever knows the address can send false signals.
    assert "hc-ping.com" not in caplog.text


@pytest.mark.parametrize(
    "answer",
    [
        httpx.ConnectError(f"cannot reach {URL}"),
        httpx.ReadTimeout(f"no answer from {URL}"),
        httpx.Response(500),
    ],
)
async def test_a_failure_is_only_logged(network, caplog, answer):
    network.answer = answer
    await ping(URL)
    assert_only_logged(caplog)


# No fake network here: the real client refuses these before connecting.
@pytest.mark.parametrize("url", ["hc-ping.com/abc", "https://[hc-ping.com"])
async def test_a_mistyped_url_is_only_logged(caplog, url):
    await ping(url)
    assert_only_logged(caplog)
