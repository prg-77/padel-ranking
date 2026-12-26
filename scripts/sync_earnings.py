import argparse
import datetime
import json
import os
import re
import sqlite3
import sys
import time
import unicodedata
from collections import defaultdict
from pathlib import Path

import requests

API_BASE_URL = "https://padelapi.org/api"
API_TOURNAMENTS_URL = f"{API_BASE_URL}/tournaments"
API_RANKINGS_URL = f"{API_BASE_URL}/rankings"

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "data" / "padel.db"
SEED_PATH = BASE_DIR / "data" / "premier_earnings_seed.json"
MATCHES_SEED_PATH = BASE_DIR / "data" / "premier_matches_seed.json"
API_SNAPSHOT_2026_PATH = BASE_DIR / "data" / "earnings_2026_fip_snapshot.json"
OUT_DIR = BASE_DIR / "docs" / "data"
EARNINGS_JSON = OUT_DIR / "earnings.json"
MATCHES_JSON = OUT_DIR / "matches.json"

CATEGORIES = ("men", "women")
PREMIER_LEVELS = ("major", "finals", "p1", "p2")
FREE_WINDOW_DAYS = 165  # Margen seguro dentro de la ventana gratuita de 6 meses

# Jerarquía de rondas (mayor índice = ronda más avanzada)
ROUND_PRIORITY = {
    "Q": 1,
    "R64": 2,
    "R32": 3,
    "R16": 4,
    "QF": 5,
    "SF": 6,
    "4TH": 7,
    "3RD": 8,
    "F": 9,
    "W": 10,
}

# ==============================================================================
# TABLAS OFICIALES DE PREMIOS PREMIER PADEL (EUR POR JUGADOR)
# - 2022–2025: tablas oficiales FIP/Premier Padel (€525k Major, €300k/€170k P1, €150k/€85k P2)
# - 2026+: Premier Padel Rulebook v2026/2, sección 8.2 (€1.04M Major, €479k P1, €265k P2)
# - Finals: €600k totales (€300k por categoría, igual M/F)
# Nota: Si cambian los premios en 2027, añade una nueva clave y ejecuta --recalculate.
# ==============================================================================
PRIZE_TABLES = {
    # Temporada inaugural 2022 (solo masculino): Major €525k, P1 €250k
    "2022": {
        "major": {
            "men":   {"W": 47250, "F": 23625, "SF": 13125, "QF": 8531, "R16": 5250, "R32": 2953, "R64": 1477, "Q": 820},
            "women": {"W": 47250, "F": 23625, "SF": 13125, "QF": 8531, "R16": 5250, "R32": 2953, "R64": 1477, "Q": 820},
        },
        "p1": {
            "men":   {"W": 25000, "F": 12500, "SF": 6875, "QF": 4063, "R16": 2344, "R32": 1406, "R64": 859, "Q": 625},
            "women": {"W": 25000, "F": 12500, "SF": 6875, "QF": 4063, "R16": 2344, "R32": 1406, "R64": 859, "Q": 625},
        },
    },
    # 2023–2024: Major €525k, P1 €300k/€170k, P2 €150k/€85k, Finals €600k
    "2023_2024": {
        "major": {
            "men":   {"W": 47250, "F": 23625, "SF": 13125, "QF": 8531, "R16": 5250, "R32": 2953, "R64": 1477, "Q": 820},
            "women": {"W": 47250, "F": 23625, "SF": 13125, "QF": 8531, "R16": 5250, "R32": 2953, "R64": 1477, "Q": 820},
        },
        "finals": {
            "men":   {"W": 52500, "F": 30000, "3RD": 21000, "4TH": 13500, "SF": 17250, "QF": 7688},
            "women": {"W": 52500, "F": 30000, "3RD": 21000, "4TH": 13500, "SF": 17250, "QF": 7688},
        },
        "p1": {
            "men":   {"W": 25500, "F": 13500, "SF": 7125, "QF": 4500, "R16": 2625, "R32": 1922, "R64": 1266, "Q": 870},
            "women": {"W": 17000, "F": 9350,  "SF": 5100, "QF": 3400, "R16": 2019, "R32": 1009, "R64": 1009, "Q": 638},
        },
        "p2": {
            "men":   {"W": 15000, "F": 8250, "SF": 4500, "QF": 3000, "R16": 1781, "R32": 891, "Q": 638},
            "women": {"W": 8500,  "F": 4675, "SF": 2550, "QF": 1700, "R16": 1009, "R32": 673, "Q": 425},
        },
    },
    # 2025: Premier Padel Official Rulebook (15/03/2025), sección 8.2
    # Masculino y Femenino verificados al euro contra los PDFs oficiales Men's y Women's 15/03/25.
    # Nota: Los P2 femeninos desde Asunción P2 2025 subieron a €110k (comunicado FIP 10/03/2025) vía TOURNAMENT_PRIZE_OVERRIDES.
    "2025": {
        "major": {
            "men":   {"W": 48000, "F": 24000, "SF": 13325, "QF": 8660, "R16": 5330, "R32": 3410, "R64": 1935, "Q": 1250},
            "women": {"W": 48000, "F": 24000, "SF": 13325, "QF": 8660, "R16": 5330, "R32": 3410, "R64": 1935, "Q": 1250},
        },
        "finals": {
            "men":   {"W": 52500, "F": 30000, "3RD": 21000, "4TH": 13500, "SF": 17250, "QF": 7688},
            "women": {"W": 52500, "F": 30000, "3RD": 21000, "4TH": 13500, "SF": 17250, "QF": 7688},
        },
        "p1": {
            "men":   {"W": 26000, "F": 13700, "SF": 7250, "QF": 4553, "R16": 3120, "R32": 2400, "R64": 1740, "Q": 1300},
            "women": {"W": 17000, "F": 9350,  "SF": 5100, "QF": 3506, "R16": 2125, "R32": 1105, "R64": 1105, "Q": 723},
        },
        "p2": {
            "men":   {"W": 12950, "F": 7600, "SF": 4200, "QF": 2670, "R16": 2000, "R32": 1390, "Q": 955},
            "women": {"W": 10000, "F": 5500, "SF": 3000, "QF": 2100, "R16": 1300, "R32": 875,  "Q": 463},
        },
    },
    # 2026+: Premier Padel Official Rulebook v2026/2, sección 8.2
    "2026_plus": {
        "major": {
            "men":   {"W": 48700, "F": 24350, "SF": 13525, "QF": 8790, "R16": 5409, "R32": 3460, "R64": 1965, "Q": 1274},
            "women": {"W": 48700, "F": 24350, "SF": 13525, "QF": 8790, "R16": 5409, "R32": 3460, "R64": 1965, "Q": 1274},
        },
        "finals": {
            "men":   {"W": 52500, "F": 30000, "3RD": 21000, "4TH": 13500, "SF": 17250, "QF": 7688},
            "women": {"W": 52500, "F": 30000, "3RD": 21000, "4TH": 13500, "SF": 17250, "QF": 7688},
        },
        "p1": {
            "men":   {"W": 26270, "F": 13917, "SF": 7340, "QF": 4630, "R16": 2705, "R32": 1980, "R64": 1305, "Q": 870},
            "women": {"W": 17000, "F": 9350,  "SF": 5100, "QF": 3506, "R16": 2125, "R32": 1105, "R64": 1105, "Q": 723},
        },
        "p2": {
            "men":   {"W": 13960, "F": 8205, "SF": 4515, "QF": 2875, "R16": 1950, "R32": 1305, "Q": 828},
            "women": {"W": 11000, "F": 6050, "SF": 3300, "QF": 2310, "R16": 1430, "R32": 963,  "Q": 509},
        },
    },
}

# Excepciones por torneo concreto (clave = tournament_key).
# - 2023-italy-major-women repartió €350.000 (2/3 de la escala FIP €525k) en el debut femenino.
# - P2 femeninos desde Asunción P2 2025 subieron de €100.000 a €110.000 (comunicado FIP 10/03/2025).
_WOMEN_P2_110K = {"W": 11000, "F": 6050, "SF": 3300, "QF": 2310, "R16": 1430, "R32": 963, "Q": 509}

TOURNAMENT_PRIZE_OVERRIDES: dict[str, dict[str, int]] = {
    "2023-italy-major-women": {
        "W": 31500, "F": 15750, "SF": 8750, "QF": 5688, "R16": 3500, "R32": 1969, "R64": 984, "Q": 547,
    },
    "2025-asuncion-p2-women": _WOMEN_P2_110K,
    "2025-valladolid-p2-women": _WOMEN_P2_110K,
    "2025-bordeaux-p2-women": _WOMEN_P2_110K,
    "2025-germany-p2-women": _WOMEN_P2_110K,
    "2025-newgiza-p2-women": _WOMEN_P2_110K,
}

SPONSOR_NOISE = (
    "qatar airways", "cupra", "ooredoo", "ooredo", "gnp", "bnl", "emaar",
    "lotto", "oysho", "motorola razr", "banco de chile", "andalucia",
    "comunidad de", "costa daurada", "premier padel", "season", "tour",
    "alpine", "greenweez", "betclic", "presented by belfius", "castello",
    "major", "finals", "p1", "p2",
)

CITY_CANONICAL_MAP = {
    "doha": "qatar",
    "catar": "qatar",
    "roma": "italy",
    "rome": "italy",
    "italia": "italy",
    "milan": "milano",
    "giza": "newgiza",
    "cairo": "newgiza",
    "el cairo": "newgiza",
    "dusseldorf": "germany",
    "alemania": "germany",
    "nokia": "finland",
    "finlandia": "finland",
    "burdeos": "bordeaux",
    "bruselas": "brussels",
    "seville": "sevilla",
    "genoa": "genova",
    "acapulco": "mexico",
    "monterrey": "mexico",
    "kuwait city": "kuwait",
    "barcelona": "finals",
    "argentina": "mendoza",
    "santiago de chile": "santiago",
    "riad": "riyadh",
    "dubai": "dubai",
}

_last_request_ts = 0.0


def strip_accents_lower(text: str) -> str:
    s = unicodedata.normalize("NFKD", text or "")
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    return re.sub(r"[^a-zA-Z0-9\s]", " ", s).lower()


def canonical_tournament_slug(name: str, level: str) -> str:
    if level == "finals":
        return "finals"
    s = strip_accents_lower(name)
    s = re.sub(r"\b20\d{2}\b", " ", s)
    for noise in SPONSOR_NOISE:
        s = re.sub(rf"\b{re.escape(noise)}\b", " ", s)
    s = " ".join(s.split())
    if s in CITY_CANONICAL_MAP:
        s = CITY_CANONICAL_MAP[s]
    else:
        for city, canon in CITY_CANONICAL_MAP.items():
            if re.search(rf"\b{re.escape(city)}\b", s):
                s = canon
                break
    slug = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return f"{slug or 'event'}-{level}"


def clean_tournament_display_name(raw_name: str, level: str) -> str:
    name = " ".join((raw_name or "").split())
    name = re.sub(r"\s+20\d{2}$", "", name).strip()
    if not name:
        return f"Premier Padel {level.upper()}"
    return name


def get_prize_eur(
    season: int,
    level: str,
    category: str,
    round_code: str,
    tournament_key: str | None = None,
) -> int:
    if tournament_key and tournament_key in TOURNAMENT_PRIZE_OVERRIDES:
        override_map = TOURNAMENT_PRIZE_OVERRIDES[tournament_key]
        if round_code in override_map:
            return int(override_map[round_code])
    yr = int(season)
    if yr <= 2022:
        era = "2022"
    elif yr <= 2024:
        era = "2023_2024"
    elif yr == 2025:
        era = "2025"
    else:
        era = "2026_plus"
    tier_map = PRIZE_TABLES.get(era, PRIZE_TABLES["2026_plus"]).get(level, {})
    cat_map = tier_map.get(category, {})
    return int(cat_map.get(round_code, 0))


def load_api_token() -> str:
    token = os.environ.get("PADEL_API_TOKEN", "").strip()
    if token:
        return token

    env_file = BASE_DIR / ".env"
    if env_file.exists():
        for raw_line in env_file.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            key, val = line.split("=", 1)
            if key.strip() == "PADEL_API_TOKEN":
                token = val.strip().strip('"').strip("'")
                if token and token != "pega_aqui_tu_token_de_padelapi":
                    return token

    print(
        "ERROR: No se encontró PADEL_API_TOKEN.\n"
        "Defínelo en .env o como variable de entorno / Secret en GitHub Actions.",
        file=sys.stderr,
    )
    sys.exit(1)


def throttled_get(url: str, token: str, params: dict | None = None, min_interval: float = 6.5) -> dict:
    global _last_request_ts
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}

    while True:
        elapsed = time.monotonic() - _last_request_ts
        if _last_request_ts > 0 and elapsed < min_interval:
            time.sleep(min_interval - elapsed)

        _last_request_ts = time.monotonic()
        resp = requests.get(
            url,
            headers=headers,
            params=params or {},
            timeout=25,
            allow_redirects=True,
        )

        if resp.status_code == 429:
            wait = int(resp.headers.get("Retry-After", "60"))
            print(f"  [429] Límite de peticiones alcanzado. Esperando {wait + 1}s...")
            time.sleep(wait + 1)
            continue

        if resp.status_code == 401:
            print("ERROR 401: Token inválido o caducado.", file=sys.stderr)
            sys.exit(1)

        if resp.status_code == 403:
            raise requests.HTTPError("403 Forbidden (posible límite de histórico en plan Free)", response=resp)

        resp.raise_for_status()
        return resp.json()


def fetch_paginated(
    url: str,
    token: str,
    base_params: dict,
    label: str,
    min_interval: float = 6.5,
) -> list[dict]:
    items: list[dict] = []
    page = 1

    while True:
        params = {**base_params, "per_page": 50, "page": page}
        payload = throttled_get(url, token, params, min_interval=min_interval)
        batch = payload.get("data", [])
        items.extend(batch)

        meta = payload.get("meta") or {}
        links = payload.get("links") or {}
        last_page = meta.get("last_page")

        if last_page is not None:
            print(f"  {label}: página {page}/{last_page} ({len(batch)} registros)")
            done = page >= int(last_page)
        else:
            print(f"  {label}: página {page} ({len(batch)} registros)")
            done = (not links.get("next")) or (len(batch) < 50)

        if done:
            break
        page += 1

    return items


def init_earnings_schema(conn: sqlite3.Connection) -> None:
    conn.executescript("""
        CREATE TABLE IF NOT EXISTS players (
            id INTEGER PRIMARY KEY,
            name TEXT NOT NULL,
            short_name TEXT,
            category TEXT NOT NULL,
            nationality TEXT,
            side TEXT,
            age INTEGER,
            birthdate TEXT,
            is_retired INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS premier_earnings_tournaments (
            tournament_key TEXT PRIMARY KEY,
            padelapi_tournament_id INTEGER,
            season INTEGER NOT NULL,
            tournament TEXT NOT NULL,
            level TEXT NOT NULL CHECK (level IN ('major', 'finals', 'p1', 'p2')),
            category TEXT NOT NULL CHECK (category IN ('men', 'women')),
            start_date TEXT,
            end_date TEXT NOT NULL,
            draw_size INTEGER,
            matches_count INTEGER NOT NULL DEFAULT 0,
            source TEXT NOT NULL DEFAULT 'padelapi',
            synced_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS premier_earnings (
            tournament_key TEXT NOT NULL,
            player_id INTEGER NOT NULL,
            player_name TEXT NOT NULL,
            nationality TEXT,
            partner_id INTEGER,
            partner_name TEXT,
            round_reached TEXT NOT NULL CHECK (
                round_reached IN ('W', 'F', '3RD', '4TH', 'SF', 'QF', 'R16', 'R32', 'R64', 'Q')
            ),
            amount_eur INTEGER NOT NULL,
            played_match INTEGER NOT NULL DEFAULT 1,
            source TEXT NOT NULL DEFAULT 'padelapi',
            PRIMARY KEY (tournament_key, player_id),
            FOREIGN KEY (tournament_key) REFERENCES premier_earnings_tournaments(tournament_key) ON DELETE CASCADE,
            FOREIGN KEY (player_id) REFERENCES players(id)
        );

        CREATE INDEX IF NOT EXISTS idx_earnings_tournaments_lookup
        ON premier_earnings_tournaments (category, season, end_date);

        CREATE INDEX IF NOT EXISTS idx_earnings_player
        ON premier_earnings (player_id);

        CREATE TABLE IF NOT EXISTS premier_matches (
            match_key TEXT PRIMARY KEY,
            tournament_key TEXT NOT NULL,
            round_code TEXT NOT NULL CHECK (
                round_code IN ('F', '3RD', 'SF', 'QF', 'R16', 'R32', 'R64', 'Q')
            ),
            status TEXT NOT NULL CHECK (status IN ('finished', 'retired', 'walkover')),
            winner_1_id INTEGER NOT NULL,
            winner_2_id INTEGER NOT NULL,
            loser_1_id INTEGER NOT NULL,
            loser_2_id INTEGER NOT NULL,
            score TEXT,
            source TEXT NOT NULL DEFAULT 'padelapi',
            FOREIGN KEY (tournament_key) REFERENCES premier_earnings_tournaments(tournament_key) ON DELETE CASCADE
        );

        CREATE INDEX IF NOT EXISTS idx_premier_matches_tournament
        ON premier_matches (tournament_key);

        CREATE INDEX IF NOT EXISTS idx_premier_matches_w1 ON premier_matches (winner_1_id);
        CREATE INDEX IF NOT EXISTS idx_premier_matches_w2 ON premier_matches (winner_2_id);
        CREATE INDEX IF NOT EXISTS idx_premier_matches_l1 ON premier_matches (loser_1_id);
        CREATE INDEX IF NOT EXISTS idx_premier_matches_l2 ON premier_matches (loser_2_id);
    """)

    cols = {r[1] for r in conn.execute("PRAGMA table_info(players)").fetchall()}
    if "is_retired" not in cols:
        conn.execute("ALTER TABLE players ADD COLUMN is_retired INTEGER NOT NULL DEFAULT 0")


def normalize_match_round(match: dict, level: str) -> str | None:
    """Normaliza la ronda del partido a: F, 3RD, SF, QF, R16, R32, R64 o Q."""
    raw_label = str(
        match.get("round_name")
        or match.get("round_label")
        or match.get("stage")
        or match.get("round")
        or ""
    ).strip().lower()
    raw_round = match.get("round")
    draw = str(match.get("draw") or "main").strip().lower()

    if draw == "qualy":
        return "Q"

    if any(tok in raw_label for tok in ("3rd", "third", "bronze", "tercer")):
        return "3RD"

    if isinstance(raw_round, int) or (isinstance(raw_round, str) and raw_round.isdigit()):
        rnum = int(raw_round)
        if rnum == 1:
            return "F"
        if rnum == 2:
            return "SF"
        if rnum == 3 and level == "finals":
            return "3RD"
        if rnum == 4:
            return "QF"
        if rnum == 8:
            return "R16"
        if rnum == 16:
            return "R32"
        if rnum == 32:
            return "R64"

    if "final" in raw_label:
        if "semi" in raw_label:
            return "SF"
        if "quarter" in raw_label or "cuarto" in raw_label:
            return "QF"
        return "F"
    if "16" in raw_label or "octav" in raw_label:
        return "R16"
    if "32" in raw_label or "dieciseis" in raw_label:
        return "R32"
    if "64" in raw_label:
        return "R64"
    return None


def format_api_match_score(raw_score, winner_side: str, status: str) -> str:
    if status == "walkover":
        return "W.O."

    formatted = ""
    if isinstance(raw_score, list):
        loser_side = "team_2" if winner_side == "team_1" else "team_1"
        parts = []
        for s in raw_score:
            if isinstance(s, dict):
                w_val = s.get(winner_side)
                l_val = s.get(loser_side)
                if w_val is not None and l_val is not None:
                    parts.append(f"{w_val}-{l_val}")
            elif isinstance(s, str) and s.strip():
                parts.append(s.strip())
        formatted = " / ".join(parts)
    elif isinstance(raw_score, str):
        formatted = raw_score.strip()

    if status == "retired" and formatted and "(ret)" not in formatted.lower():
        formatted = f"{formatted} (ret)".strip()
    return formatted


def extract_draw_matches(
    matches: list[dict],
    level: str,
    category: str,
) -> list[dict]:
    """
    Extrae partidos individuales normalizados de cuadro principal (finished, retired, walkover),
    excluyendo byes, cancelados y partidos sin ganador válido.
    """
    parsed_matches = []
    sf_loser_ids: set[int] = set()

    for m in matches:
        m_cat = (m.get("category") or "").strip().lower()
        if m_cat and m_cat != category:
            continue
        draw = str(m.get("draw") or "main").strip().lower()
        if draw == "qualy":
            continue
        status_raw = (m.get("status") or "").strip().lower()
        if status_raw in ("cancelled", "not_played", "scheduled", "pending", "postponed", "bye", "live"):
            continue
        players_obj = m.get("players") or {}
        t1 = players_obj.get("team_1") or []
        t2 = players_obj.get("team_2") or []
        if len(t1) != 2 or len(t2) != 2:
            continue

        r_code = normalize_match_round(m, level)
        if not r_code or r_code == "Q":
            continue

        winner_side = (m.get("winner") or "").strip().lower()
        if winner_side not in ("team_1", "team_2"):
            continue

        if status_raw in ("walkover", "wo", "w.o."):
            norm_status = "walkover"
        elif status_raw in ("retired", "ret"):
            norm_status = "retired"
        elif status_raw in ("finished", "ended", "completed", ""):
            norm_status = "finished"
        else:
            continue

        win_pair = t1 if winner_side == "team_1" else t2
        lose_pair = t2 if winner_side == "team_1" else t1
        try:
            w1, w2 = int(win_pair[0]["id"]), int(win_pair[1]["id"])
            l1, l2 = int(lose_pair[0]["id"]), int(lose_pair[1]["id"])
        except (KeyError, TypeError, ValueError):
            continue
        if len({w1, w2, l1, l2}) != 4:
            continue

        score_str = format_api_match_score(m.get("score"), winner_side, norm_status)
        parsed_matches.append({
            "round_code": r_code,
            "status": norm_status,
            "winner_1_id": min(w1, w2),
            "winner_2_id": max(w1, w2),
            "loser_1_id": min(l1, l2),
            "loser_2_id": max(l1, l2),
            "score": score_str,
        })

        if r_code == "SF":
            sf_loser_ids.add(l1)
            sf_loser_ids.add(l2)

    if level == "finals" and sf_loser_ids:
        for pm in parsed_matches:
            if pm["round_code"] == "F":
                w_set = {pm["winner_1_id"], pm["winner_2_id"]}
                l_set = {pm["loser_1_id"], pm["loser_2_id"]}
                if w_set.issubset(sf_loser_ids) and l_set.issubset(sf_loser_ids):
                    pm["round_code"] = "3RD"

    return parsed_matches


def save_tournament_matches(
    conn: sqlite3.Connection,
    tkey: str,
    match_records: list[dict],
    source: str = "padelapi",
) -> int:
    with conn:
        conn.execute("DELETE FROM premier_matches WHERE tournament_key = ?", (tkey,))
        inserted = 0
        seen_keys: set[str] = set()
        for m in match_records:
            w1, w2 = int(m["winner_1_id"]), int(m["winner_2_id"])
            l1, l2 = int(m["loser_1_id"]), int(m["loser_2_id"])
            if len({w1, w2, l1, l2}) != 4:
                continue
            w_lo, w_hi = (w1, w2) if w1 < w2 else (w2, w1)
            l_lo, l_hi = (l1, l2) if l1 < l2 else (l2, l1)
            mkey = f"{tkey}|{m['round_code']}|{w_lo}_{w_hi}|{l_lo}_{l_hi}"
            if mkey in seen_keys:
                continue
            seen_keys.add(mkey)
            conn.execute(
                """
                INSERT OR REPLACE INTO premier_matches (
                    match_key, tournament_key, round_code, status,
                    winner_1_id, winner_2_id, loser_1_id, loser_2_id, score, source
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    mkey, tkey, m["round_code"], m["status"],
                    w_lo, w_hi, l_lo, l_hi, m.get("score") or "", source,
                ),
            )
            inserted += 1
    return inserted


def compute_draw_earnings(
    matches: list[dict],
    season: int,
    level: str,
    category: str,
    tournament_key: str | None = None,
) -> list[dict]:
    """
    Calcula las ganancias por jugador en un cuadro de Premier Padel siguiendo las reglas FIP:
    - Cada jugador cobra la ronda más avanzada alcanzada.
    - Un jugador retirado cobra la ronda en la que se retiró.
    - Un jugador que no jugó ningún partido real en el torneo (solo byes/W.O.) cobra 0 €.
    - En Barcelona Finals identifica automáticamente el partido por el 3.º/4.º puesto.
    """
    parsed_matches = []
    sf_loser_ids: set[int] = set()

    for m in matches:
        m_cat = (m.get("category") or "").strip().lower()
        if m_cat and m_cat != category:
            continue
        status = (m.get("status") or "").strip().lower()
        if status in ("cancelled", "not_played", "scheduled", "pending", "postponed"):
            continue
        players_obj = m.get("players") or {}
        t1 = players_obj.get("team_1") or []
        t2 = players_obj.get("team_2") or []
        if len(t1) != 2 or len(t2) != 2:
            continue

        r_code = normalize_match_round(m, level)
        if not r_code:
            continue

        winner_side = (m.get("winner") or "").strip().lower()
        if winner_side not in ("team_1", "team_2"):
            continue

        parsed_matches.append({
            "round": r_code,
            "status": status,
            "winner_side": winner_side,
            "team_1": t1,
            "team_2": t2,
        })

        if r_code == "SF":
            losers = t2 if winner_side == "team_1" else t1
            for p in losers:
                if p.get("id") is not None:
                    sf_loser_ids.add(int(p["id"]))

    # Detección de respaldo para el partido por el 3.º puesto en Finals
    if level == "finals" and sf_loser_ids:
        for pm in parsed_matches:
            if pm["round"] == "F":
                t1_ids = {int(p["id"]) for p in pm["team_1"] if p.get("id") is not None}
                t2_ids = {int(p["id"]) for p in pm["team_2"] if p.get("id") is not None}
                if t1_ids.issubset(sf_loser_ids) and t2_ids.issubset(sf_loser_ids):
                    pm["round"] = "3RD"

    player_state: dict[int, dict] = {}

    def record_player(p: dict, partner: dict, reached_code: str, played_real: bool) -> None:
        if p.get("id") is None:
            return
        pid = int(p["id"])
        pname = (p.get("name") or "").strip()
        pnat = (p.get("nationality") or "").strip().upper()
        partner_id = int(partner["id"]) if partner.get("id") is not None else None
        partner_name = (partner.get("name") or "").strip()

        cur = player_state.get(pid)
        if cur is None:
            player_state[pid] = {
                "player_id": pid,
                "player_name": pname,
                "nationality": pnat,
                "partner_id": partner_id,
                "partner_name": partner_name,
                "round_reached": reached_code,
                "played_match": played_real,
            }
            return

        cur["played_match"] = cur["played_match"] or played_real
        if ROUND_PRIORITY.get(reached_code, 0) > ROUND_PRIORITY.get(cur["round_reached"], 0):
            cur["round_reached"] = reached_code
            if partner_name:
                cur["partner_id"] = partner_id
                cur["partner_name"] = partner_name
        if not cur["nationality"] and pnat:
            cur["nationality"] = pnat

    for pm in parsed_matches:
        r_code = pm["round"]
        played_real = pm["status"] in ("finished", "retired")
        win_pair = pm["team_1"] if pm["winner_side"] == "team_1" else pm["team_2"]
        lose_pair = pm["team_2"] if pm["winner_side"] == "team_1" else pm["team_1"]

        if r_code == "F":
            win_round, lose_round = "W", "F"
        elif r_code == "3RD":
            win_round, lose_round = "3RD", "4TH"
        else:
            # Ganar un partido en SF/QF/R16/R32/R64 garantiza al menos la ronda siguiente
            next_map = {"SF": "F", "QF": "SF", "R16": "QF", "R32": "R16", "R64": "R32", "Q": "R32"}
            win_round, lose_round = next_map.get(r_code, r_code), r_code

        for idx in (0, 1):
            record_player(win_pair[idx], win_pair[1 - idx], win_round, played_real)
            record_player(lose_pair[idx], lose_pair[1 - idx], lose_round, played_real)

    results: list[dict] = []
    for entry in player_state.values():
        amt = (
            get_prize_eur(season, level, category, entry["round_reached"], tournament_key=tournament_key)
            if entry["played_match"]
            else 0
        )
        entry["amount_eur"] = amt
        results.append(entry)

    results.sort(key=lambda x: (-x["amount_eur"], -ROUND_PRIORITY.get(x["round_reached"], 0), x["player_name"]))
    return results


def save_tournament_earnings(
    conn: sqlite3.Connection,
    tkey: str,
    tid: int | None,
    season: int,
    tname: str,
    level: str,
    category: str,
    start_date: str,
    end_date: str,
    matches_count: int,
    entries: list[dict],
    source: str = "padelapi",
) -> None:
    now_iso = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    with conn:
        conn.execute(
            """
            INSERT INTO premier_earnings_tournaments (
                tournament_key, padelapi_tournament_id, season, tournament, level,
                category, start_date, end_date, draw_size, matches_count, source, synced_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(tournament_key) DO UPDATE SET
                padelapi_tournament_id = COALESCE(excluded.padelapi_tournament_id, premier_earnings_tournaments.padelapi_tournament_id),
                tournament = excluded.tournament,
                level = excluded.level,
                start_date = COALESCE(excluded.start_date, premier_earnings_tournaments.start_date),
                end_date = excluded.end_date,
                draw_size = excluded.draw_size,
                matches_count = excluded.matches_count,
                synced_at = excluded.synced_at
            """,
            (
                tkey, tid, season, tname, level, category,
                start_date, end_date, len(entries) // 2, matches_count, source, now_iso,
            ),
        )
        conn.execute("DELETE FROM premier_earnings WHERE tournament_key = ?", (tkey,))
        for e in entries:
            conn.execute(
                """
                INSERT INTO players (id, name, short_name, category, nationality, side, is_retired)
                VALUES (?, ?, NULL, ?, ?, NULL, 0)
                ON CONFLICT(id) DO UPDATE SET
                    name = COALESCE(NULLIF(players.name, ''), excluded.name),
                    nationality = COALESCE(NULLIF(players.nationality, ''), excluded.nationality)
                """,
                (e["player_id"], e["player_name"], category, e["nationality"]),
            )
            conn.execute(
                """
                INSERT OR REPLACE INTO premier_earnings (
                    tournament_key, player_id, player_name, nationality,
                    partner_id, partner_name, round_reached, amount_eur, played_match, source
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    tkey, e["player_id"], e["player_name"], e["nationality"],
                    e["partner_id"], e["partner_name"], e["round_reached"],
                    e["amount_eur"], 1 if e["played_match"] else 0, source,
                ),
            )


def sync_premier_earnings(
    conn: sqlite3.Connection,
    token: str,
    after_date: str,
    min_interval: float = 6.5,
    force: bool = False,
) -> None:
    today_iso = datetime.date.today().isoformat()
    print(f"Sincronizando earnings de Premier Padel desde {after_date} (intervalo {min_interval:.1f}s)...")

    try:
        tournaments = fetch_paginated(
            API_TOURNAMENTS_URL,
            token,
            {"level": ",".join(PREMIER_LEVELS), "after_date": after_date},
            "tournaments(earnings)",
            min_interval=min_interval,
        )
    except requests.RequestException as exc:
        print(f"  [Aviso] No se pudo consultar /api/tournaments ({exc}).")
        return

    synced_draws = 0
    skipped_draws = 0

    for t in tournaments:
        level = (t.get("level") or "").strip().lower()
        fmt = (t.get("format") or "pairs").strip().lower()
        t_status = (t.get("status") or "").strip().lower()
        tid = t.get("id")
        tname = clean_tournament_display_name(t.get("name") or "", level)
        start_date = (t.get("start_date") or "")[:10]
        end_date = (t.get("end_date") or start_date)[:10]

        if level not in PREMIER_LEVELS or fmt != "pairs" or not tid or not end_date:
            continue
        if t_status in ("cancelled", "postponed", "pending", "scheduled"):
            continue
        if end_date > today_iso and t_status != "finished":
            continue

        try:
            season = int(end_date[:4])
        except ValueError:
            continue

        slug = canonical_tournament_slug(tname, level)
        pending_cats = []
        for cat in CATEGORIES:
            tkey = f"{season}-{slug}-{cat}"
            if not force:
                exists = conn.execute(
                    """
                    SELECT 1 FROM premier_earnings_tournaments t
                    WHERE t.matches_count > 0
                      AND EXISTS (SELECT 1 FROM premier_matches m WHERE m.tournament_key = t.tournament_key)
                      AND (
                          t.tournament_key = ?
                          OR (
                              t.season = ? AND t.category = ? AND t.level = ?
                              AND ABS(julianday(t.end_date) - julianday(?)) <= 3
                          )
                      )
                    """,
                    (tkey, season, cat, level, end_date),
                ).fetchone()
                if exists:
                    skipped_draws += 1
                    continue
            pending_cats.append((cat, tkey))

        if not pending_cats:
            continue

        try:
            matches = fetch_paginated(
                f"{API_TOURNAMENTS_URL}/{int(tid)}/matches",
                token,
                {"draw": "main"},
                f"tournament/{tid}/main",
                min_interval=min_interval,
            )
        except requests.HTTPError as exc:
            print(f"  [Aviso] Torneo {tid} ({season} {tname}) bloqueado en el plan actual: {exc}")
            continue
        except requests.RequestException as exc:
            print(f"  [Aviso] Error de red en torneo {tid} ({tname}): {exc}")
            continue

        for cat, tkey in pending_cats:
            cat_matches = [m for m in matches if (m.get("category") or "").strip().lower() == cat]
            if not cat_matches:
                continue
            entries = compute_draw_earnings(cat_matches, season, level, cat, tournament_key=tkey)
            if not entries:
                continue
            save_tournament_earnings(
                conn, tkey, int(tid), season, tname, level, cat,
                start_date, end_date, len(cat_matches), entries, source="padelapi",
            )
            match_records = extract_draw_matches(cat_matches, level, cat)
            saved_m = save_tournament_matches(conn, tkey, match_records, source="padelapi")
            total_eur = sum(e["amount_eur"] for e in entries)
            synced_draws += 1
            print(
                f"  [+] {tkey}: {len(entries)} jugadores, {saved_m} partidos reales, "
                f"€{total_eur:,} repartidos"
            )

    print(f"-> Sync Earnings completado: {synced_draws} cuadros guardados, {skipped_draws} ya cacheados.")


def deduplicate_tournaments(conn: sqlite3.Connection) -> int:
    """
    Normaliza claves canónicas (quitando años redundantes como 2026-malaga-2026-p1-men)
    y elimina duplicados que correspondan al mismo torneo (misma clave canónica o mismo
    (season, category, level) con end_date a <= 3 días).
    En caso de colisión se prioriza source='padelapi' (IDs nativos de Padel API).
    """
    rows = conn.execute(
        """
        SELECT tournament_key, padelapi_tournament_id, season, tournament, level,
               category, start_date, end_date, draw_size, matches_count, source, synced_at
        FROM premier_earnings_tournaments
        ORDER BY season ASC, end_date ASC, tournament_key ASC
        """
    ).fetchall()

    if not rows:
        return 0

    def parse_dt(d: str) -> datetime.date | None:
        try:
            return datetime.date.fromisoformat((d or "")[:10])
        except ValueError:
            return None

    # Agrupar torneos equivalentes (misma clave canónica o mismo season/cat/level y fecha <= 3 días)
    groups: list[list[tuple]] = []
    for r in rows:
        tkey, tid, season, tname, level, cat, sdate, edate, dsize, mcount, src, synced = r
        canon_key = f"{season}-{canonical_tournament_slug(tname, level)}-{cat}"
        dt = parse_dt(edate)

        placed = False
        for grp in groups:
            g0 = grp[0]
            g_canon = f"{g0[2]}-{canonical_tournament_slug(g0[3], g0[4])}-{g0[5]}"
            same_canon = (canon_key == g_canon)
            same_slot = False
            if g0[2] == season and g0[5] == cat and g0[4] == level and dt and parse_dt(g0[7]):
                if abs((dt - parse_dt(g0[7])).days) <= 3:
                    same_slot = True
            if same_canon or same_slot:
                grp.append(r)
                placed = True
                break
        if not placed:
            groups.append([r])

    def winner_priority(r: tuple) -> tuple:
        tkey, tid, season, tname, level, cat, sdate, edate, dsize, mcount, src, synced = r
        canon_key = f"{season}-{canonical_tournament_slug(tname, level)}-{cat}"
        return (
            1 if src == "padelapi" else 0,
            1 if mcount > 0 else 0,
            1 if tkey == canon_key else 0,
            mcount,
        )

    removed_dupes = 0
    renamed_keys = 0

    with conn:
        for grp in groups:
            grp_sorted = sorted(grp, key=winner_priority, reverse=True)
            keep = grp_sorted[0]
            drop_list = grp_sorted[1:]

            tkey, tid, season, tname, level, cat, sdate, edate, dsize, mcount, src, synced = keep
            clean_name = clean_tournament_display_name(tname, level)
            target_key = f"{season}-{canonical_tournament_slug(clean_name, level)}-{cat}"

            # Eliminar primero los duplicados perdedores
            for d in drop_list:
                dkey = d[0]
                conn.execute("DELETE FROM premier_matches WHERE tournament_key = ?", (dkey,))
                conn.execute("DELETE FROM premier_earnings WHERE tournament_key = ?", (dkey,))
                conn.execute("DELETE FROM premier_earnings_tournaments WHERE tournament_key = ?", (dkey,))
                removed_dupes += 1

            # Renombrar el ganador si su clave tenía año redundante (ej. 2026-malaga-2026-p1-men -> 2026-malaga-p1-men)
            if tkey != target_key:
                conn.execute(
                    """
                    INSERT OR REPLACE INTO premier_earnings_tournaments (
                        tournament_key, padelapi_tournament_id, season, tournament, level,
                        category, start_date, end_date, draw_size, matches_count, source, synced_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (target_key, tid, season, clean_name, level, cat, sdate, edate, dsize, mcount, src, synced),
                )
                conn.execute(
                    "UPDATE premier_earnings SET tournament_key = ? WHERE tournament_key = ?",
                    (target_key, tkey),
                )
                old_matches = conn.execute(
                    """
                    SELECT match_key, round_code, status, winner_1_id, winner_2_id,
                           loser_1_id, loser_2_id, score, source
                    FROM premier_matches WHERE tournament_key = ?
                    """,
                    (tkey,),
                ).fetchall()
                conn.execute("DELETE FROM premier_matches WHERE tournament_key = ?", (tkey,))
                for _, rcode, st, w1, w2, l1, l2, sc, msrc in old_matches:
                    new_mkey = f"{target_key}|{rcode}|{w1}_{w2}|{l1}_{l2}"
                    conn.execute(
                        """
                        INSERT OR REPLACE INTO premier_matches (
                            match_key, tournament_key, round_code, status,
                            winner_1_id, winner_2_id, loser_1_id, loser_2_id, score, source
                        )
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        (new_mkey, target_key, rcode, st, w1, w2, l1, l2, sc, msrc),
                    )
                conn.execute("DELETE FROM premier_earnings_tournaments WHERE tournament_key = ?", (tkey,))
                renamed_keys += 1
            elif tname != clean_name:
                conn.execute(
                    "UPDATE premier_earnings_tournaments SET tournament = ? WHERE tournament_key = ?",
                    (clean_name, tkey),
                )

    if removed_dupes or renamed_keys:
        print(f"[OK] Limpieza de duplicados: {removed_dupes} cuadros duplicados eliminados, {renamed_keys} claves normalizadas.")
    return removed_dupes



# Resultados oficiales verificados del partido por el 3.º/4.º puesto en Premier Padel Finals
# (respaldo automático cuando Padel API omite el partido de consolación y deja a los 4 en 'SF')
KNOWN_FINALS_THIRD_PLACE = {
    (2024, "men"):   (("lebron", "di nenno"), ("gonzalez", "alonso")),
    (2024, "women"): (("brea", "virseda"), ("salazar", "castello")),
    (2025, "men"):   (("stupaczuk", "di nenno"), ("sanz", "navarro")),
    (2025, "women"): (("sanchez", "josemaria"), ("ustero", "araujo")),
    (2026, "men"):   (("galan", "chingotto"), ("stupaczuk", "sanz")),
    (2026, "women"): (("icardo", "jensen"), ("ortega", "araujo")),
}


def apply_finals_third_place_fixes(conn: sqlite3.Connection) -> int:
    """
    Si un cuadro de Premier Padel Finals (2024+) tiene 4 jugadores en 'SF' y ninguno en '3RD'/'4TH'
    (ocurre cuando Padel API solo trae 7 partidos sin el 3.º/4.º puesto), aplica el resultado oficial
    verificado de 3RD (€21.000) y 4TH (€13.500) preservando los player_id originales.
    """
    t_rows = conn.execute(
        """
        SELECT tournament_key, season, category
        FROM premier_earnings_tournaments
        WHERE level = 'finals'
        """
    ).fetchall()

    fixed_draws = 0
    for tkey, season, cat in t_rows:
        spec = KNOWN_FINALS_THIRD_PLACE.get((int(season), cat))
        if not spec:
            continue
        entries = conn.execute(
            """
            SELECT e.player_id, COALESCE(p.name, e.player_name), e.round_reached, e.played_match
            FROM premier_earnings e
            LEFT JOIN players p ON p.id = e.player_id
            WHERE e.tournament_key = ?
            """,
            (tkey,),
        ).fetchall()

        rounds_present = {r[2] for r in entries}
        has_3rd_match = bool(
            conn.execute(
                "SELECT 1 FROM premier_matches WHERE tournament_key = ? AND round_code = '3RD'",
                (tkey,),
            ).fetchone()
        )
        has_any_matches = bool(
            conn.execute(
                "SELECT 1 FROM premier_matches WHERE tournament_key = ?",
                (tkey,),
            ).fetchone()
        )

        if "3RD" in rounds_present and "4TH" in rounds_present:
            if has_any_matches and not has_3rd_match:
                third_ids = sorted(int(r[0]) for r in entries if r[2] == "3RD")
                fourth_ids = sorted(int(r[0]) for r in entries if r[2] == "4TH")
                if len(third_ids) == 2 and len(fourth_ids) == 2:
                    mkey = f"{tkey}|3RD|{third_ids[0]}_{third_ids[1]}|{fourth_ids[0]}_{fourth_ids[1]}"
                    with conn:
                        conn.execute(
                            """
                            INSERT OR IGNORE INTO premier_matches (
                                match_key, tournament_key, round_code, status,
                                winner_1_id, winner_2_id, loser_1_id, loser_2_id, score, source
                            )
                            VALUES (?, ?, '3RD', 'finished', ?, ?, ?, ?, '', 'verified_fix')
                            """,
                            (mkey, tkey, third_ids[0], third_ids[1], fourth_ids[0], fourth_ids[1]),
                        )
            continue

        sf_rows = [r for r in entries if r[2] == "SF"]
        if len(sf_rows) != 4:
            continue

        winners_kw, losers_kw = spec
        third_ids: list[int] = []
        fourth_ids: list[int] = []
        for pid, pname, _, played in sf_rows:
            norm = strip_accents_lower(pname)
            if any(kw in norm for kw in winners_kw):
                third_ids.append(int(pid))
            elif any(kw in norm for kw in losers_kw):
                fourth_ids.append(int(pid))

        if len(third_ids) == 2 and len(fourth_ids) == 2:
            third_ids.sort()
            fourth_ids.sort()
            amt_3rd = get_prize_eur(int(season), "finals", cat, "3RD")
            amt_4th = get_prize_eur(int(season), "finals", cat, "4TH")
            with conn:
                for pid in third_ids:
                    conn.execute(
                        "UPDATE premier_earnings SET round_reached = '3RD', amount_eur = ? WHERE tournament_key = ? AND player_id = ?",
                        (amt_3rd, tkey, pid),
                    )
                for pid in fourth_ids:
                    conn.execute(
                        "UPDATE premier_earnings SET round_reached = '4TH', amount_eur = ? WHERE tournament_key = ? AND player_id = ?",
                        (amt_4th, tkey, pid),
                    )
                conn.execute(
                    "UPDATE premier_earnings_tournaments SET matches_count = MAX(matches_count, 8) WHERE tournament_key = ?",
                    (tkey,),
                )
                if has_any_matches and not has_3rd_match:
                    mkey = f"{tkey}|3RD|{third_ids[0]}_{third_ids[1]}|{fourth_ids[0]}_{fourth_ids[1]}"
                    conn.execute(
                        """
                        INSERT OR IGNORE INTO premier_matches (
                            match_key, tournament_key, round_code, status,
                            winner_1_id, winner_2_id, loser_1_id, loser_2_id, score, source
                        )
                        VALUES (?, ?, '3RD', 'finished', ?, ?, ?, ?, '', 'verified_fix')
                        """,
                        (mkey, tkey, third_ids[0], third_ids[1], fourth_ids[0], fourth_ids[1]),
                    )
            fixed_draws += 1
            print(f"[OK] Finals 3.º/4.º puesto aplicado en {tkey} (3RD=€{amt_3rd:,}, 4TH=€{amt_4th:,}).")

    return fixed_draws


def recalculate_all_earnings(conn: sqlite3.Connection) -> None:
    rows = conn.execute(
        """
        SELECT e.tournament_key, e.player_id, e.round_reached, e.played_match,
               t.season, t.level, t.category
        FROM premier_earnings e
        JOIN premier_earnings_tournaments t ON t.tournament_key = e.tournament_key
        """
    ).fetchall()
    updated = 0
    with conn:
        for tkey, pid, rcode, played, season, level, cat in rows:
            amt = get_prize_eur(season, level, cat, rcode, tournament_key=tkey) if played else 0
            conn.execute(
                "UPDATE premier_earnings SET amount_eur = ? WHERE tournament_key = ? AND player_id = ?",
                (amt, tkey, pid),
            )
            updated += 1
    print(f"[OK] Recalculados {updated} registros de earnings con las tablas vigentes.")


def capture_2026_api_earnings_snapshot(token: str, min_interval: float = 6.5) -> None:
    """
    Opcional (plan Free): guarda la foto del ranking oficial type=earnings de Padel API
    antes de que la temporada 2027 lo reinicie a 0. Incluye Premier Padel + FIP Tour.
    """
    snapshot = {
        "captured_at": datetime.date.today().isoformat(),
        "note": "Padel API type=earnings snapshot (Premier Padel + FIP Tour season total)",
        "categories": {},
    }
    for cat in CATEGORIES:
        rows = fetch_paginated(
            API_RANKINGS_URL,
            token,
            {"type": "earnings", "category": cat},
            f"rankings(earnings/{cat})",
            min_interval=min_interval,
        )
        snapshot["categories"][cat] = rows
    API_SNAPSHOT_2026_PATH.parent.mkdir(parents=True, exist_ok=True)
    API_SNAPSHOT_2026_PATH.write_text(json.dumps(snapshot, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"-> Snapshot API type=earnings guardado en {API_SNAPSHOT_2026_PATH.relative_to(BASE_DIR)}")


def export_earnings_seed(conn: sqlite3.Connection) -> None:
    """Exporta un archivo semilla portable data/premier_earnings_seed.json para respaldar el backfill."""
    t_rows = conn.execute(
        """
        SELECT tournament_key, padelapi_tournament_id, season, tournament, level,
               category, start_date, end_date, draw_size, matches_count, source
        FROM premier_earnings_tournaments
        ORDER BY end_date ASC, tournament_key ASC
        """
    ).fetchall()
    e_rows = conn.execute(
        """
        SELECT tournament_key, player_id, player_name, nationality,
               partner_id, partner_name, round_reached, amount_eur, played_match, source
        FROM premier_earnings
        ORDER BY tournament_key ASC, amount_eur DESC, player_name ASC
        """
    ).fetchall()
    seed = {
        "exported_at": datetime.date.today().isoformat(),
        "tournaments": [list(r) for r in t_rows],
        "entries": [list(r) for r in e_rows],
    }
    SEED_PATH.parent.mkdir(parents=True, exist_ok=True)
    SEED_PATH.write_text(json.dumps(seed, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"-> Semilla exportada en {SEED_PATH.relative_to(BASE_DIR)} ({len(t_rows)} cuadros, {len(e_rows)} registros)")


def export_matches_seed(conn: sqlite3.Connection) -> None:
    """Exporta respaldo portable de partidos individuales en data/premier_matches_seed.json."""
    m_rows = conn.execute(
        """
        SELECT match_key, tournament_key, round_code, status,
               winner_1_id, winner_2_id, loser_1_id, loser_2_id, score, source
        FROM premier_matches
        ORDER BY tournament_key ASC, match_key ASC
        """
    ).fetchall()
    if not m_rows:
        return
    seed = {
        "exported_at": datetime.date.today().isoformat(),
        "matches": [list(r) for r in m_rows],
    }
    MATCHES_SEED_PATH.parent.mkdir(parents=True, exist_ok=True)
    MATCHES_SEED_PATH.write_text(json.dumps(seed, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"-> Semilla de partidos exportada en {MATCHES_SEED_PATH.relative_to(BASE_DIR)} ({len(m_rows)} partidos)")


def load_matches_seed_if_needed(conn: sqlite3.Connection) -> None:
    if not MATCHES_SEED_PATH.exists():
        return
    existing = conn.execute("SELECT COUNT(*) FROM premier_matches").fetchone()[0]
    if existing > 0:
        return
    data = json.loads(MATCHES_SEED_PATH.read_text(encoding="utf-8"))
    with conn:
        for m in data.get("matches", []):
            conn.execute(
                """
                INSERT OR IGNORE INTO premier_matches (
                    match_key, tournament_key, round_code, status,
                    winner_1_id, winner_2_id, loser_1_id, loser_2_id, score, source
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                tuple(m),
            )
    print(f"[OK] Semilla de partidos cargada desde {MATCHES_SEED_PATH.relative_to(BASE_DIR)}")


def load_earnings_seed_if_needed(conn: sqlite3.Connection) -> None:
    if not SEED_PATH.exists():
        return
    existing = conn.execute("SELECT COUNT(*) FROM premier_earnings_tournaments").fetchone()[0]
    if existing > 0:
        return
    data = json.loads(SEED_PATH.read_text(encoding="utf-8"))
    now_iso = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    with conn:
        for t in data.get("tournaments", []):
            conn.execute(
                """
                INSERT OR IGNORE INTO premier_earnings_tournaments (
                    tournament_key, padelapi_tournament_id, season, tournament, level,
                    category, start_date, end_date, draw_size, matches_count, source, synced_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (*t, now_iso),
            )
        for e in data.get("entries", []):
            tkey, pid, pname, nat, partner_id, partner_name, rcode, amt, played, src = e
            cat_row = conn.execute(
                "SELECT category FROM premier_earnings_tournaments WHERE tournament_key = ?", (tkey,)
            ).fetchone()
            cat = cat_row[0] if cat_row else "men"
            conn.execute(
                """
                INSERT OR IGNORE INTO players (id, name, short_name, category, nationality, side, is_retired)
                VALUES (?, ?, NULL, ?, ?, NULL, 0)
                """,
                (pid, pname, cat, nat),
            )
            conn.execute(
                """
                INSERT OR REPLACE INTO premier_earnings (
                    tournament_key, player_id, player_name, nationality,
                    partner_id, partner_name, round_reached, amount_eur, played_match, source
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (tkey, pid, pname, nat, partner_id, partner_name, rcode, amt, played, src),
            )
    print(f"[OK] Semilla de earnings cargada desde {SEED_PATH.relative_to(BASE_DIR)}")


def export_earnings_json(conn: sqlite3.Connection) -> None:
    """
    Exporta docs/data/earnings.json en formato columnar/normalizado muy compacto:
    - tournaments: [{k, s, n, l, c, d}]
    - players: {id: {n, c, nat, ret}}
    - entries: [[tIdx, playerId, roundCode, amountEur, partnerName], ...]
    """
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    t_rows = conn.execute(
        """
        SELECT tournament_key, season, tournament, level, category, end_date
        FROM premier_earnings_tournaments
        ORDER BY end_date DESC, season DESC, tournament ASC
        """
    ).fetchall()

    tournaments_out = []
    tkey_to_idx: dict[str, int] = {}
    seasons_set: set[int] = set()
    latest_date = ""

    for idx, (tkey, season, tname, level, cat, edate) in enumerate(t_rows):
        tkey_to_idx[tkey] = idx
        seasons_set.add(int(season))
        if edate and edate > latest_date:
            latest_date = edate
        tournaments_out.append({
            "k": tkey,
            "s": int(season),
            "n": tname,
            "l": level,
            "c": cat,
            "d": edate,
        })

    players_out: dict[str, dict] = {}
    entries_out: list[list] = []

    rows = conn.execute(
        """
        SELECT
            e.tournament_key,
            e.player_id,
            COALESCE(p.name, e.player_name) AS display_name,
            UPPER(COALESCE(NULLIF(p.nationality, ''), e.nationality, '')) AS nat,
            COALESCE(p.is_retired, 0) AS is_retired,
            t.category,
            e.round_reached,
            e.amount_eur,
            COALESCE(pp.name, e.partner_name, '') AS partner_name
        FROM premier_earnings e
        JOIN premier_earnings_tournaments t ON t.tournament_key = e.tournament_key
        LEFT JOIN players p ON p.id = e.player_id
        LEFT JOIN players pp ON pp.id = e.partner_id
        WHERE e.amount_eur > 0
        ORDER BY t.end_date DESC, e.amount_eur DESC, display_name ASC
        """
    ).fetchall()

    for tkey, pid, dname, nat, is_ret, cat, rcode, amt, partner_name in rows:
        t_idx = tkey_to_idx.get(tkey)
        if t_idx is None:
            continue
        pid_str = str(int(pid))
        if pid_str not in players_out:
            players_out[pid_str] = {
                "n": dname,
                "c": cat,
                "nat": nat,
                "ret": 1 if is_ret else 0,
            }
        entries_out.append([t_idx, int(pid), rcode, int(amt), partner_name])

    payload = {
        "updated_at": latest_date or datetime.date.today().isoformat(),
        "currency": "EUR",
        "seasons": sorted(seasons_set, reverse=True),
        "total_tournaments": len(tournaments_out),
        "tournaments": tournaments_out,
        "players": players_out,
        "entries": entries_out,
    }
    EARNINGS_JSON.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    size_kb = EARNINGS_JSON.stat().st_size / 1024.0
    print(
        f"-> Exportado {EARNINGS_JSON.relative_to(BASE_DIR)} "
        f"({len(tournaments_out)} cuadros, {len(players_out)} jugadores, {len(entries_out)} premios, {size_kb:.1f} KB)"
    )


def export_matches_json(conn: sqlite3.Connection) -> None:
    """
    Exporta docs/data/matches.json con el resumen W-L por torneo y jugador (solo cuadro principal):
    - Cuenta finished + retired como victorias/derrotas reales; guarda walkovers aparte (woW, woL).
    - Formato compacto:
      - tournaments: [{k, s, n, l, c, d}]
      - players: {id: {n, c, nat, ret}}
      - entries: [[tIdx, playerId, wins, losses, woWins, woLosses, roundCode, partnerName], ...]
    """
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    t_rows = conn.execute(
        """
        SELECT t.tournament_key, t.season, t.tournament, t.level, t.category, t.end_date
        FROM premier_earnings_tournaments t
        WHERE EXISTS (SELECT 1 FROM premier_matches m WHERE m.tournament_key = t.tournament_key)
        ORDER BY t.end_date DESC, t.season DESC, t.tournament ASC
        """
    ).fetchall()

    if not t_rows:
        return

    tournaments_out = []
    tkey_to_idx: dict[str, int] = {}
    tkey_cat: dict[str, str] = {}
    seasons_set: set[int] = set()
    latest_date = ""

    for idx, (tkey, season, tname, level, cat, edate) in enumerate(t_rows):
        tkey_to_idx[tkey] = idx
        tkey_cat[tkey] = cat
        seasons_set.add(int(season))
        if edate and edate > latest_date:
            latest_date = edate
        tournaments_out.append({
            "k": tkey,
            "s": int(season),
            "n": tname,
            "l": level,
            "c": cat,
            "d": edate,
        })

    # Metadatos de jugadores desde players y premier_earnings (para nombre/bandera/ronda/pareja)
    player_info: dict[int, tuple[str, str, int]] = {}
    for pid, name, nat, is_ret in conn.execute(
        "SELECT id, name, UPPER(COALESCE(nationality, '')), COALESCE(is_retired, 0) FROM players"
    ).fetchall():
        player_info[int(pid)] = (name or f"Player #{pid}", nat or "", 1 if is_ret else 0)

    earn_lookup: dict[tuple[str, int], tuple[str, str]] = {}
    for tkey, pid, rcode, pname, partner_name in conn.execute(
        """
        SELECT e.tournament_key, e.player_id, e.round_reached,
               COALESCE(p.name, e.player_name),
               COALESCE(pp.name, e.partner_name, '')
        FROM premier_earnings e
        LEFT JOIN players p ON p.id = e.player_id
        LEFT JOIN players pp ON pp.id = e.partner_id
        """
    ).fetchall():
        earn_lookup[(tkey, int(pid))] = (rcode, partner_name or "")
        if int(pid) not in player_info and pname:
            player_info[int(pid)] = (pname, "", 0)

    # Agregar partidos reales (finished + retired) y W.O. por (tournament_key, player_id)
    agg: dict[tuple[str, int], dict] = {}
    total_real_matches = 0

    def ensure_rec(tkey: str, pid: int, partner_id: int) -> dict:
        key = (tkey, pid)
        rec = agg.get(key)
        if rec is None:
            rec = {
                "w": 0, "l": 0, "wo_w": 0, "wo_l": 0,
                "best_round": "", "partner_id": partner_id,
            }
            agg[key] = rec
        return rec

    next_round_map = {"F": "W", "3RD": "3RD", "SF": "F", "QF": "SF", "R16": "QF", "R32": "R16", "R64": "R32"}
    lose_round_map = {"F": "F", "3RD": "4TH", "SF": "SF", "QF": "QF", "R16": "R16", "R32": "R32", "R64": "R64"}

    m_rows = conn.execute(
        """
        SELECT tournament_key, round_code, status, winner_1_id, winner_2_id, loser_1_id, loser_2_id
        FROM premier_matches
        """
    ).fetchall()

    for tkey, rcode, status, w1, w2, l1, l2 in m_rows:
        if tkey not in tkey_to_idx:
            continue
        is_real = status in ("finished", "retired")
        if is_real:
            total_real_matches += 1

        w_reached = next_round_map.get(rcode, rcode)
        l_reached = lose_round_map.get(rcode, rcode)

        for pid, partner_id in ((int(w1), int(w2)), (int(w2), int(w1))):
            rec = ensure_rec(tkey, pid, partner_id)
            if is_real:
                rec["w"] += 1
            else:
                rec["wo_w"] += 1
            if ROUND_PRIORITY.get(w_reached, 0) > ROUND_PRIORITY.get(rec["best_round"], 0):
                rec["best_round"] = w_reached

        for pid, partner_id in ((int(l1), int(l2)), (int(l2), int(l1))):
            rec = ensure_rec(tkey, pid, partner_id)
            if is_real:
                rec["l"] += 1
            else:
                rec["wo_l"] += 1
            if ROUND_PRIORITY.get(l_reached, 0) > ROUND_PRIORITY.get(rec["best_round"], 0):
                rec["best_round"] = l_reached

    players_out: dict[str, dict] = {}
    entries_out: list[list] = []

    for (tkey, pid), rec in sorted(
        agg.items(),
        key=lambda kv: (tkey_to_idx[kv[0][0]], -(kv[1]["w"]), kv[1]["l"], kv[0][1]),
    ):
        if rec["w"] == 0 and rec["l"] == 0:
            continue
        t_idx = tkey_to_idx[tkey]
        cat = tkey_cat[tkey]
        pid_str = str(pid)
        if pid_str not in players_out:
            dname, nat, is_ret = player_info.get(pid, (f"Player #{pid}", "", 0))
            players_out[pid_str] = {"n": dname, "c": cat, "nat": nat, "ret": is_ret}

        e_round, e_partner = earn_lookup.get((tkey, pid), ("", ""))
        rcode_out = e_round or rec["best_round"] or "R32"
        partner_name = e_partner or player_info.get(rec["partner_id"], ("", "", 0))[0]
        entries_out.append([
            t_idx, pid, rec["w"], rec["l"], rec["wo_w"], rec["wo_l"], rcode_out, partner_name
        ])

    payload = {
        "updated_at": latest_date or datetime.date.today().isoformat(),
        "seasons": sorted(seasons_set, reverse=True),
        "total_tournaments": len(tournaments_out),
        "total_matches": total_real_matches,
        "tournaments": tournaments_out,
        "players": players_out,
        "entries": entries_out,
    }
    MATCHES_JSON.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    size_kb = MATCHES_JSON.stat().st_size / 1024.0
    print(
        f"-> Exportado {MATCHES_JSON.relative_to(BASE_DIR)} "
        f"({len(tournaments_out)} cuadros, {total_real_matches} partidos reales, "
        f"{len(players_out)} jugadores, {len(entries_out)} registros, {size_kb:.1f} KB)"
    )


def main() -> None:
    parser = argparse.ArgumentParser(description="Sincroniza y exporta earnings torneo a torneo de Premier Padel.")
    parser.add_argument("--backfill", action="store_true", help="Descarga histórico completo desde --from-season (requiere plan Plus/Pro).")
    parser.add_argument("--from-season", type=int, default=2022, help="Año inicial para --backfill (por defecto 2022).")
    parser.add_argument("--rpm", type=float, default=9.0, help="Peticiones por minuto (9 para Free, 50 para Plus).")
    parser.add_argument("--force", action="store_true", help="Re-descarga cuadros aunque ya estén cacheados.")
    parser.add_argument("--recalculate", action="store_true", help="Recalcula los importes en EUR sin llamar a la API.")
    parser.add_argument("--export-seed", action="store_true", help="Guarda data/premier_earnings_seed.json tras sincronizar.")
    parser.add_argument("--snapshot-2026-api", action="store_true", help="Guarda foto gratuita actual de type=earnings (Premier + FIP).")
    args = parser.parse_args()

    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    init_earnings_schema(conn)
    load_earnings_seed_if_needed(conn)
    load_matches_seed_if_needed(conn)

    if args.recalculate:
        deduplicate_tournaments(conn)
        apply_finals_third_place_fixes(conn)
        recalculate_all_earnings(conn)
        export_earnings_seed(conn)
        export_matches_seed(conn)
        export_earnings_json(conn)
        export_matches_json(conn)
        conn.close()
        return

    token = load_api_token()
    min_interval = max(1.1, 60.0 / max(args.rpm, 1.0))

    if args.snapshot_2026_api:
        capture_2026_api_earnings_snapshot(token, min_interval=min_interval)

    if args.backfill:
        after_date = f"{args.from_season}-01-01"
    else:
        after_date = (datetime.date.today() - datetime.timedelta(days=FREE_WINDOW_DAYS)).isoformat()

    sync_premier_earnings(conn, token, after_date=after_date, min_interval=min_interval, force=args.force)
    deduplicate_tournaments(conn)
    apply_finals_third_place_fixes(conn)

    if args.export_seed or args.backfill:
        export_earnings_seed(conn)
        export_matches_seed(conn)

    export_earnings_json(conn)
    export_matches_json(conn)
    conn.close()


if __name__ == "__main__":
    main()
