#!/usr/bin/env python3
"""Sincroniza o snapshot EPG validado do agregador KamuflaTV para o GitHub Pages.

Não inventa programação: apenas replica dados publicados pelo gerador upstream,
validando estrutura, cobertura e idade antes de substituir o snapshot local.
"""
from __future__ import annotations

import json
import os
import re
import sys
import unicodedata
import tempfile
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "epg"
UPSTREAM = "https://raw.githubusercontent.com/sants2tech/epg-xtream-personalizado/main/public"
TIMEOUT = 90
MIN_CHANNELS = 100
MIN_PROGRAMMES = 1000
MAX_AGE_HOURS = 48
# Janela publicada: ontem, hoje e os dois dias seguintes.
EPG_DAYS = 4
LOCAL_TZ = ZoneInfo("America/Sao_Paulo")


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


PLACEHOLDER_TITLES = {
    "no data", "no data available", "no programme", "no programmes",
    "no program", "no programs", "no information", "no information available",
    "no programme information", "no program information", "no schedule",
    "sem dados", "sem informacao", "sem programacao", "sem grade",
    "programacao continua", "programacao nao disponivel", "grade indisponivel",
    "epg nao disponivel", "nao informado", "nao disponivel", "tba", "tbc",
    "unknown", "n a",
}


def normalize_text(value: object) -> str:
    text = unicodedata.normalize("NFKD", str(value or ""))
    text = text.encode("ascii", "ignore").decode("ascii").casefold()
    return re.sub(r"[^a-z0-9]+", " ", text).strip()


def is_placeholder_title(value: object) -> bool:
    normalized = normalize_text(value)
    return not normalized or normalized in PLACEHOLDER_TITLES


def normalize_channel_name(value: object) -> str:
    return normalize_text(value).replace(" ", "")


def parse_programme_time(value: object) -> datetime:
    """Converte horários ISO 8601, Unix ou XMLTV para UTC."""
    if isinstance(value, (int, float)):
        stamp = float(value)
        if stamp > 10_000_000_000:
            stamp /= 1000
        return datetime.fromtimestamp(stamp, tz=timezone.utc)
    text = str(value or "").strip()
    if not text:
        raise ValueError("horário vazio")
    try:
        return parse_timestamp(text)
    except (ValueError, TypeError):
        pass
    for fmt in ("%Y%m%d%H%M%S %z", "%Y%m%d%H%M%S"):
        try:
            parsed = datetime.strptime(text, fmt)
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=timezone.utc)
            return parsed.astimezone(timezone.utc)
        except ValueError:
            continue
    raise ValueError(f"formato de horário não reconhecido: {text}")


def trim_programmes_to_window(epg: dict) -> tuple[datetime, datetime, int, int, int, int]:
    """Mantém ontem, hoje e os dois próximos dias no fuso de Brasília."""
    names = epg["channel_names"]
    source_channels = epg["channels"]
    all_ids = {str(channel_id) for channel_id in names}
    all_ids.update(str(channel_id) for channel_id in source_channels)
    epg["channels"] = {
        channel_id: source_channels.get(channel_id, [])
        for channel_id in sorted(all_ids)
    }

    now_local = datetime.now(LOCAL_TZ)
    today_start = now_local.replace(hour=0, minute=0, second=0, microsecond=0)
    window_start_local = today_start - timedelta(days=1)
    window_end_local = today_start + timedelta(days=3)
    start_utc = window_start_local.astimezone(timezone.utc)
    end_utc = window_end_local.astimezone(timezone.utc)
    kept = removed = placeholders = placeholder_only_channels = 0

    for channel_id, programmes in epg["channels"].items():
        if not isinstance(programmes, list):
            epg["channels"][channel_id] = []
            continue
        selected = []
        original_count = len(programmes)
        non_placeholder_count = 0
        for item in programmes:
            if not isinstance(item, dict):
                removed += 1
                continue
            if is_placeholder_title(item.get("title")):
                placeholders += 1
                continue
            non_placeholder_count += 1
            try:
                start = parse_programme_time(item.get("start"))
                stop = parse_programme_time(item.get("stop"))
            except (ValueError, TypeError, OverflowError, OSError):
                removed += 1
                continue
            if stop > start_utc and start < end_utc and stop > start:
                selected.append(item)
                kept += 1
            else:
                removed += 1
        if original_count and non_placeholder_count == 0:
            placeholder_only_channels += 1
        epg["channels"][channel_id] = selected

    return start_utc, end_utc, kept, removed, placeholders, placeholder_only_channels


def build_channel_library(epg: dict) -> dict:
    """Gera a biblioteca a partir dos IDs reais da lista Xtream atual."""
    names = epg["channel_names"]
    programmes = epg["channels"]
    records = []
    for channel_id, raw_name in sorted(names.items(), key=lambda item: str(item[0])):
        channel_id = str(channel_id)
        name = str(raw_name or f"Canal {channel_id}").strip()
        channel_programmes = programmes.get(channel_id, [])
        count = len(channel_programmes) if isinstance(channel_programmes, list) else 0
        has_epg = count > 0
        records.append({
            "id": channel_id,
            "name": name,
            "normalized_name": normalize_channel_name(name),
            "aliases": [name],
            "categories": [],
            "epg_id": channel_id,
            "xmltv_id": channel_id,
            "epg_source_ids": [],
            "epg_source_names": [],
            "epg_match_methods": ["stream_id_xtream"],
            "epg_matches": [],
            "has_epg": has_epg,
            "programme_count": count,
            "coverage_source": "xtream_epg_snapshot" if has_epg else "sem_programacao_real",
            "status": "epg_disponivel" if has_epg else "epg_ausente",
        })

    with_epg = sum(1 for record in records if record["has_epg"])
    return {
        "schema_version": 4,
        "generated_at": epg.get("generated_at"),
        "source": {
            "name": "Xtream Live do KamuflaTV",
            "catalog_type": "live",
            "catalog_id": "xtream-live-streams",
        },
        "matching_policy": "ID stream_id Xtream atual; nome exato normalizado; aliases explícitos. Sem reutilizar IDs do catálogo FrostStream antigo e sem inventar programação.",
        "total_channels": len(records),
        "channels_with_epg": with_epg,
        "channels_without_epg": len(records) - with_epg,
        "total_programmes": sum(record["programme_count"] for record in records),
        "channels": records,
    }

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
    channels = epg.get("channels")
    names = epg.get("channel_names")
    if not isinstance(channels, dict) or not isinstance(names, dict) or not names:
        raise ValueError("EPG sem os objetos channels/channel_names esperados")

    window_start, window_end, window_programmes, excluded_programmes, placeholders, placeholder_only = trim_programmes_to_window(epg)
    library = build_channel_library(epg)
    records = library["channels"]
    channel_count = len(records)
    mapped_count = library["channels_with_epg"]
    programme_count = library["total_programmes"]

    if channel_count < MIN_CHANNELS or mapped_count < MIN_CHANNELS:
        raise ValueError(f"Cobertura insuficiente: {mapped_count}/{channel_count} canais com programação real")
    if programme_count < MIN_PROGRAMMES:
        raise ValueError(f"Poucos programas reais válidos na janela de quatro dias: {programme_count}")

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
        "schedule_timezone": "America/Sao_Paulo",
        "schedule_time": "05:00",
        "channels_in_feed": channel_count,
        "channels_with_programmes": mapped_count,
        "channels_without_programmes": channel_count - mapped_count,
        "channel_library_size": len(records),
        "channel_library_source": "IDs e nomes atuais do feed Xtream; biblioteca FrostStream antiga substituída",
        "valid_programmes": programme_count,
        "epg_window_days": EPG_DAYS,
        "epg_window_includes": ["ontem", "hoje", "amanha", "depois_de_amanha"],
        "epg_window_start": window_start.isoformat(),
        "epg_window_end": window_end.isoformat(),
        "programmes_in_window": window_programmes,
        "programmes_excluded_outside_window_or_invalid": excluded_programmes,
        "placeholder_programmes": 0,
        "placeholder_programmes_excluded": placeholders,
        "channels_with_placeholder_only": placeholder_only,
        "channels_with_programmes_percent": round(mapped_count * 100 / channel_count, 2),
        "coverage_definition": "Canais com pelo menos um programa com título real e horário válido dentro da janela; registros No Data/sem programação não contam.",
        "sources": [
            "EPG Xtream do provedor",
            "FreeEPG Brasil",
            "IPTV-EPG.org",
            "IPTV-ORG MeuGuia e Claro",
            "BrazilTVEPG Claro TV+, Vivo Play, Globoplay, Pluto TV, +SBT e XSports",
            "EPG Share Brasil, epg.pw, rootcoder e systemof",
            "EPG curto Xtream para canais sem grade nas fontes principais",
        ],
        "google_search": {
            "enabled": False,
            "reason": "Busca na web não fornece grade XMLTV estruturada e verificável; a cobertura usa feeds EPG e o endpoint Xtream.",
        },
    }

    atomic_write(OUT / "epg-stremio.json", json.dumps(epg, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    atomic_write(OUT / "biblioteca_canais.json", (json.dumps(library, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf-8"))
    atomic_write(OUT / "status.json", (json.dumps(status, ensure_ascii=False, indent=2) + "\n").encode("utf-8"))

    print(json.dumps(status, ensure_ascii=False, indent=2))
    return 0

if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"ERRO: snapshot EPG não foi substituído: {error}", file=sys.stderr)
        raise SystemExit(1)
