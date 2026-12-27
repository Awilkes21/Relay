"""Local-only language interpretation. No URLs, tool calls or queries from the model."""

import json
from http.client import HTTPConnection, HTTPException
from threading import BoundedSemaphore

from app.services.intent_contract import SYSTEM, schema_for, validate_intent


MODEL = "qwen2.5:1.5b"
_slot = BoundedSemaphore(1)


def interpret(query: str, views: tuple[str, ...]) -> dict[str, str]:
    if not _slot.acquire(blocking=False):
        raise ValueError("Local parser busy")
    conn = HTTPConnection("127.0.0.1", 11434, timeout=20)
    try:
        payload = {"model": MODEL, "stream": False, "format": schema_for(views), "keep_alive": "2m",
                   "options": {"temperature": 0, "num_ctx": 2048, "num_predict": 128},
                   "messages": [{"role": "system", "content": SYSTEM},
                                {"role": "user", "content": query}]}
        conn.request("POST", "/api/chat", json.dumps(payload), {"Content-Type": "application/json"})
        response = conn.getresponse()
        if response.status != 200:
            raise ValueError("Local parser unavailable")
        raw = response.read(16385)
        if len(raw) > 16384:
            raise ValueError("Oversized response")
        body = json.loads(raw)
        if not isinstance(body, dict) or body.get("done") is not True:
            raise ValueError("Incomplete response")
        message = body.get("message")
        if not isinstance(message, dict) or not isinstance(message.get("content"), str):
            raise ValueError("Invalid response")
        return validate_intent(json.loads(message["content"]))
    except (OSError, HTTPException, RecursionError) as exc:
        raise ValueError("Local parser unavailable") from exc
    finally:
        conn.close()
        _slot.release()
