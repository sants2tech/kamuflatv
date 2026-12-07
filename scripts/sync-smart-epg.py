#!/usr/bin/env python3
"""Sincroniza o snapshot EPG validado do agregador KamuflaTV para o GitHub Pages.

Não inventa programação: apenas replica dados publicados pelo gerador upstream,
validando estrutura, cobertura e idade antes de substituir o snapshot local.
"""
from __future__ import annotations

import json
import os
import sys
import tempfile
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "epg"
UPSTREAM = "https://raw.githubusercontent.com/sants2tech/epg-xtream-personalizado/main/public"
TIMEOUT = 90
MIN_CHANNELS = 100
MIN_PROGRAMMES = 1000
MAX_AGE_HOURS = 48


def fetch_json(name: str) -> tuple[dict, bytes]:
    url = f"{UPSTREAM}/{name}"
    request = urllib.request.Request(
        url,
        headers={"User-Agent": "KamuflaTV-Smart-EPG/1.0", "Accept": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=TIMEOUT) as response:
        raw = response.read()
    data = json.loads(raw.decode("utf-8-sig"))
    if not isinstance(data, dict):
        raise ValueError(f"{name}: raiz JSON inválida")
    return data, raw


def parse_timestamp(value: str) -> datetime:
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return parsed.astimezone(timezone.utc)


def atomic_write(path: Path, content: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, temp_name = tempfile.mkstemp(prefix=path.name + ".", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_name, path)
    finally:
        if os.path.exists(temp_name):
            os.unlink(temp_name)


def main() -> int:
    epg, _ = fetch_json("epg-stremio.json")
    library, _ = fetch_json("biblioteca_canais.json")

    channels = epg.get("channels")
    names = epg.get("channel_names")
    records = library.get("channels")
    if not isinstance(channels, dict) or not isinstance(names, dict):
        raise ValueError("EPG sem os objetos channels/channel_names esperados")
    if not isinstance(records, list):
        raise ValueError("Biblioteca sem a lista channels esperada")

    channel_count = len(channels)
    mapped_count = sum(1 for programs in channels.values() if isinstance(programs, list) and programs)
    programme_count = sum(
        1 for programs in channels.values()
        if isinstance(programs, list)
        for item in programs
        if isinstance(item, dict) and item.get("start") and item.get("stop") and item.get("title")
    )
    if channel_count < MIN_CHANNELS or mapped_count < MIN_CHANNELS:
        raise ValueError(f"Cobertura insuficiente: {mapped_count}/{channel_count} canais")
    if len(records) < MIN_CHANNELS:
        raise ValueError(f"Biblioteca incompleta: {len(records)} canais")
    if programme_count < MIN_PROGRAMMES:
        raise ValueError(f"Poucos programas válidos: {programme_count}")

    coverage_sources: dict[str, int] = {}
    for record in records:
        source = str(record.get("coverage_source") or "sem_classificacao")
        coverage_sources[source] = coverage_sources.get(source, 0) + 1
    xmltv_matched = coverage_sources.get("xmltv_source", 0)
    preserved_previous = coverage_sources.get("previous_valid_epg", 0)
    placeholder_programmes = sum(
        1 for programs in channels.values()
        if isinstance(programs, list)
        for item in programs
        if isinstance(item, dict)
        and any(marker in str(item.get("title") or "").casefold()
                for marker in ("programação contínua", "no data", "no programmes"))
    )

    generated_at = epg.get("generated_at")
    if not generated_at:
        raise ValueError("EPG sem generated_at; atualização não confiável")
    age = datetime.now(timezone.utc) - parse_timestamp(generated_at)
    if age.total_seconds() < -3600 or age.total_seconds() > MAX_AGE_HOURS * 3600:
        raise ValueError(f"EPG fora da janela de validade: {age}")

    status = {
        "service": "KamuflaTV Smart EPG",
        "status": "ok",
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "upstream": "sants2tech/epg-xtream-personalizado",
        "upstream_generated_at": generated_at,
        "channels_in_feed": channel_count,
        "channels_with_programmes": mapped_count,
        "channel_library_size": len(records),
        "valid_programmes": programme_count,
        "placeholder_programmes": placeholder_programmes,
        "channels_with_xmltv_source": xmltv_matched,
        "channels_using_previous_valid_epg": preserved_previous,
        "coverage_sources": coverage_sources,
        "channels_with_programmes_percent": round(mapped_count * 100 / channel_count, 2),
        "sources": [
            "EPG Xtream do provedor",
            "fontes XMLTV complementares",
            "IPTV-ORG / guias públicos",
            "fontes regionais e oficiais configuradas no agregador",
        ],
        "google_search": {
            "enabled": False,
            "reason": "A API Custom Search JSON não aceita novos clientes; resultados de busca não são uma grade EPG estruturada.",
        },
    }

    atomic_write(OUT / "epg-stremio.json", json.dumps(epg, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    atomic_write(OUT / "biblioteca_canais.json", json.dumps(library, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    atomic_write(OUT / "status.json", (json.dumps(status, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))

    print(json.dumps(status, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"ERRO: snapshot EPG não foi substituído: {error}", file=sys.stderr)
        raise SystemExit(1)
