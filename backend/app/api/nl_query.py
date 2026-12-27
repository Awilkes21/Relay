import os
from ipaddress import IPv4Address, IPv6Address, ip_address, ip_network
from typing import Any, Literal

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel, Field, StrictBool

from app.api.errors import raise_service_error
from app.api.schemas import SkillRegistryResponse
from app.services import cloudflare_intent
from app.services.nl_query_service import get_skill_registry, parse_natural_language_query


router = APIRouter()


class NaturalLanguageQueryRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=1000)
    allow_cloud: StrictBool = False


class SkillCallResponse(BaseModel):
    skill: Literal[
        "search_pitches",
        "get_pitch_heatmap",
        "compare_pitcher_periods",
        "open_pitcher_profile",
        "summarize_arsenal",
        "summarize_movement",
    ]
    args: dict[str, Any]
    warnings: list[str] = []
    parser: str = "rule_based"


# Caddy owns the only published (loopback) port on the managed demo. A Docker
# network per release means that the bridge gateway changes between slots.
_LOCAL_PEERS = tuple(map(ip_network, ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "fc00::/7")))
# https://www.cloudflare.com/ips/ - unknown edges share a bucket until reviewed.
_CLOUDFLARE = tuple(map(ip_network, (
    "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22",
    "141.101.64.0/18", "108.162.192.0/18", "190.93.240.0/20", "188.114.96.0/20",
    "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
    "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22", "2400:cb00::/32",
    "2606:4700::/32", "2803:f800::/32", "2405:b500::/32", "2405:8100::/32",
    "2a06:98c0::/29", "2c0f:f248::/32",
)))


def _address(value: str) -> IPv4Address | IPv6Address | None:
    if "%" in value:
        return None
    try:
        address = ip_address(value.strip())
    except ValueError:
        return None
    if isinstance(address, IPv6Address) and address.ipv4_mapped:
        return address.ipv4_mapped
    return address


def _visitor(request: Request) -> str:
    peer = _address(request.client.host) if request.client else None
    if peer is None:
        return "unknown"
    if os.getenv("RELAY_TRUST_CADDY") != "1" or not (
        peer.is_loopback or any(peer in net for net in _LOCAL_PEERS)
    ):
        return str(peer)

    # Default Caddy overwrites X-Forwarded-For with its immediate peer. Never
    # accept a caller-supplied chain or trust CF-Connecting-IP on a direct hit.
    forwarded = request.headers.getlist("x-forwarded-for")
    origin = _address(forwarded[0]) if len(forwarded) == 1 else None
    if origin is None:
        return str(peer)
    if any(origin in net for net in _CLOUDFLARE):
        visitors = request.headers.getlist("cf-connecting-ip")
        if len(visitors) == 1:
            return str(_address(visitors[0]) or origin)
    return str(origin)


@router.get("/query/capabilities")
def query_capabilities(response: Response) -> dict[str, bool]:
    response.headers["Cache-Control"] = "no-store"
    return {"cloudflare_enabled": cloudflare_intent.configured()}


@router.post("/query", response_model=SkillCallResponse)
def query(request: NaturalLanguageQueryRequest, http_request: Request) -> dict[str, Any]:
    try:
        if request.allow_cloud:
            return parse_natural_language_query(request.query, cloud_visitor=_visitor(http_request))
        return parse_natural_language_query(request.query)
    except Exception as exc:
        raise_service_error(exc)


@router.get("/query/skills", response_model=SkillRegistryResponse)
def query_skills() -> dict[str, Any]:
    return {"skills": get_skill_registry()}
