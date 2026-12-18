import argparse
import datetime
import json
import os
import sqlite3
import sys
import time
from pathlib import Path
import requests

API_RANKINGS_URL = "https://padelapi.org/api/rankings"
API_PLAYERS_URL = "https://padelapi.org/api/players"
BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "data" / "padel.db"
OUT_DIR = BASE_DIR / "docs" / "data"

RANKING_TYPES = ("official", "race")
CATEGORIES = ("men", "women")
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


def throttled_get(url: str, token: str, params: dict) -> dict:
    global _last_request_ts
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}

    while True:
        elapsed = time.monotonic() - _last_request_ts
        if _last_request_ts > 0 and elapsed < MIN_INTERVAL_SEC:
            time.sleep(MIN_INTERVAL_SEC - elapsed)

        _last_request_ts = time.monotonic()
        resp = requests.get(url, headers=headers, params=params, timeout=25)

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
            birthdate TEXT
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


def fetch_paginated(url: str, token: str, base_params: dict, label: str, max_pages: int | None = None) -> list[dict]:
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
                INSERT INTO players (id, name, short_name, category, nationality, side, age, birthdate)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    short_name = excluded.short_name,
                    nationality = excluded.nationality,
                    side = excluded.side,
                    age = COALESCE(excluded.age, players.age),
                    birthdate = COALESCE(excluded.birthdate, players.birthdate)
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


def enrich_ages_from_players_endpoint(conn: sqlite3.Connection, token: str, max_pages: int | None = None) -> None:
    missing = conn.execute("SELECT COUNT(*) FROM players WHERE age IS NULL").fetchone()[0]
    if missing == 0:
        return

    print(f"Faltan edades en {missing} jugadores. Consultando /api/players para completarlas...")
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


def main() -> None:
    parser = argparse.ArgumentParser(description="Sincroniza rankings FIP desde Padel API.")
    parser.add_argument(
        "--test",
        action="store_true",
        help="Descarga solo la primera página (Top 50) de cada tabla para probar rápido.",
    )
    args = parser.parse_args()

    token = load_api_token()
    max_pages = 1 if args.test else None

    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    init_db(conn)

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
            if rows and total_ages_from_rankings == 0:
                print(f"  Campos devueltos por /api/rankings: {sorted(rows[0].keys())}")
            total_ages_from_rankings += save_snapshot(conn, rows, ranking_type, category)

    if total_ages_from_rankings == 0:
        enrich_ages_from_players_endpoint(conn, token, max_pages=max_pages)

    for ranking_type in RANKING_TYPES:
        for category in CATEGORIES:
            export_latest_json(conn, ranking_type, category)

    conn.close()
    print("Listo.")


if __name__ == "__main__":
    main()
