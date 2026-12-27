"""Thread-safe chat rate limiter and fail-closed Gemini moderation service."""

import json
import logging
import re
import threading
import time
from collections import deque
from dataclasses import dataclass

import httpx

from app.core.config import settings

logger = logging.getLogger(__name__)


class ModerationUnavailableError(Exception):
    """Raised when the moderation service is missing, unreachable, or returns invalid output."""


@dataclass(frozen=True)
class ModerationDecision:
    allowed: bool
    reason: str | None = None


class SlidingWindowRateLimiter:
    """Thread-safe sliding window rate limiter keyed by user_id."""

    def __init__(self, max_requests: int = 5, window_seconds: float = 10.0) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._buckets: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str, now: float | None = None) -> bool:
        """Atomically check and record a request. Returns False if rate-limited."""
        ts = time.monotonic() if now is None else now
        cutoff = ts - self.window_seconds

        with self._lock:
            bucket = self._buckets.setdefault(key, deque())
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= self.max_requests:
                return False
            bucket.append(ts)
            return True

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


chat_rate_limiter = SlidingWindowRateLimiter(
    max_requests=settings.CHAT_RATE_LIMIT_MAX,
    window_seconds=settings.CHAT_RATE_LIMIT_WINDOW_SECONDS,
)


def _extract_json_object(raw_text: str) -> dict:
    """Extract a JSON object from Gemini response text (handles markdown code fences)."""
    cleaned = raw_text.strip()
    fence_match = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", cleaned, flags=re.DOTALL)
    if fence_match:
        cleaned = fence_match.group(1)
    return json.loads(cleaned)


async def moderate_chat_message(text: str) -> ModerationDecision:
    """Evaluate a fan chat message with the Gemini API.

    Fail-closed guarantee:
    - Raises ModerationUnavailableError when GEMINI_API_KEY is missing, network/API fails,
      or the model response cannot be parsed safely.
    - Never logs or exposes API credentials.
    """
    api_key = settings.GEMINI_API_KEY.strip()
    if not api_key:
        logger.warning("Chat moderation rejected: GEMINI_API_KEY is not configured.")
        raise ModerationUnavailableError("Moderation service is currently unavailable")

    endpoint = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{settings.GEMINI_MODEL}:generateContent"
    )
    prompt = (
        "You are a strict live cricket fan chat moderator. "
        "Decide whether the following message should be allowed. "
        "Block any message that is abusive, hateful, threatening, harassing, "
        "or contains severe profanity or slurs. "
        "Allow normal sports excitement, banter, cheering, and cricket commentary.\n\n"
        'Respond strictly with valid JSON: {"allowed": true|false, "reason": "short reason"}\n\n'
        f"Message: {json.dumps(text)}"
    )
    payload = {
        "contents": [{"parts": [{"text": prompt}]}],
        "generationConfig": {"temperature": 0.0, "maxOutputTokens": 120},
    }

    try:
        async with httpx.AsyncClient(timeout=settings.GEMINI_TIMEOUT_SECONDS) as client:
            response = await client.post(
                endpoint,
                headers={
                    "x-goog-api-key": api_key,
                    "Content-Type": "application/json",
                },
                json=payload,
            )
    except httpx.HTTPError as exc:
        logger.warning("Gemini moderation request failed: %s", type(exc).__name__)
        raise ModerationUnavailableError("Moderation service is currently unavailable")

    if response.status_code != 200:
        logger.warning("Gemini moderation returned HTTP %s", response.status_code)
        raise ModerationUnavailableError("Moderation service is currently unavailable")

    try:
        body = response.json()
        candidate_text = body["candidates"][0]["content"]["parts"][0]["text"]
        parsed = _extract_json_object(candidate_text)
        allowed = parsed["allowed"]
        if not isinstance(allowed, bool):
            raise ValueError("'allowed' field must be a boolean")
        reason = parsed.get("reason")
        return ModerationDecision(
            allowed=allowed,
            reason=str(reason)[:200] if reason else None,
        )
    except (KeyError, IndexError, TypeError, ValueError, json.JSONDecodeError):
        logger.warning("Gemini moderation returned an unparseable response payload.")
        raise ModerationUnavailableError("Moderation service is currently unavailable")
