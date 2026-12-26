import argparse
import datetime
import json
import os
import sqlite3
import sys
import time
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent))
from build_premier_seed import (
    SEED_PATH,
    canonical_tournament_slug,
    export_trophies_json,
    init_trophies_schema,
    load_seed_into_db,
)

API_BASE_URL = "https://padelapi.org/api"
API_RANKINGS_URL = f"{API_BASE_URL}/rankings"
API_PLAYERS_URL = f"{API_BASE_URL}/players"
API_TOURNAMENTS_URL = f"{API_BASE_URL}/tournaments"

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "data" / "padel.db"
OUT_DIR = BASE_DIR / "docs" / "data"

RANKING_TYPES = ("official", "race")
CATEGORIES = ("men", "women")
PREMIER_LEVELS = ("major", "finals", "p1", "p2")
VALID_FINAL_STATUSES = ("finished", "retired", "walkover")
FREE_WINDOW_DAYS = 165  # Margen seguro dentro de la ventana gratuita de 6 meses
SEED_COMPLETE_THROUGH_SEASON = 2026
MIN_INTERVAL_SEC = 6.5  # Límite Free: 10 req/min -> margen seguro

_last_request_ts = 0.0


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
        "Crea un archivo .env en la raíz del proyecto con:\n"
        "PADEL_API_TOKEN=tu_token_real\n"
        "o defínelo como variable de entorno.",
        file=sys.stderr,
    )
    sys.exit(1)


def throttled_get(url: str, token: str, params: dict | None = None) -> dict:
    global _last_request_ts
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}

    while True:
        elapsed = time.monotonic() - _last_request_ts
        if _last_request_ts > 0 and elapsed < MIN_INTERVAL_SEC:
            time.sleep(MIN_INTERVAL_SEC - elapsed)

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
            print("ERROR 401: Token inválido o caducado. Revisa tu PADEL_API_TOKEN.", file=sys.stderr)
            sys.exit(1)

        resp.raise_for_status()
        return resp.json()


def init_db(conn: sqlite3.Connection) -> None:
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

        CREATE TABLE IF NOT EXISTS ranking_snapshots (
            snapshot_date TEXT NOT NULL,
            ranking_type TEXT NOT NULL,
            category TEXT NOT NULL,
            player_id INTEGER NOT NULL,
            ranking INTEGER NOT NULL,
            points INTEGER NOT NULL,
            PRIMARY KEY (snapshot_date, ranking_type, category, player_id),
            FOREIGN KEY (player_id) REFERENCES players(id)
        );

        CREATE INDEX IF NOT EXISTS idx_snapshots_lookup
        ON ranking_snapshots (category, ranking_type, snapshot_date);
    """)

    existing_cols = {
        row[1] for row in conn.execute("PRAGMA table_info(players)").fetchall()
    }
    if "age" not in existing_cols:
        conn.execute("ALTER TABLE players ADD COLUMN age INTEGER")
    if "birthdate" not in existing_cols:
        conn.execute("ALTER TABLE players ADD COLUMN birthdate TEXT")
    if "is_retired" not in existing_cols:
        conn.execute("ALTER TABLE players ADD COLUMN is_retired INTEGER NOT NULL DEFAULT 0")

    init_trophies_schema(conn)


def parse_age(raw_age, raw_birthdate) -> int | None:
    if raw_age is not None and str(raw_age).strip() != "":
        try:
            val = int(float(raw_age))
            if 10 <= val <= 90:
                return val
        except (ValueError, TypeError):
            pass

    if raw_birthdate:
        text = str(raw_birthdate).strip()[:10]
        for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y"):
            try:
                bdate = datetime.datetime.strptime(text, fmt).date()
                today = datetime.date.today()
                val = today.year - bdate.year - ((today.month, today.day) < (bdate.month, bdate.day))
                if 10 <= val <= 90:
                    return val
            except ValueError:
                continue

    return None


def extract_age_fields(record: dict) -> tuple[int | None, str | None]:
    nested = record.get("player") if isinstance(record.get("player"), dict) else {}
    birthdate = (
        record.get("birthdate")
        or record.get("birth_date")
        or record.get("date_of_birth")
        or record.get("dob")
        or nested.get("birthdate")
        or nested.get("birth_date")
        or nested.get("date_of_birth")
        or nested.get("dob")
        or None
    )
    raw_age = record.get("age") if record.get("age") is not None else nested.get("age")
    age = parse_age(raw_age, birthdate)
    return age, (str(birthdate)[:10] if birthdate else None)


def fetch_paginated(
    url: str,
    token: str,
    base_params: dict,
    label: str,
    max_pages: int | None = None,
) -> list[dict]:
    items: list[dict] = []
    page = 1

    while True:
        params = {**base_params, "per_page": 50, "page": page}
        payload = throttled_get(url, token, params)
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

        if done or (max_pages is not None and page >= max_pages):
            break
        page += 1

    return items


def save_snapshot(
    conn: sqlite3.Connection,
    rows: list[dict],
    ranking_type: str,
    category: str,
) -> int:
    fallback_date = datetime.date.today().isoformat()
    ages_found = 0

    with conn:
        for r in rows:
            if r.get("id") is None or r.get("ranking") is None:
                continue

            snapshot_date = r.get("date") or fallback_date
            raw_points = r.get("points")
            points = int(round(float(raw_points))) if isinstance(raw_points, (int, float)) else 0
            age, birthdate = extract_age_fields(r)
            if age is not None:
                ages_found += 1

            conn.execute("""
                INSERT INTO players (id, name, short_name, category, nationality, side, age, birthdate, is_retired)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    short_name = excluded.short_name,
                    nationality = excluded.nationality,
                    side = excluded.side,
                    age = COALESCE(excluded.age, players.age),
                    birthdate = COALESCE(excluded.birthdate, players.birthdate),
                    is_retired = 0
            """, (
                int(r["id"]),
                r.get("name") or "",
                r.get("short_name"),
                category,
                r.get("nationality"),
                r.get("side"),
                age,
                birthdate,
            ))

            conn.execute("""
                INSERT OR REPLACE INTO ranking_snapshots
                (snapshot_date, ranking_type, category, player_id, ranking, points)
                VALUES (?, ?, ?, ?, ?, ?)
            """, (
                snapshot_date,
                ranking_type,
                category,
                int(r["id"]),
                int(r["ranking"]),
                points,
            ))

    return ages_found


def enrich_ages_from_players_endpoint(
    conn: sqlite3.Connection,
    token: str,
    max_pages: int | None = None,
) -> None:
    missing = conn.execute("SELECT COUNT(*) FROM players WHERE id > 0 AND age IS NULL").fetchone()[0]
    if missing == 0:
        return

    print(f"Faltan edades en {missing} jugadores activos. Consultando /api/players...")
    try:
        rows = fetch_paginated(API_PLAYERS_URL, token, {}, "players", max_pages=max_pages)
    except requests.RequestException as exc:
        print(f"  Aviso: no se pudo consultar /api/players ({exc}). Se continúa sin enriquecer.")
        return

    updated = 0
    with conn:
        for r in rows:
            if r.get("id") is None:
                continue
            age, birthdate = extract_age_fields(r)
            if age is None and birthdate is None:
                continue
            cur = conn.execute("""
                UPDATE players
                SET age = COALESCE(?, age),
                    birthdate = COALESCE(?, birthdate)
                WHERE id = ?
            """, (age, birthdate, int(r["id"])))
            if cur.rowcount > 0:
                updated += 1

    print(f"-> Edades completadas desde /api/players: {updated} jugadores actualizados.")


def export_latest_json(
    conn: sqlite3.Connection,
    ranking_type: str,
    category: str,
) -> None:
    dates = [
        row[0] for row in conn.execute("""
            SELECT DISTINCT snapshot_date
            FROM ranking_snapshots
            WHERE ranking_type = ? AND category = ?
            ORDER BY snapshot_date DESC
            LIMIT 2
        """, (ranking_type, category)).fetchall()
    ]
    if not dates:
        return

    latest_date = dates[0]
    prev_date = dates[1] if len(dates) > 1 else None

    rows = conn.execute("""
        SELECT
            cur.ranking,
            cur.points,
            p.id,
            p.name,
            p.short_name,
            p.nationality,
            p.side,
            CASE WHEN prev.ranking IS NOT NULL THEN prev.ranking - cur.ranking ELSE NULL END AS ranking_diff,
            CASE WHEN prev.points IS NOT NULL THEN cur.points - prev.points ELSE NULL END AS points_diff,
            p.age,
            p.birthdate
        FROM ranking_snapshots cur
        JOIN players p ON p.id = cur.player_id
        LEFT JOIN ranking_snapshots prev
            ON prev.player_id = cur.player_id
            AND prev.ranking_type = cur.ranking_type
            AND prev.category = cur.category
            AND prev.snapshot_date = ?
        WHERE cur.snapshot_date = ?
          AND cur.ranking_type = ?
          AND cur.category = ?
        ORDER BY cur.ranking ASC, cur.points DESC, p.name ASC
    """, (prev_date, latest_date, ranking_type, category)).fetchall()

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    output = {
        "updated_at": latest_date,
        "previous_snapshot": prev_date,
        "type": ranking_type,
        "category": category,
        "total": len(rows),
        "players": [
            {
                "ranking": r[0],
                "points": r[1],
                "id": r[2],
                "name": r[3],
                "short_name": r[4],
                "nationality": r[5],
                "side": r[6],
                "ranking_diff": r[7],
                "points_diff": r[8],
                "age": r[9] if r[9] is not None else parse_age(None, r[10]),
                "birthdate": r[10],
            }
            for r in rows
        ],
    }

    out_file = OUT_DIR / f"ranking_{ranking_type}_{category}.json"
    out_file.write_text(json.dumps(output, ensure_ascii=False), encoding="utf-8")
    print(f"-> Exportado {out_file.relative_to(BASE_DIR)} ({len(rows)} jugadores, fecha {latest_date})")


def export_history_json(
    conn: sqlite3.Connection,
    ranking_type: str,
    category: str,
) -> None:
    """
    Exporta el historial semanal real desde ranking_snapshots para las gráficas de evolución:
    - race: todas las semanas de la temporada activa (todos los jugadores que aparezcan en Race).
    - official: últimas 52 semanas móviles (todos los jugadores con snapshot en la ventana).
    Formato compacto: {updated_at, type, category, dates: [...], players: {id: [[dateIdx, rank, pts], ...]}}
    """
    latest_row = conn.execute(
        """
        SELECT MAX(snapshot_date)
        FROM ranking_snapshots
        WHERE ranking_type = ? AND category = ?
        """,
        (ranking_type, category),
    ).fetchone()
    if not latest_row or not latest_row[0]:
        return
    latest_date = latest_row[0]

    if ranking_type == "race":
        active_year = latest_date[:4]
        dates = [
            row[0]
            for row in conn.execute(
                """
                SELECT DISTINCT snapshot_date
                FROM ranking_snapshots
                WHERE ranking_type = ? AND category = ?
                  AND substr(snapshot_date, 1, 4) = ?
                ORDER BY snapshot_date ASC
                """,
                (ranking_type, category, active_year),
            ).fetchall()
        ]
    else:
        dates = [
            row[0]
            for row in conn.execute(
                """
                SELECT snapshot_date FROM (
                    SELECT DISTINCT snapshot_date
                    FROM ranking_snapshots
                    WHERE ranking_type = ? AND category = ?
                    ORDER BY snapshot_date DESC
                    LIMIT 52
                )
                ORDER BY snapshot_date ASC
                """,
                (ranking_type, category),
            ).fetchall()
        ]

    if not dates:
        return

    date_to_idx = {d: i for i, d in enumerate(dates)}
    placeholders = ",".join("?" for _ in dates)
    rows = conn.execute(
        f"""
        SELECT player_id, snapshot_date, ranking, points
        FROM ranking_snapshots
        WHERE ranking_type = ? AND category = ?
          AND snapshot_date IN ({placeholders})
        ORDER BY player_id ASC, snapshot_date ASC
        """,
        (ranking_type, category, *dates),
    ).fetchall()

    players_hist: dict[str, list[list[int]]] = {}
    for pid, sdate, rank, pts in rows:
        d_idx = date_to_idx.get(sdate)
        if d_idx is None:
            continue
        players_hist.setdefault(str(int(pid)), []).append([d_idx, int(rank), int(pts)])

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_file = OUT_DIR / f"history_{ranking_type}_{category}.json"
    payload = {
        "updated_at": latest_date,
        "type": ranking_type,
        "category": category,
        "dates": dates,
        "players": players_hist,
    }
    out_file.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    size_kb = out_file.stat().st_size / 1024.0
    print(
        f"-> Exportado {out_file.relative_to(BASE_DIR)} "
        f"({len(dates)} semanas, {len(players_hist)} jugadores, {size_kb:.1f} KB)"
    )


def export_country_history_json(
    conn: sqlite3.Connection,
    ranking_type: str,
    category: str,
) -> None:
    """
    Exporta el historial semanal real agregado por país desde ranking_snapshots:
    - race: todas las semanas de la temporada activa.
    - official: últimas 52 semanas móviles.
    Cada entrada por país y semana guarda:
      [dateIdx, totalPts, ptsRank, ptsShare10, top100Cnt, top100Rank, top100Share10, rankedCnt, rankedRank, rankedShare10]
    donde *Share10 es el porcentaje * 10 redondeado (ej. 612 = 61.2%).
    """
    latest_row = conn.execute(
        """
        SELECT MAX(snapshot_date)
        FROM ranking_snapshots
        WHERE ranking_type = ? AND category = ?
        """,
        (ranking_type, category),
    ).fetchone()
    if not latest_row or not latest_row[0]:
        return
    latest_date = latest_row[0]

    if ranking_type == "race":
        active_year = latest_date[:4]
        dates = [
            row[0]
            for row in conn.execute(
                """
                SELECT DISTINCT snapshot_date
                FROM ranking_snapshots
                WHERE ranking_type = ? AND category = ?
                  AND substr(snapshot_date, 1, 4) = ?
                ORDER BY snapshot_date ASC
                """,
                (ranking_type, category, active_year),
            ).fetchall()
        ]
    else:
        dates = [
            row[0]
            for row in conn.execute(
                """
                SELECT snapshot_date FROM (
                    SELECT DISTINCT snapshot_date
                    FROM ranking_snapshots
                    WHERE ranking_type = ? AND category = ?
                    ORDER BY snapshot_date DESC
                    LIMIT 52
                )
                ORDER BY snapshot_date ASC
                """,
                (ranking_type, category),
            ).fetchall()
        ]

    if not dates:
        return

    countries_hist: dict[str, list[list[int]]] = {}

    for d_idx, sdate in enumerate(dates):
        rows = conn.execute(
            """
            SELECT UPPER(TRIM(COALESCE(p.nationality, ''))) AS nat,
                   s.ranking,
                   s.points
            FROM ranking_snapshots s
            JOIN players p ON p.id = s.player_id
            WHERE s.ranking_type = ? AND s.category = ? AND s.snapshot_date = ?
            """,
            (ranking_type, category, sdate),
        ).fetchall()

        per_country: dict[str, list[int]] = {}
        grand_pts = 0
        grand_top100 = 0
        grand_ranked = 0

        for nat, rk, pts in rows:
            if not nat:
                continue
            pts_i = int(pts or 0)
            rk_i = int(rk or 999999)
            is_ranked = 1 if pts_i >= 1 else 0
            is_top100 = 1 if (rk_i <= 100 and pts_i >= 1) else 0

            grand_pts += pts_i
            grand_top100 += is_top100
            grand_ranked += is_ranked

            agg = per_country.get(nat)
            if agg is None:
                agg = [0, 0, 0]
                per_country[nat] = agg
            agg[0] += pts_i
            agg[1] += is_top100
            agg[2] += is_ranked

        # Ordenar según las mismas reglas exactas de buildCountryRanking en app.js
        pts_order = sorted(per_country.items(), key=lambda kv: (-kv[1][0], -kv[1][2], kv[0]))
        pts_rank_map = {code: idx + 1 for idx, (code, _) in enumerate(pts_order)}

        top100_order = sorted(
            [(c, v) for c, v in per_country.items() if v[1] > 0],
            key=lambda kv: (-kv[1][1], -kv[1][0], kv[0]),
        )
        top100_rank_map = {code: idx + 1 for idx, (code, _) in enumerate(top100_order)}

        ranked_order = sorted(
            [(c, v) for c, v in per_country.items() if v[2] > 0],
            key=lambda kv: (-kv[1][2], -kv[1][0], kv[0]),
        )
        ranked_rank_map = {code: idx + 1 for idx, (code, _) in enumerate(ranked_order)}

        for code, (tot_pts, top100_c, ranked_c) in per_country.items():
            pts_share10 = round((tot_pts / grand_pts) * 1000) if grand_pts > 0 else 0
            top100_share10 = round((top100_c / grand_top100) * 1000) if grand_top100 > 0 else 0
            ranked_share10 = round((ranked_c / grand_ranked) * 1000) if grand_ranked > 0 else 0

            countries_hist.setdefault(code, []).append([
                d_idx,
                tot_pts,
                pts_rank_map.get(code, 0),
                pts_share10,
                top100_c,
                top100_rank_map.get(code, 0),
                top100_share10,
                ranked_c,
                ranked_rank_map.get(code, 0),
                ranked_share10,
            ])

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out_file = OUT_DIR / f"history_countries_{ranking_type}_{category}.json"
    payload = {
        "updated_at": latest_date,
        "type": ranking_type,
        "category": category,
        "dates": dates,
        "countries": countries_hist,
    }
    out_file.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    size_kb = out_file.stat().st_size / 1024.0
    print(
        f"-> Exportado {out_file.relative_to(BASE_DIR)} "
        f"({len(dates)} semanas, {len(countries_hist)} países, {size_kb:.1f} KB)"
    )


# ==============================================================================
# SINCRONIZACIÓN SEMANAL AUTOMÁTICA DE TROFEOS PREMIER PADEL (PLAN GRATUITO)
# ==============================================================================
def format_match_score(raw_score, winner_side: str, status: str) -> str:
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

    if status == "retired" and "(ret)" not in formatted.lower():
        formatted = f"{formatted} (ret)".strip()
    return formatted


def find_existing_title_key(
    conn: sqlite3.Connection,
    tkey: str,
    match_id: int | None,
    season: int,
    level: str,
    category: str,
    end_date: str,
) -> str | None:
    if match_id is not None:
        row = conn.execute(
            "SELECT tournament_key FROM premier_titles WHERE padelapi_match_id = ?",
            (match_id,),
        ).fetchone()
        if row:
            return row[0]

    row = conn.execute(
        "SELECT tournament_key FROM premier_titles WHERE tournament_key = ?",
        (tkey,),
    ).fetchone()
    if row:
        return row[0]

    if end_date:
        try:
            target = datetime.date.fromisoformat(end_date[:10])
            candidates = conn.execute(
                """
                SELECT tournament_key, end_date
                FROM premier_titles
                WHERE season = ? AND level = ? AND category = ?
                """,
                (season, level, category),
            ).fetchall()
            for ckey, cdate in candidates:
                if not cdate:
                    continue
                delta = abs((target - datetime.date.fromisoformat(cdate[:10])).days)
                if delta <= 7:
                    return ckey
        except ValueError:
            pass

    return None


def ensure_seed_linked(conn: sqlite3.Connection) -> None:
    if not SEED_PATH.exists():
        return
    existing_count = conn.execute("SELECT COUNT(*) FROM premier_titles").fetchone()[0]
    unlinked_active = conn.execute(
        """
        SELECT COUNT(*) FROM premier_title_winners w
        JOIN players p ON p.id = w.player_id
        WHERE w.player_id < 0 AND p.is_retired = 0
        """
    ).fetchone()[0]
    has_active_players = conn.execute("SELECT COUNT(*) FROM players WHERE id > 0").fetchone()[0] > 0

    if existing_count == 0 or (unlinked_active > 0 and has_active_players):
        seed_records = json.loads(SEED_PATH.read_text(encoding="utf-8"))
        load_seed_into_db(conn, seed_records)


def sync_recent_premier_titles(conn: sqlite3.Connection, token: str) -> None:
    ensure_seed_linked(conn)

    today = datetime.date.today()
    after_date = (today - datetime.timedelta(days=FREE_WINDOW_DAYS)).isoformat()
    print(f"Sincronizando finales recientes de Premier Padel desde {after_date}...")

    try:
        tournaments = fetch_paginated(
            API_TOURNAMENTS_URL,
            token,
            {"level": ",".join(PREMIER_LEVELS), "after_date": after_date},
            "tournaments(premier)",
        )
    except requests.RequestException as exc:
        print(f"  [Aviso] No se pudo consultar /api/tournaments ({exc}). Se conserva el palmarés actual.")
        return

    inserted = 0
    enriched = 0

    for t in tournaments:
        level = (t.get("level") or "").strip().lower()
        fmt = (t.get("format") or "pairs").strip().lower()
        t_status = (t.get("status") or "").strip().lower()
        tid = t.get("id")
        tname = (t.get("name") or "").strip()
        start_date = (t.get("start_date") or "")[:10]
        end_date = (t.get("end_date") or start_date)[:10]

        if level not in PREMIER_LEVELS or fmt != "pairs" or not tid or not end_date:
            continue
        if t_status in ("cancelled", "postponed", "pending", "scheduled"):
            continue
        if end_date > today.isoformat() and t_status != "finished":
            continue

        try:
            season = int(end_date[:4])
        except ValueError:
            continue

        linked_cats = conn.execute(
            "SELECT COUNT(*) FROM premier_titles WHERE padelapi_tournament_id = ?",
            (int(tid),),
        ).fetchone()[0]
        if linked_cats >= 2:
            continue

        try:
            finals = fetch_paginated(
                f"{API_TOURNAMENTS_URL}/{int(tid)}/matches",
                token,
                {"round": 1, "draw": "main"},
                f"tournament/{tid}/finals",
            )
        except requests.RequestException as exc:
            print(f"  [Aviso] Fallo al leer finales del torneo {tid} ({tname}): {exc}")
            continue

        slug = canonical_tournament_slug(tname, level)

        with conn:
            for m in finals:
                category = (m.get("category") or "").strip().lower()
                m_status = (m.get("status") or "").strip().lower()
                winner_side = (m.get("winner") or "").strip().lower()
                match_id = int(m["id"]) if m.get("id") is not None else None
                played_at = (m.get("played_at") or end_date)[:10]

                if category not in CATEGORIES:
                    continue
                if m_status not in VALID_FINAL_STATUSES:
                    continue
                if winner_side not in ("team_1", "team_2"):
                    continue

                players_obj = m.get("players") or {}
                loser_side = "team_2" if winner_side == "team_1" else "team_1"
                win_pair = players_obj.get(winner_side) or []
                lose_pair = players_obj.get(loser_side) or []
                if len(win_pair) != 2:
                    continue

                tkey = f"{season}-{slug}-{category}"
                existing_key = find_existing_title_key(
                    conn, tkey, match_id, season, level, category, played_at or end_date
                )

                if existing_key:
                    conn.execute(
                        """
                        UPDATE premier_titles
                        SET padelapi_tournament_id = COALESCE(padelapi_tournament_id, ?),
                            padelapi_match_id = COALESCE(padelapi_match_id, ?)
                        WHERE tournament_key = ?
                        """,
                        (int(tid), match_id, existing_key),
                    )
                    enriched += 1
                    continue

                if season <= SEED_COMPLETE_THROUGH_SEASON:
                    print(f"  [Omitido] Torneo {season} '{tname}' ({category}) no emparejado con semilla cerrada.")
                    continue

                score_str = format_match_score(m.get("score"), winner_side, m_status)
                runners_names = [p.get("name") or "" for p in lose_pair if p.get("name")]

                conn.execute(
                    """
                    INSERT INTO premier_titles (
                        tournament_key, season, tournament, level, category,
                        start_date, end_date, score, status, source,
                        padelapi_tournament_id, padelapi_match_id, runners_up_json
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'padelapi', ?, ?, ?)
                    """,
                    (
                        tkey, season, tname, level, category,
                        start_date, played_at or end_date, score_str, m_status,
                        int(tid), match_id, json.dumps(runners_names, ensure_ascii=False),
                    ),
                )

                for slot, p in enumerate(win_pair, start=1):
                    if p.get("id") is None:
                        continue
                    pid = int(p["id"])
                    pname = (p.get("name") or "").strip()
                    pnat = (p.get("nationality") or "").strip().upper()
                    conn.execute(
                        """
                        INSERT INTO players (id, name, short_name, category, nationality, side, is_retired)
                        VALUES (?, ?, ?, ?, ?, ?, 0)
                        ON CONFLICT(id) DO UPDATE SET
                            name = excluded.name,
                            short_name = COALESCE(excluded.short_name, players.short_name),
                            nationality = COALESCE(excluded.nationality, players.nationality)
                        """,
                        (pid, pname, p.get("short_name"), category, pnat, p.get("side")),
                    )
                    conn.execute(
                        """
                        INSERT OR REPLACE INTO premier_title_winners
                        (tournament_key, player_id, slot, player_name, nationality)
                        VALUES (?, ?, ?, ?, ?)
                        """,
                        (tkey, pid, slot, pname, pnat),
                    )

                inserted += 1
                print(
                    f"  [+] Nuevo título añadido: {season} {tname} ({level.upper()}, {category}) -> "
                    f"{', '.join(p.get('name', '') for p in win_pair)}"
                )

    print(f"-> Sync Trofeos completado: {inserted} nuevos títulos añadidos, {enriched} registros semilla enlazados a Padel API.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Sincroniza rankings FIP y trofeos Premier Padel desde Padel API.")
    parser.add_argument("--test", action="store_true", help="Descarga solo página 1 (Top 50) de rankings.")
    parser.add_argument("--skip-trophies", action="store_true", help="Omite la sincronización de trofeos.")
    parser.add_argument("--only-trophies", action="store_true", help="Sincroniza y exporta solo trofeos.")
    parser.add_argument("--export-only", action="store_true", help="Solo exporta JSONs desde SQLite sin llamar a la API.")
    args = parser.parse_args()

    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    init_db(conn)

    if args.export_only:
        for ranking_type in RANKING_TYPES:
            for category in CATEGORIES:
                export_latest_json(conn, ranking_type, category)
                export_history_json(conn, ranking_type, category)
                export_country_history_json(conn, ranking_type, category)
        conn.close()
        print("Listo.")
        return

    token = load_api_token()
    max_pages = 1 if args.test else None

    if not args.only_trophies:
        total_ages_from_rankings = 0
        for ranking_type in RANKING_TYPES:
            for category in CATEGORIES:
                print(f"Sincronizando {ranking_type} / {category}...")
                rows = fetch_paginated(
                    API_RANKINGS_URL,
                    token,
                    {"type": ranking_type, "category": category},
                    f"{ranking_type}/{category}",
                    max_pages=max_pages,
                )
                total_ages_from_rankings += save_snapshot(conn, rows, ranking_type, category)

        if total_ages_from_rankings == 0:
            enrich_ages_from_players_endpoint(conn, token, max_pages=max_pages)

        for ranking_type in RANKING_TYPES:
            for category in CATEGORIES:
                export_latest_json(conn, ranking_type, category)
                export_history_json(conn, ranking_type, category)
                export_country_history_json(conn, ranking_type, category)

    if not args.skip_trophies:
        sync_recent_premier_titles(conn, token)
        export_trophies_json(conn)

    conn.close()
    print("Listo.")


if __name__ == "__main__":
    main()
