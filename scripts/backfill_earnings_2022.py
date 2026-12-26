import argparse
import json
import re
import sqlite3
import sys
import zlib
from collections import defaultdict
from difflib import SequenceMatcher
from pathlib import Path

import requests

SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import backfill_earnings_fip as fip_mod
import build_premier_seed as seed_mod
import sync_earnings as earn_mod

WIKI_API_EN = "https://en.wikipedia.org/w/api.php"
WIKI_USER_AGENT = "PadelRankingsBot/1.0 (https://prg-77.github.io/padel-ranking/) requests"

# Los 8 torneos masculinos de la temporada inaugural 2022 (solo Main Draw)
TOURNAMENTS_2022 = [
    ("2022-qatar-major-men", "2022_Ooredoo_Qatar_Major", "Qatar Major", "major", "2022-03-28", "2022-04-02"),
    ("2022-italy-major-men", "2022_Italy_Major", "Italy Major", "major", "2022-05-21", "2022-05-29"),
    ("2022-paris-major-men", "2022_Paris_Major", "Paris Major", "major", "2022-07-11", "2022-07-17"),
    ("2022-madrid-p1-men", "2022_Madrid_P1", "Madrid P1", "p1", "2022-08-01", "2022-08-06"),
    ("2022-mendoza-p1-men", "2022_Mendoza_P1", "Mendoza P1", "p1", "2022-08-08", "2022-08-14"),
    ("2022-newgiza-p1-men", "2022_NewGiza_P1", "NewGiza P1", "p1", "2022-10-24", "2022-10-30"),
    ("2022-mexico-major-men", "2022_Mexico_Major", "Mexico Major", "major", "2022-11-28", "2022-12-04"),
    ("2022-milano-p1-men", "2022_Milano_P1", "Milano P1", "p1", "2022-12-05", "2022-12-11"),
]

# Mapeo extra de nombres de países completos en {{flagicon|...}} -> ISO-2
COUNTRY_NAME_TO_ISO2 = {
    "spain": "ES", "argentina": "AR", "brazil": "BR", "italy": "IT", "france": "FR",
    "portugal": "PT", "sweden": "SE", "belgium": "BE", "netherlands": "NL", "chile": "CL",
    "mexico": "MX", "qatar": "QA", "egypt": "EG", "paraguay": "PY", "uruguay": "UY",
    "united kingdom": "GB", "england": "GB", "united states": "US", "usa": "US",
    "germany": "DE", "switzerland": "CH", "austria": "AT", "poland": "PL", "denmark": "DK",
    "finland": "FI", "norway": "NO", "croatia": "HR", "greece": "GR", "monaco": "MC",
    "andorra": "AD", "uae": "AE", "united arab emirates": "AE", "kuwait": "KW",
    "saudi arabia": "SA", "colombia": "CO", "venezuela": "VE", "ecuador": "EC",
    "peru": "PE", "bolivia": "BO", "japan": "JP", "australia": "AU", "south africa": "ZA",
    "morocco": "MA", "tunisia": "TN", "canada": "CA", "ireland": "IE", "israel": "IL",
    "iran": "IR", "lebanon": "LB", "jordan": "JO", "oman": "OM", "bahrain": "BH",
    "hungary": "HU", "czech republic": "CZ", "czechia": "CZ", "romania": "RO",
    "san marino": "SM", "luxembourg": "LU", "russia": "RU", "ukraine": "UA",
}

# Alias de nombres históricos / variantes y erratas conocidas en Wikipedia 2022
WIKI_NAME_CORRECTIONS = {
    "christian fuste": "Christian Fuster",
    "pablo jose lima": "Pablo Lima",
    "alejandro galan romo": "Alejandro Galán",
    "juan lebron chincoa": "Juan Lebrón",
    "carlos daniel gutierrez": "Sanyo Gutiérrez",
    "francisco navarro": "Paquito Navarro",
    "jorge nieto": "Coki Nieto",
    "jeronimo gonzalez": "Momo González",
    "jose sanchez serrano": "José David Sánchez",
    "jose david sanchez serrano": "José David Sánchez",
    "ivan ramirez del campo": "Iván Ramírez",
    "miguel semmler arranz": "Miguel Semmler",
    "ruben rivera serra": "Rubén Rivera",
    "agustin gomez silingo": "Agustín Gómez Silingo",
    "juan martin diaz": "Juan Martín Díaz",
    "cristian german gutierrez": "Cristian Germán Gutiérrez",
    "jorge ruiz gutierrez": "Jorge Ruiz",
    "javier rico dasi": "Javier Rico",
    "jose rico dasi": "José Rico",
    "lucas campagnolo": "Lucas Campagnolo",
    "teodoro zapata": "Teodoro Zapata",
    "marc quilez": "Marc Quílez",
    "tonet sans": "Antón Sans",
    "anton sans": "Antón Sans",
    "matias diaz": "Matías Díaz",
    "matias diaz sangiorgio": "Matías Díaz",
    "ramiro moyano": "Ramiro Moyano",
    "lucho capra": "Luciano Capra",
    "pincho fernandez": "Antonio Fernández",
    "antonio fernandez cano": "Antonio Fernández",
    "jose antonio garcia diestro": "José Antonio Diestro",
    "jose garcia diestro": "José Antonio Diestro",
    "jose garica diestro": "José Antonio Diestro",
    "javi garrido": "Javier Garrido",
    "javi leal": "Javier Leal",
    "javi ruiz": "Javier Ruiz",
    "javi rico": "Javier Rico",
    "javi martinez": "Javier Martínez",
    "javier gonzalez barahona": "Javier Barahona",
    "juan ignacio tello": "Juan Tello",
    "juan de pascual": "Juan Ignacio De Pascual",
    "maxi sanchez": "Maxi Sánchez",
    "alex ruiz": "Alex Ruiz",
    "alejandro ruiz": "Alex Ruiz",
    "alex arroyo": "Alejandro Arroyo",
    "aitor bassas": "Aitor Garcia",
    "aitor garcia bassas": "Aitor Garcia",
    "diego gil batista": "Diego Gil",
    "edu alonso": "Edu Alonso",
    "eduardo alonso": "Edu Alonso",
    "fran ramirez": "Fran Ramírez Navas",
    "fran ramirez navas": "Fran Ramírez Navas",
    "xisco gil": "Francisco Gil",
    "francisco gil": "Francisco Gil",
    "francisco gil moreales": "Francisco Gil",
    "mike yanguas": "Miguel Yanguas",
    "leo augsburger": "Leandro Augsburger",
    "tino libaak": "Valentino Libaak",
    "denis perino": "Denis Tomás Perino",
    "victor mena gil": "Víctor Mena",
    "alvaro cepero": "Álvaro Cepero",
    "sergio alba": "Sergio Alba",
    "raul marcos": "Raúl Marcos",
    "raul marcos duran": "Raúl Marcos",
    "gonzalo rubio": "Gonzalo Rubio",
    "juan cruz belluati": "Juan Cruz Belluati",
    "jon sanz": "Jon Sanz",
    "lucas bergamini": "Lucas Bergamini",
    "victor ruiz": "Víctor Ruiz",
    "mario del castillo": "Mario Del Castillo",
    "jesus moya": "Jesús Moya",
    "miguel benitez": "Miguel Benítez",
    "miguel solbes": "Miguel Ángel Solbes",
    "ignacio vilarino": "Nacho Vilariño",
    "nacho vilarino": "Nacho Vilariño",
    "salva oria": "Salvador Oria",
    "salvador oria": "Salvador Oria",
    "rafael mendez": "Rafael Méndez",
    "rafa mendez": "Rafael Méndez",
    "jaime munoz": "Jaime Muñoz",
    "chipi munoz": "Jaime Muñoz",
    "pablo lijo": "Pablo Lijó",
    "uri botello": "Uri Botello",
    "seba nerone": "Sebastián Nerone",
    "godo diaz": "Gonzalo Díaz",
    "thomasleygue": "Thomas Leygue",
    "arnay ayats": "Arnau Ayats",
    "carlos matri": "Carlos Martí",
    "pablo garcia rodrigo": "Pablo García",
    "pablo amora": "Pablo Francisco Amora Hernandez",
    "mauricio rivero": "Mauricio A Rivero",
    "maximo maldonado": "Maximo Jesus Maldonado",
    "ignacio lehyt": "Ignacio Andres Lehyt Sances",
    "jose martinez": "Jose Roman Martinez Sanchis",
    "jose roman martinez": "Jose Roman Martinez Sanchis",
    "pedro vera": "Pedro Vera",
    "pedro vera castillo": "Pedro Vera",
    "chico gomes": "Francisco Gomes",
    "francisco gomes": "Francisco Gomes",
    "gaspar campos": "José Carlos Gaspar",
    "jose mouliaa lopez": "José María Mouliaa",
    "jose maria mouliaa": "José María Mouliaa",
    "candido alfaro": "Cándido Jorge Alfaro",
    "amilcar bejarano": "Amílcar Gastón Bejarano",
    "dylan cuello": "Dylan Demian Cuello",
    "emiliano iriart": "Emiliano Martín Iriart",
    "mauro salandro": "Mauro Agustín Salandro",
    "luiz pozo carballo": "Luis Pozo Carballo",
    "raul martinez sanchez": "Ricardo Martínez Sánchez",
    "ricardo sanchez": "Ricardo Martínez Sánchez",
    "ricardo martinez sanchez": "Ricardo Martínez Sánchez",
    "rubenrivera": "Rubén Rivera",
}

# Retirados/históricos confirmados de 2022 sincronizados con los IDs curados de backfill_earnings_fip.py
EXTRA_RETIRED_2022: dict[str, tuple[int, str, str]] = {
    "pablo lima": (-1001, "Pablo Lima", "BR"),
    "fernando belasteguin": (-1002, "Fernando Belasteguín", "AR"),
    "juan martin diaz": (-1003, "Juan Martín Díaz", "ES"),
    "agustin gomez silingo": (-1007, "Agustín Gómez Silingo", "AR"),
    "ivan ramirez": (-1008, "Iván Ramírez", "ES"),
    "miguel semmler": (-1011, "Miguel Semmler", "ES"),
    "ruben rivera": (-1016, "Rubén Rivera", "ES"),
    "juan manuel restivo": (-1019, "Juan Manuel Restivo", "IT"),
    "jose david sanchez": (-1020, "José David Sánchez", "ES"),
    "jorge ruiz": (-1023, "Jorge Ruiz", "ES"),
    "matias diaz": (-1024, "Matías Díaz", "AR"),
    "uri botello": (-1025, "Uri Botello", "ES"),
    "sebastian nerone": (-1026, "Sebastián Nerone", "AR"),
    "raul marcos": (-1028, "Raúl Marcos", "ES"),
    "pedro vera": (-1035, "Pedro Vera", "ES"),
    "francisco gomes": (-1036, "Francisco Gomes", "BR"),
    "aday santana": (-1037, "Aday Santana", "ES"),
    "jose carlos gaspar": (-1038, "José Carlos Gaspar", "ES"),
    "jose maria mouliaa": (-1039, "José María Mouliaa", "ES"),
    "maxime moreau": (-1040, "Maxime Moreau", "FR"),
    "candido jorge alfaro": (-1041, "Cándido Jorge Alfaro", "ES"),
    "ricardo martinez sanchez": (-1043, "Ricardo Martínez Sánchez", "ES"),
}

# Erratas verificadas en Wikipedia 2022 contra los cuadros oficiales de Padelnetwork
WIKI_CELL_FIXES: dict[tuple[str, str], list[tuple[str, str]]] = {
    ("2022-qatar-major-men", "abdullah alhijji|abdullah alhijji"): [
        ("Abdulla Alhijji", "QA"),
        ("Mohammed Abdullah", "QA"),
    ],
    ("2022-italy-major-men", "miguel benitez|sergio icardo"): [
        ("Miguel Benítez", "ES"),
        ("Jose Luis Gonzalez", "ES"),
    ],
    ("2022-madrid-p1-men", "fran ramirez navas|jairo batista"): [
        ("Fran Ramírez Navas", "ES"),
        ("Diego Gil Batista", "ES"),
    ],
}


def map_wiki_flag(raw_flag: str) -> str:
    code = (raw_flag or "").strip()
    if not code:
        return ""
    # Quitar parámetros extra como {{flagicon|ESP|size=20px}}
    code = code.split("|")[0].strip()
    upper = code.upper()
    if len(upper) == 2 and upper.isalpha():
        return upper
    if upper in fip_mod.ISO3_TO_ISO2:
        return fip_mod.ISO3_TO_ISO2[upper]
    return COUNTRY_NAME_TO_ISO2.get(code.lower(), "")


def strip_wiki_markup(text: str) -> str:
    s = re.sub(r"<ref[^>]*>.*?</ref>", " ", text, flags=re.S | re.I)
    s = re.sub(r"<ref[^>]*/\s*>", " ", s, flags=re.I)
    s = re.sub(r"<!--.*?-->", " ", s, flags=re.S)
    # [[Target|Label]] -> Label ; [[Label]] -> Label
    s = re.sub(r"\[\[[^|\]]+\|([^\]]+)\]\]", r"\1", s)
    s = re.sub(r"\[\[([^\]]+)\]\]", r"\1", s)
    s = s.replace("'''", "").replace("''", "")
    s = re.sub(r"<[^>]+>", " ", s)
    return " ".join(s.split()).strip()


def parse_team_cell(cell_text: str, tkey: str) -> list[dict]:
    # Limpiar refs/comentarios primero
    s = re.sub(r"<ref[^>]*>.*?</ref>", " ", cell_text, flags=re.S | re.I)
    s = re.sub(r"<ref[^>]*/\s*>", " ", s, flags=re.I)
    s = re.sub(r"<!--.*?-->", " ", s, flags=re.S)

    parts = re.split(r"<br\s*/?>", s, flags=re.I)
    players: list[dict] = []
    for part in parts:
        part = part.strip()
        if not part:
            continue
        flag_m = re.search(r"\{\{\s*flagicon\s*\|\s*([^}]+)\}\}", part, flags=re.I)
        nat = map_wiki_flag(flag_m.group(1)) if flag_m else ""
        cleaned = re.sub(r"\{\{\s*flagicon\s*\|[^}]+\}\}", " ", part, flags=re.I)
        cleaned = re.sub(r"\{\{[^}]+\}\}", " ", cleaned)
        name = strip_wiki_markup(cleaned)
        # Quitar seeds tipo "(1)" o "[WC]" o "(Q)"
        name = re.sub(r"^\s*[\(\[]\s*(?:WC|Q|LL|\d+)\s*[\)\]]\s*", "", name, flags=re.I)
        name = re.sub(r"\s*[\(\[]\s*(?:WC|Q|LL|\d+)\s*[\)\]]\s*$", "", name, flags=re.I)
        name = " ".join(name.split()).strip(" -–/,.")
        if not name:
            continue
        norm_key = " ".join(fip_mod.norm_tokens(name, drop_particles=False))
        if norm_key in WIKI_NAME_CORRECTIONS:
            name = WIKI_NAME_CORRECTIONS[norm_key]
        players.append({"name": name, "nationality": nat})

    if len(players) == 2:
        pair_sig = "|".join(" ".join(fip_mod.norm_tokens(p["name"], drop_particles=False)) for p in players)
        if (tkey, pair_sig) in WIKI_CELL_FIXES:
            fixed = WIKI_CELL_FIXES[(tkey, pair_sig)]
            players = [{"name": n, "nationality": nat} for n, nat in fixed]

    return players


def parse_round_heading(heading: str) -> str | None:
    h = fip_mod.strip_accents_lower(heading)
    if "first round" in h or "round of 64" in h or "1st round" in h:
        return "R64"
    if "round of 32" in h or "second round" in h or "2nd round" in h:
        return "R32"
    if "round of 16" in h:
        return "R16"
    if "quarter" in h:
        return "QF"
    if "semi" in h:
        return "SF"
    if "final" in h:
        return "F"
    return None


def parse_wikipedia_results_wikitext(wikitext: str, tkey: str) -> list[dict]:
    """Extrae todos los partidos de las secciones First Round .. Finals de un artículo 2022."""
    # Localizar bloques === ... ===
    heading_re = re.compile(r"^(={2,4})\s*([^=\n]+?)\s*\1\s*$", re.M)
    matches_iter = list(heading_re.finditer(wikitext))

    parsed: list[dict] = []
    for idx, hm in enumerate(matches_iter):
        level_eq = len(hm.group(1))
        title = hm.group(2).strip()
        if level_eq < 3:
            continue
        r_code = parse_round_heading(title)
        if not r_code:
            continue

        start = hm.end()
        end = matches_iter[idx + 1].start() if idx + 1 < len(matches_iter) else len(wikitext)
        section_text = wikitext[start:end]

        # Extraer la primera wikitable de la sección
        t_m = re.search(r"\{\|.*?\|\}", section_text, flags=re.S)
        if not t_m:
            continue
        table_txt = t_m.group(0)

        rows = re.split(r"\n\|-[^\n]*\n", table_txt)
        for row in rows:
            if "!Date" in row or "!Winners" in row or "{|" in row:
                continue
            # Separar celdas por líneas que empiezan con "|"
            cells: list[str] = []
            for raw_line in row.splitlines():
                line = raw_line.strip()
                if not line or line == "|}":
                    continue
                if line.startswith("|"):
                    body = line[1:]
                    # Manejar celdas en la misma línea separadas por "||"
                    for part in body.split("||"):
                        cells.append(part.strip())
                elif cells:
                    cells[-1] += "\n" + line

            if len(cells) < 4:
                continue

            # Formato estándar: [Date, Winners, Score, Opponent, (Refs)]
            winners_cell = cells[1]
            score_cell = strip_wiki_markup(cells[2])
            losers_cell = cells[3]

            t1 = parse_team_cell(winners_cell, tkey)
            t2 = parse_team_cell(losers_cell, tkey)
            if len(t1) != 2 or len(t2) != 2:
                continue

            # Un partido se considera jugado si tiene algún parcial numérico > 0 (p. ej. "6–3 / 6–4" o "5–0 / W.O.")
            score_pairs = re.findall(r"(\d+)\s*[–\-]\s*(\d+)", score_cell)
            played_real = any((int(a) > 0 or int(b) > 0) for a, b in score_pairs)
            is_wo_only = (not played_real) and bool(re.search(r"\bW\.?\s*O\.?\b|walkover", score_cell, re.I))
            is_retired = played_real and bool(re.search(r"\b(?:ret|w\.?\s*o\.?|walkover)\b", score_cell, re.I))
            status = "walkover" if is_wo_only else ("retired" if is_retired else "finished")

            parsed.append({
                "round_code": r_code,
                "status": status,
                "played_real": played_real,
                "score": score_cell,
                "team_1": t1,
                "team_2": t2,
            })

    return parsed


class FullNameResolver2022:
    """Resuelve nombres completos de Wikipedia 2022 contra data/padel.db garantizando 0 colisiones por torneo."""

    def __init__(self, conn: sqlite3.Connection) -> None:
        self.conn = conn
        self.active_players: list[dict] = []
        self.cache: dict[tuple[str, str], tuple[int, str, str]] = {}
        self._load_active_men()

    def _load_active_men(self) -> None:
        rows = self.conn.execute(
            """
            SELECT
                p.id,
                p.name,
                p.nationality,
                (
                    SELECT MIN(rs.ranking)
                    FROM ranking_snapshots rs
                    WHERE rs.player_id = p.id AND rs.ranking_type = 'official'
                ) AS best_rank
            FROM players p
            WHERE p.id > 0 AND p.category = 'men'
            """
        ).fetchall()
        for pid, name, nat, best_rank in rows:
            norm = seed_mod.normalize_player_name(name)
            toks = fip_mod.norm_tokens(name, drop_particles=True)
            self.active_players.append({
                "id": int(pid),
                "name": name,
                "nationality": (nat or "").strip().upper(),
                "norm": norm,
                "tokens": toks,
                "rank": int(best_rank) if best_rank is not None else 99999,
            })

    def _ensure_retired(self, pid: int, name: str, nat: str) -> None:
        if -10000 < pid < 0:
            self.conn.execute(
                """
                INSERT INTO players (id, name, short_name, category, nationality, side, age, birthdate, is_retired)
                VALUES (?, ?, NULL, 'men', ?, NULL, NULL, NULL, 1)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    nationality = COALESCE(NULLIF(excluded.nationality, ''), players.nationality),
                    is_retired = 1
                """,
                (pid, name, nat),
            )
            return
        self.conn.execute(
            """
            INSERT INTO players (id, name, short_name, category, nationality, side, age, birthdate, is_retired)
            VALUES (?, ?, NULL, 'men', ?, NULL, NULL, NULL, 1)
            ON CONFLICT(id) DO UPDATE SET
                name = COALESCE(NULLIF(players.name, ''), excluded.name),
                nationality = COALESCE(NULLIF(players.nationality, ''), excluded.nationality)
            """,
            (pid, name, nat),
        )

    def resolve_one(self, full_name: str, nat_iso2: str, excluded_ids: set[int]) -> tuple[int, str, str]:
        nat = (nat_iso2 or "").strip().upper()
        cache_key = (full_name, nat)
        if cache_key in self.cache and self.cache[cache_key][0] not in excluded_ids:
            return self.cache[cache_key]
        norm_full = seed_mod.normalize_player_name(full_name)
        raw_norm = " ".join(fip_mod.norm_tokens(full_name, drop_particles=True))

        # 1. Comprobar leyendas prioritarias (Lima, Bela, JMD, Silingo) antes de activos
        for key in (raw_norm, norm_full):
            if key in ("pablo lima", "fernando belasteguin", "juan martin diaz", "agustin gomez silingo"):
                pid, dname, rnat = EXTRA_RETIRED_2022[key]
                if pid not in excluded_ids:
                    self._ensure_retired(pid, dname, rnat)
                    return pid, dname, rnat

        # 2. Buscar en jugadores activos de data/padel.db
        best_cand = None
        best_key = (-1.0, -999999)
        for c in self.active_players:
            if c["id"] in excluded_ids:
                continue
            c_norm = c["norm"]
            same_nat = bool(nat and c["nationality"] and c["nationality"] == nat)
            diff_nat = bool(nat and c["nationality"] and c["nationality"] != nat)

            if c_norm == norm_full:
                sim = 1.0
            else:
                cov = seed_mod.fuzzy_token_coverage(norm_full, c_norm)
                if cov == 0.0:
                    continue
                t_toks = norm_full.split()
                c_toks = c_norm.split()
                # Exigir coincidencia en el nombre de pila o primer token
                if SequenceMatcher(None, t_toks[0], c_toks[0]).ratio() < 0.80:
                    continue
                # Guardia de 2.º apellido
                if len(t_toks) >= 3 and len(c_toks) >= 3:
                    if SequenceMatcher(None, t_toks[-1], c_toks[-1]).ratio() < 0.78:
                        continue
                # Guardia de 1.er apellido
                if len(t_toks) >= 2 and len(c_toks) >= 2:
                    if SequenceMatcher(None, t_toks[1], c_toks[1]).ratio() < 0.82:
                        continue
                tsr = seed_mod.token_set_ratio(norm_full, c_norm)
                seq = SequenceMatcher(None, norm_full, c_norm).ratio()
                sim = 0.45 * cov + 0.35 * tsr + 0.20 * seq
                if sim < 0.85:
                    continue

            # Permitir cambio de bandera deportiva si el nombre completo coincide exactamente (ej. Nicolás Suescun AR->IT, Sergio Icardo ES->AE)
            if diff_nat and sim < 0.99 and (sim < 0.94 or c["rank"] > 600):
                continue

            score = sim * 100.0
            if c_norm == norm_full:
                score += 20.0
            if same_nat:
                score += 35.0
            elif not nat or not c["nationality"]:
                score += 10.0

            if c["rank"] <= 100:
                score += 12.0
            elif c["rank"] <= 300:
                score += 6.0

            cand_key = (round(score, 3), -c["rank"])
            if cand_key > best_key:
                best_key = cand_key
                best_cand = c

        if best_cand is not None:
            res = (best_cand["id"], best_cand["name"], best_cand["nationality"] or nat)
            if not excluded_ids:
                self.cache[cache_key] = res
            return res

        # 3. Retirados conocidos de 2022
        for key in (raw_norm, norm_full):
            if key in EXTRA_RETIRED_2022:
                pid, dname, rnat = EXTRA_RETIRED_2022[key]
                if pid not in excluded_ids:
                    self._ensure_retired(pid, dname, rnat or nat)
                    return pid, dname, rnat or nat

        # 4. Jugador histórico 2022 sin ficha activa: ID negativo determinista
        toks = fip_mod.norm_tokens(full_name, drop_particles=True)
        first_init = toks[0][0] if toks else ""
        surname_norm = " ".join(toks[1:]) if len(toks) > 1 else (toks[0] if toks else "")
        nat_part = nat if (len(toks) <= 2 and surname_norm in fip_mod.COMMON_SURNAMES) else ""
        salt = 0
        while True:
            seed_str = f"men|{first_init}|{surname_norm}|{nat_part}" + (f"|dup{salt}" if salt else "")
            stable_hash = zlib.crc32(seed_str.encode("utf-8")) % 800000
            pid = -(100000 + stable_hash)
            if pid not in excluded_ids:
                break
            salt += 1
        self._ensure_retired(pid, full_name, nat)
        res = (pid, full_name, nat)
        if not excluded_ids:
            self.cache[cache_key] = res
        return res

    def resolve_match_teams(self, team_1: list[dict], team_2: list[dict]) -> tuple[list[dict], list[dict]]:
        """
        Resuelve los 4 jugadores de un partido por nombre completo.
        Solo exige unicidad entre los 4 participantes del mismo partido para evitar
        partir en 2 IDs al mismo jugador si Wikipedia varió ligeramente su grafía entre rondas.
        """
        used_in_match: set[int] = set()
        t1_out: list[dict] = []
        t2_out: list[dict] = []
        for src, dst in ((team_1, t1_out), (team_2, t2_out)):
            for p in src:
                pid, pname, pnat = self.resolve_one(p["name"], p["nationality"], used_in_match)
                used_in_match.add(pid)
                dst.append({"id": pid, "name": pname, "nationality": pnat})
        return t1_out, t2_out


def fetch_wiki_wikitext(session: requests.Session, page_title: str) -> str:
    resp = session.get(
        WIKI_API_EN,
        params={
            "action": "parse",
            "page": page_title,
            "redirects": 1,
            "prop": "wikitext",
            "format": "json",
            "formatversion": 2,
        },
        timeout=25,
    )
    resp.raise_for_status()
    data = resp.json()
    if "error" in data:
        raise RuntimeError(f"MediaWiki error on {page_title}: {data['error']}")
    return data["parse"]["wikitext"]


def backfill_2022(conn: sqlite3.Connection) -> None:
    session = requests.Session()
    session.headers.update({"User-Agent": WIKI_USER_AGENT, "Accept": "application/json"})
    resolver = FullNameResolver2022(conn)

    for tkey, wiki_page, tname, level, start_date, end_date in TOURNAMENTS_2022:
        wikitext = fetch_wiki_wikitext(session, wiki_page)
        raw_matches = parse_wikipedia_results_wikitext(wikitext, tkey)
        expected_matches = 55 if level == "major" else 47

        api_matches = []
        for m in raw_matches:
            t1_res, t2_res = resolver.resolve_match_teams(m["team_1"], m["team_2"])
            api_matches.append({
                "category": "men",
                "draw": "main",
                "round_name": fip_mod.ROUND_CODE_TO_LABEL.get(m["round_code"], m["round_code"]),
                "status": m["status"],
                "winner": "team_1",
                "score": m.get("score") or "",
                "players": {
                    "team_1": t1_res,
                    "team_2": t2_res,
                },
            })

        entries = earn_mod.compute_draw_earnings(api_matches, 2022, level, "men", tournament_key=tkey)
        earn_mod.save_tournament_earnings(
            conn,
            tkey=tkey,
            tid=None,
            season=2022,
            tname=tname,
            level=level,
            category="men",
            start_date=start_date,
            end_date=end_date,
            matches_count=len(api_matches),
            entries=entries,
            source="wikipedia_2022",
        )
        match_records = earn_mod.extract_draw_matches(api_matches, level, "men")
        saved_m = earn_mod.save_tournament_matches(conn, tkey, match_records, source="wikipedia_2022")
        total_eur = sum(e["amount_eur"] for e in entries)
        flag = "" if len(api_matches) == expected_matches else f" [!] exp={expected_matches}"
        print(
            f"  [+] {tkey:<26} | {saved_m:>2} part.{flag} | "
            f"{len(entries):>3} jug. | €{total_eur:,}"
        )


def main() -> None:
    parser = argparse.ArgumentParser(description="Backfill Main Draw 2022 (8 torneos masculinos) desde Wikipedia.")
    parser.add_argument("--no-export", action="store_true", help="No exporta seed ni earnings.json al terminar.")
    args = parser.parse_args()

    earn_mod.DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(earn_mod.DB_PATH)
    earn_mod.init_earnings_schema(conn)

    print("Importando temporada 2022 de Premier Padel (8 torneos masculinos, solo Main Draw)...")
    backfill_2022(conn)

    if not args.no_export:
        earn_mod.deduplicate_tournaments(conn)
        earn_mod.export_earnings_seed(conn)
        earn_mod.export_matches_seed(conn)
        earn_mod.export_earnings_json(conn)
        earn_mod.export_matches_json(conn)

    # Imprimir Top 10 de 2022 para auditoría directa
    print("\n=== TOP 10 EARNINGS 2022 (SOLO PREMIER PADEL MAIN DRAW) ===")
    rows = conn.execute(
        """
        SELECT e.player_id, COALESCE(p.name, e.player_name), COUNT(*), SUM(e.amount_eur)
        FROM premier_earnings e
        JOIN premier_earnings_tournaments t ON t.tournament_key = e.tournament_key
        LEFT JOIN players p ON p.id = e.player_id
        WHERE t.season = 2022 AND e.amount_eur > 0
        GROUP BY e.player_id
        ORDER BY SUM(e.amount_eur) DESC, COALESCE(p.name, e.player_name) ASC
        LIMIT 12
        """
    ).fetchall()
    for pid, name, ev, tot in rows:
        print(f"  id={pid:>7} | {name:<28} | ev={ev} | €{tot:,}")

    conn.close()


if __name__ == "__main__":
    main()
