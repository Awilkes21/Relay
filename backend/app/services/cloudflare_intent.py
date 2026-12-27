"""Optional Workers AI classifier. Only the server selects the model and account."""

import asyncio
import json
import os
import re
from datetime import datetime, timezone
from threading import Lock
from time import monotonic

import httpx

from app.services.intent_contract import SYSTEM, schema_for, validate_intent


MODEL = "@cf/meta/llama-3.3-70b-instruct-fp8-fast"
MAX_QUESTION_BYTES = 384
MAX_RESPONSE_BYTES = 16384
DAILY_ATTEMPTS = 100
VISITOR_ATTEMPTS_PER_MINUTE = 5
DEADLINE_SECONDS = 5


class _DailyQuotaExceeded(ValueError):
    pass


def parser_provider() -> str:
    default = os.getenv("RELAY_DEFAULT_NL_PARSER", "rule_based")
    return os.getenv("RELAY_NL_PARSER", default).strip().lower()


def configured() -> bool:
    return (
        parser_provider() == "cloudflare"
        and re.fullmatch(r"[a-fA-F0-9]{32}", os.getenv("CLOUDFLARE_ACCOUNT_ID", "")) is not None
        and re.fullmatch(r"[!-~]+", os.getenv("CLOUDFLARE_API_TOKEN", "")) is not None
    )


async def _request(query: str, views: tuple[str, ...]) -> dict[str, str]:
    account = os.environ["CLOUDFLARE_ACCOUNT_ID"]
    url = f"https://api.cloudflare.com/client/v4/accounts/{account}/ai/run/{MODEL}"
    headers = {"Authorization": "Bearer " + os.environ["CLOUDFLARE_API_TOKEN"], "Accept-Encoding": "identity"}
    payload = {
        "messages": [{"role": "system", "content": SYSTEM}, {"role": "user", "content": query}],
        "response_format": {"type": "json_schema", "json_schema": schema_for(views)},
        "temperature": 0, "max_tokens": 32, "stream": False,
    }
    # An HTTP read timeout by itself only limits the wait between chunks.
    async with asyncio.timeout(DEADLINE_SECONDS), httpx.AsyncClient(
        follow_redirects=False, trust_env=False, timeout=httpx.Timeout(4, connect=2),
    ) as client:
        async with client.stream("POST", url, json=payload, headers=headers) as response:
            if response.status_code != 429:
                response.raise_for_status()
            data = bytearray()
            async for chunk in response.aiter_bytes():
                if len(data) + len(chunk) > MAX_RESPONSE_BYTES:
                    raise ValueError("Oversized response")
                data.extend(chunk)
            if response.status_code == 429:
                # Workers AI distinguishes exhausted free allocation from busy capacity.
                try:
                    body = json.loads(data)
                except ValueError:
                    body = {}
                errors = body.get("errors") if isinstance(body, dict) else None
                if isinstance(errors, list) and any(
                    isinstance(error, dict) and str(error.get("code")) == "3036" for error in errors
                ):
                    raise _DailyQuotaExceeded
                response.raise_for_status()
    body = json.loads(data)
    if not isinstance(body, dict) or body.get("success") is not True or body.get("errors"):
        raise ValueError("Unsuccessful inference")
    result = body.get("result")
    if not isinstance(result, dict) or result.get("tool_calls"):
        raise ValueError("Invalid response")
    intent = result.get("response")
    return validate_intent(json.loads(intent) if isinstance(intent, str) else intent)


class CloudflareClassifier:
    """One in-flight call; all attempt counters are shared by the single demo process."""

    def __init__(self) -> None:
        self._slot = Lock()
        self._day = None
        self._attempts = 0
        self._recent: list[tuple[float, int]] = []
        self._retry_at = 0.0

    def _reserve(self, visitor: str) -> None:
        now = monotonic()
        today = datetime.now(timezone.utc).date()
        if self._day != today:
            self._day, self._attempts = today, 0
        if now < self._retry_at or self._attempts >= DAILY_ATTEMPTS:
            raise ValueError("Hosted parser paused")

        # No request text or raw visitor addresses in the limiter.
        key = hash(visitor)
        self._recent = [(when, who) for when, who in self._recent if now - when < 60]
        if sum(who == key for _, who in self._recent) >= VISITOR_ATTEMPTS_PER_MINUTE:
            raise ValueError("Visitor limit reached")
        self._recent.append((now, key))
        self._attempts += 1

    def interpret(self, query: str, visitor: str, views: tuple[str, ...]) -> dict[str, str]:
        if not configured() or len(query.encode("utf-8")) > MAX_QUESTION_BYTES:
            raise ValueError("Hosted parser not available for this question")
        if not self._slot.acquire(blocking=False):
            raise ValueError("Hosted parser busy")
        try:
            self._reserve(visitor)
            try:
                # /query is a synchronous FastAPI endpoint in a worker thread.
                return asyncio.run(_request(query, views))
            except _DailyQuotaExceeded:
                self._attempts = DAILY_ATTEMPTS
                raise ValueError("Free allocation exhausted") from None
            except (httpx.HTTPError, OSError) as error:
                # Do not retry on a visitor's request or echo upstream details.
                status = error.response.status_code if isinstance(error, httpx.HTTPStatusError) else None
                if status in (401, 402, 403):
                    self._retry_at = monotonic() + 900
                elif status is None or status == 429 or status >= 500:
                    self._retry_at = monotonic() + 60
                raise ValueError("Hosted parser unavailable") from None
            except (ValueError, RecursionError):
                raise ValueError("Invalid model output") from None
        finally:
            self._slot.release()


classifier = CloudflareClassifier()
