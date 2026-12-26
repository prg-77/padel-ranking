import argparse
import concurrent.futures
import datetime
import html as html_lib
import json
import re
import sqlite3
import sys
import threading
import time
import unicodedata
import zlib
from collections import defaultdict
from difflib import SequenceMatcher
from html.parser import HTMLParser
from pathlib import Path

import requests

# Permitir importar build_premier_seed y sync_earnings desde scripts/
SCRIPT_DIR = Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import build_premier_seed as seed_mod
import sync_earnings as earn_mod

BASE_DIR = SCRIPT_DIR.parent
DB_PATH = earn_mod.DB_PATH
CATALOG_PATH = BASE_DIR / "data" / "matchscorer_catalog.json"
WIDGET_BASE = "https://widget.matchscorerlive.com/screen/resultsbyday"

USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

# Mapeo completo ISO-3 / IOC (usado en /images/flags/XXX.jpg) -> ISO-2
ISO3_TO_ISO2 = {
    "ESP": "ES", "ARG": "AR", "ITA": "IT", "FRA": "FR", "BRA": "BR",
    "PRT": "PT", "POR": "PT", "SWE": "SE", "BEL": "BE", "NLD": "NL", "NED": "NL",
    "GBR": "GB", "ENG": "GB", "SCO": "GB", "MEX": "MX", "CHL": "CL", "CHI": "CL",
    "PRY": "PY", "PAR": "PY", "URY": "UY", "URU": "UY", "USA": "US",
    "EGY": "EG", "ARE": "AE", "UAE": "AE", "QAT": "QA", "KWT": "KW", "KUW": "KW",
    "SAU": "SA", "KSA": "SA", "DEU": "DE", "GER": "DE", "CHE": "CH", "SUI": "CH",
    "AUT": "AT", "POL": "PL", "DNK": "DK", "DEN": "DK", "FIN": "FI", "NOR": "NO",
    "HRV": "HR", "CRO": "HR", "GRC": "GR", "GRE": "GR", "CZE": "CZ", "HUN": "HU",
    "ROU": "RO", "BGR": "BG", "BUL": "BG", "SRB": "RS", "SVN": "SI", "SLO": "SI",
    "SVK": "SK", "LTU": "LT", "EST": "EE", "LVA": "LV", "LAT": "LV", "UKR": "UA",
    "IRL": "IE", "LUX": "LU", "MCO": "MC", "MON": "MC", "AND": "AD", "MLT": "MT",
    "CYP": "CY", "ISL": "IS", "TUR": "TR", "ISR": "IL", "RUS": "RU",
    "COL": "CO", "VEN": "VE", "ECU": "EC", "PER": "PE", "BOL": "BO",
    "CRI": "CR", "CRC": "CR", "PAN": "PA", "DOM": "DO", "GTM": "GT", "GUA": "GT",
    "SLV": "SV", "ESA": "SV", "HND": "HN", "HON": "HN", "PRI": "PR", "PUR": "PR",
    "CAN": "CA", "AUS": "AU", "NZL": "NZ", "JPN": "JP", "CHN": "CN", "KOR": "KR",
    "IND": "IN", "THA": "TH", "IDN": "ID", "INA": "ID", "MYS": "MY", "MAS": "MY",
    "PHL": "PH", "PHI": "PH", "SGP": "SG", "SIN": "SG", "HKG": "HK", "TWN": "TW",
    "ZAF": "ZA", "RSA": "ZA", "MAR": "MA", "TUN": "TN", "DZA": "DZ", "ALG": "DZ",
    "SEN": "SN", "NGA": "NG", "KEN": "KE", "OMN": "OM", "OMA": "OM", "BHR": "BH",
    "BRN": "BH", "LBN": "LB", "LIB": "LB", "JOR": "JO", "IRN": "IR", "IRI": "IR",
    "BIH": "BA", "TTO": "TT", "TRI": "TT", "CUB": "CU", "NIC": "NI", "NCA": "NI",
}

# Alias directos a jugadores activos cuyo nombre/inicial en MatchScorerLive difiere del de Padel API
# (ej. Eduardo Agustín Torre aparece como "E. Torre", Marina Martínez Lobo como "M. Martinez Lobo")
KNOWN_ACTIVE_ALIAS_IDS: dict[tuple[str, str, str], int] = {
    ("e", "torre", "men"): 64,               # Agustin Torre
    ("m", "martinez lobo", "women"): 456,    # Marina Lobo
}

# Jugadores retirados/históricos confirmados (coincide con IDs de build_premier_seed.py)
# Prioritarios (se resuelven antes de la tabla de activos para no colisionar con homónimos menores).
# Cada entrada es una lista de tuplas (id, nombre, nat) para soportar gemelas (ej. Mapi y Majo).
KNOWN_RETIRED_PRIORITY: dict[tuple[str, str, str], list[tuple[int, str, str]]] = {
    ("p", "lima", "men"): [(-1001, "Pablo Lima", "BR")],
    ("f", "belasteguin", "men"): [(-1002, "Fernando Belasteguín", "AR")],
    ("j", "diaz", "men"): [(-1003, "Juan Martín Díaz", "ES")],
    ("j", "martin diaz", "men"): [(-1003, "Juan Martín Díaz", "ES")],
    ("j", "diaz martinez", "men"): [(-1003, "Juan Martín Díaz", "ES")],
    ("m", "sanchez alayeto", "women"): [
        (-1004, "Mapi Sánchez Alayeto", "ES"),
        (-1021, "Majo Sánchez Alayeto", "ES"),
    ],
    ("e", "amatriain", "women"): [(-1005, "Eli Amatriaín", "ES")],
    ("e", "amatriain armas", "women"): [(-1005, "Eli Amatriaín", "ES")],
    ("c", "reiter", "women"): [(-1006, "Cecilia Reiter", "AR")],
    ("a", "gomez silingo", "men"): [(-1007, "Agustín Gómez Silingo", "AR")],
    ("a", "silingo", "men"): [(-1007, "Agustín Gómez Silingo", "AR")],
    ("c", "navarro bjork", "women"): [(-1009, "Carolina Navarro", "SE")],
    ("c", "navarro", "women"): [(-1009, "Carolina Navarro", "SE")],
    ("m", "marrero marrero", "women"): [(-1010, "Marta Marrero", "ES")],
    ("m", "marrero", "women"): [(-1010, "Marta Marrero", "ES")],
    ("r", "marcos", "men"): [(-1028, "Raúl Marcos", "ES")],
    ("r", "marcos duran", "men"): [(-1028, "Raúl Marcos", "ES")],
    ("p", "vera", "men"): [(-1035, "Pedro Vera", "ES")],
    ("p", "vera castillo", "men"): [(-1035, "Pedro Vera", "ES")],
    ("f", "gomes", "men"): [(-1036, "Francisco Gomes", "BR")],
    ("c", "gomes", "men"): [(-1036, "Francisco Gomes", "BR")],
    ("a", "santana", "men"): [(-1037, "Aday Santana", "ES")],
    ("j", "gaspar", "men"): [(-1038, "José Carlos Gaspar", "ES")],
    ("j", "gaspar campos", "men"): [(-1038, "José Carlos Gaspar", "ES")],
    ("j", "mouliaa", "men"): [(-1039, "José María Mouliaa", "ES")],
    ("j", "mouliaa lopez", "men"): [(-1039, "José María Mouliaa", "ES")],
    ("j", "maria mouliaa", "men"): [(-1039, "José María Mouliaa", "ES")],
    ("m", "moreau", "men"): [(-1040, "Maxime Moreau", "FR")],
    ("c", "jorge alfaro", "men"): [(-1041, "Cándido Jorge Alfaro", "ES")],
    ("c", "alfaro", "men"): [(-1041, "Cándido Jorge Alfaro", "ES")],
    ("l", "pascual rodriguez", "women"): [(-1042, "Lourdes Pascual Rodríguez", "ES")],
    ("l", "pascual dominguez rodriguez", "women"): [(-1042, "Lourdes Pascual Rodríguez", "ES")],
    ("r", "martinez", "men"): [(-1043, "Ricardo Martínez Sánchez", "ES")],
    ("r", "martinez sanchez", "men"): [(-1043, "Ricardo Martínez Sánchez", "ES")],
    ("c", "castillo velarde", "women"): [(-1044, "Carla Castillo Velarde", "ES")],
}

# Retirados/inactivos de respaldo (solo se aplican si NO existe coincidencia libre en jugadores activos)
KNOWN_RETIRED_FALLBACK: dict[tuple[str, str, str], list[tuple[int, str, str]]] = {
    ("i", "ramirez", "men"): [(-1008, "Iván Ramírez", "ES")],
    ("i", "ramirez del campo", "men"): [(-1008, "Iván Ramírez", "ES")],
    ("m", "semmler", "men"): [(-1011, "Miguel Semmler", "ES")],
    ("m", "semmler arranz", "men"): [(-1011, "Miguel Semmler", "ES")],
    ("a", "soriano perez", "women"): [(-1012, "Arantxa Soriano", "ES")],
    ("a", "soriano", "women"): [(-1012, "Arantxa Soriano", "ES")],
    ("s", "pujals perez", "women"): [(-1013, "Sara Pujals", "ES")],
    ("s", "pujals", "women"): [(-1013, "Sara Pujals", "ES")],
    ("c", "pappacena", "women"): [(-1014, "Chiara Pappacena", "IT")],
    ("m", "carmen villalba sanchez", "women"): [(-1015, "Mari Carmen Villalba", "ES")],
    ("m", "villalba sanchez", "women"): [(-1015, "Mari Carmen Villalba", "ES")],
    ("m", "villalba", "women"): [(-1015, "Mari Carmen Villalba", "ES")],
    ("r", "rivera", "men"): [(-1016, "Rubén Rivera", "ES")],
    ("r", "rivera serra", "men"): [(-1016, "Rubén Rivera", "ES")],
    ("j", "ginier barbier", "women"): [(-1017, "Jessica Ginier", "FR")],
    ("j", "ginier", "women"): [(-1017, "Jessica Ginier", "FR")],
    ("r", "segura aguilar", "women"): [(-1018, "Raquel Segura", "ES")],
    ("r", "segura", "women"): [(-1018, "Raquel Segura", "ES")],
    ("j", "manuel restivo", "men"): [(-1019, "Juan Manuel Restivo", "IT")],
    ("j", "restivo", "men"): [(-1019, "Juan Manuel Restivo", "IT")],
    ("j", "sanchez", "men"): [(-1020, "José David Sánchez", "ES")],
    ("j", "david sanchez", "men"): [(-1020, "José David Sánchez", "ES")],
    ("j", "ruiz", "men"): [(-1023, "Jorge Ruiz", "ES")],
    ("j", "ruiz gutierrez", "men"): [(-1023, "Jorge Ruiz", "ES")],
}

# Apellidos muy frecuentes donde conviene conservar nacionalidad en el hash de respaldo
COMMON_SURNAMES = {
    "garcia", "martinez", "lopez", "sanchez", "gonzalez", "rodriguez",
    "fernandez", "perez", "gomez", "ruiz", "diaz", "martin", "hernandez",
    "jimenez", "moreno", "alvarez", "munoz", "romero", "navarro", "torres",
}

LOCAL_SPELLING_VARIANTS = {
    "augsburguer": "augsburger",
    "fdz": "fernandez",
    "glez": "gonzalez",
    "mtz": "martinez",
    "rdz": "rodriguez",
    "hdez": "hernandez",
}

# Nombres de pila que MatchScorerLive a veces mete delante del apellido (ej. "L. Roman Augsburger")
MIDDLE_NAMES = {
    "roman", "manuel", "antonio", "jose", "luis", "carlos", "daniel", "david",
    "gabriel", "miguel", "javier", "alberto", "alejandro", "andres", "angel",
    "enrique", "eduardo", "fernando", "francisco", "ignacio", "jesus", "joaquin",
    "jorge", "juan", "pablo", "pedro", "rafael", "ramon", "rodrigo", "santiago",
    "tomas", "vicente", "victor", "agustin", "federico", "martin", "nicolas",
    "matias", "sebastian", "emiliano", "facundo", "gaston", "german", "gonzalo",
    "hernan", "ivan", "leandro", "leonel", "luciano", "marcos", "mariano",
    "maximiliano", "nahuel", "patricio", "ramiro", "valentin", "diego", "raul",
    "sergio", "mario", "oscar", "ruben", "hector", "cesar", "felix", "julian",
    "maria", "virginia", "carmen", "pilar", "teresa", "belen", "eugenia",
    "victoria", "isabel", "sofia", "elena", "lucia", "ana", "rosa", "laura",
    "paula", "claudia", "marta", "beatriz", "andrea", "carolina", "cristina",
    "patricia", "raquel", "sara", "veronica", "alejandra", "alicia", "rocio",
    "esther", "nuria", "ines", "julia", "alba", "noa", "eva", "marina",
}

# Mapa bidireccional de apodos/nombres compuestos -> iniciales alternativas válidas
EXTRA_INITIALS_BY_FIRSTNAME = {
    "tino": {"v"},             # Valentino "Tino" Libaak
    "valentino": {"t"},
    "tolito": {"l"},           # Leonel "Tolito" Aguirre
    "leonel": {"t"},
    "nacho": {"i"},            # Ignacio "Nacho" Vilariño
    "ignacio": {"n"},
    "virginia": {"m"},         # María Virginia Riera
    "carmen": {"m"},           # María del Carmen
    "pilar": {"m"},            # María Pilar
    "teresa": {"m"},           # María Teresa
    "eugenia": {"m"},          # María Eugenia
    "belen": {"m"},            # María Belén
    "francisco": {"p", "c", "x"},  # Paquito, Curro, Xisco, Paco
    "paquito": {"f"},
    "paco": {"f"},
    "curro": {"f"},
    "xisco": {"f"},
    "chiqui": {"f"},
    "jorge": {"c"},            # Coki
    "coki": {"j"},
    "jeronimo": {"m"},         # Momo
    "momo": {"j"},
    "carlos": {"s"},           # Sanyo (Carlos Daniel)
    "sanyo": {"c"},
    "fernando": {"b"},         # Bela
    "bela": {"f"},
    "eduardo": {"l"},          # Lalo Alonso
    "lalo": {"e"},
    "antonio": {"p", "t"},     # Pincho, Tonet
    "pincho": {"a"},
    "tonet": {"a"},
    "enrique": {"k"},          # Keko
    "keko": {"e"},
    "miguel": {"m"},
    "alejandro": {"a"},
    "javier": {"j"},
    "leandro": {"l"},
    "luciano": {"l"},
    "maximiliano": {"m"},
    "agustin": {"a", "e"},     # Eduardo Agustín Torre
    "beatriz": {"b"},
    "delfina": {"d"},
    "patricia": {"p"},
    "ariana": {"a"},
    "alejandra": {"a"},
    "veronica": {"v"},
    "maria": {"m"},
    "jose": {"j"},
    "juan": {"j"},
}

MONTH_MAP = {
    "jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6,
    "jul": 7, "aug": 8, "sep": 9, "oct": 10, "nov": 11, "dec": 12,
    "ene": 1, "abr": 4, "ago": 8, "dic": 12,
}

_thread_local = threading.local()


def get_session() -> requests.Session:
    sess = getattr(_thread_local, "session", None)
    if sess is None:
        sess = requests.Session()
        sess.headers.update({
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-US,en;q=0.9",
        })
        adapter = requests.adapters.HTTPAdapter(pool_connections=16, pool_maxsize=16, max_retries=2)
        sess.mount("https://", adapter)
        sess.mount("http://", adapter)
        _thread_local.session = sess
    return sess


def strip_accents_lower(text: str) -> str:
    s = unicodedata.normalize("NFKD", html_lib.unescape(text or ""))
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    return re.sub(r"[^a-zA-Z0-9\s]", " ", s).lower()


def norm_tokens(text: str, drop_particles: bool = True) -> list[str]:
    # Unir prefijos árabes con guion o espacio (ej. "Al-Kuwari" / "Al Kuwari" -> "alkuwari")
    cleaned = re.sub(r"\bal[\s\-]+([a-zA-Z]{3,})\b", r"al\1", strip_accents_lower(text))
    toks = [t for t in cleaned.split() if t]
    if drop_particles:
        toks = [t for t in toks if t not in seed_mod.PARTICLES]
    return [LOCAL_SPELLING_VARIANTS.get(seed_mod.SPELLING_VARIANTS.get(t, t), seed_mod.SPELLING_VARIANTS.get(t, t)) for t in toks]


def surname_from_canonical_name(full_name: str) -> str:
    """Extrae los apellidos normalizados de un nombre en CANONICAL_TOURNAMENTS."""
    toks = norm_tokens(full_name, drop_particles=True)
    if len(toks) <= 1:
        return toks[0] if toks else ""
    return " ".join(toks[1:])


def map_flag_to_iso2(src: str) -> str:
    m = re.search(r"/([A-Za-z]{2,3})\.(?:jpg|jpeg|png|svg|webp)", src or "", re.I)
    if not m:
        return ""
    code = m.group(1).upper()
    if len(code) == 2:
        return code
    return ISO3_TO_ISO2.get(code, "")


# ==============================================================================
# PARSER HTML DE WIDGET.MATCHSCORERLIVE.COM (SIN DEPENDENCIAS EXTERNAS)
# ==============================================================================
class MatchScorerDayParser(HTMLParser):
    """
    Extrae todos los partidos de una página /screen/resultsbyday/FIP-YYYY-XXXX/D?t=tol.
    Soporta tanto un partido por <table> como varios partidos consecutivos en la misma tabla.
    """

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.matches: list[dict] = []
        self._cur_header: tuple[str, str] | None = None
        self._cur_teams: list[dict] = []

        # Estado de cabecera <th>
        self._in_th = False
        self._in_th_b = False
        self._in_th_div = False
        self._th_b_buf: list[str] = []
        self._th_div_buf: list[str] = []

        # Estado de fila de equipo <tr>
        self._in_tr = False
        self._tr_team: dict | None = None
        self._in_team_td = False
        self._team_td_depth = 0

        # Estado dentro de un jugador
        self._cur_flag = ""
        self._in_name_div = False
        self._name_div_depth = 0
        self._in_name_span = False
        self._name_span_buf: list[str] = []
        self._cur_player_spans: list[str] = []
        self._cur_player_winner = False

        # Estado de celda de set <td class="set ...">
        self._in_set_td = False
        self._set_td_buf: list[str] = []
        self._in_set_sup = False

    def _flush_match_if_ready(self) -> None:
        if self._cur_header and len(self._cur_teams) == 2:
            cat_raw, round_raw = self._cur_header
            self.matches.append({
                "category_raw": cat_raw.strip(),
                "round_raw": round_raw.strip(),
                "team_1": self._cur_teams[0],
                "team_2": self._cur_teams[1],
            })
            self._cur_teams = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = dict(attrs)
        cls_list = (attr_map.get("class") or "").split()
        cls_set = set(cls_list)

        if tag == "th":
            self._in_th = True
            self._th_b_buf = []
            self._th_div_buf = []
            return

        if self._in_th:
            if tag == "b":
                self._in_th_b = True
            elif tag == "div":
                self._in_th_div = True
            return

        if tag == "tr":
            self._in_tr = True
            self._tr_team = None
            return

        if self._in_tr and tag == "td":
            if "team" in cls_set:
                self._in_team_td = True
                self._team_td_depth = 1
                self._tr_team = {"players": [], "is_winner": False, "sets": []}
                self._cur_flag = ""
                return
            if "set" in cls_set and self._tr_team is not None:
                self._in_set_td = True
                self._set_td_buf = []
                self._in_set_sup = False
                return

        if self._in_set_td and tag == "sup":
            # Ignorar puntuación del tiebreak en <sup>5</sup> para leer el set limpio (7)
            self._in_set_sup = True
            return

        if self._in_team_td:
            if tag == "td":
                self._team_td_depth += 1
            elif tag == "img" and "flags" in cls_set:
                self._cur_flag = map_flag_to_iso2(attr_map.get("src") or "")
            elif tag == "i" and ("fa-check" in cls_set or "check-primary" in cls_set):
                if self._tr_team is not None:
                    self._tr_team["is_winner"] = True
            elif tag == "div" and "line-thin" in cls_set:
                self._in_name_div = True
                self._name_div_depth = 1
                self._cur_player_spans = []
                self._cur_player_winner = "winner" in cls_set
            elif self._in_name_div:
                if tag == "div":
                    self._name_div_depth += 1
                elif tag == "span":
                    self._in_name_span = True
                    self._name_span_buf = []

    def handle_endtag(self, tag: str) -> None:
        if self._in_th:
            if tag == "b":
                self._in_th_b = False
            elif tag == "div":
                self._in_th_div = False
            elif tag == "th":
                self._in_th = False
                cat_txt = " ".join("".join(self._th_b_buf).split())
                rnd_txt = " ".join("".join(self._th_div_buf).split())
                if cat_txt and rnd_txt:
                    self._flush_match_if_ready()
                    self._cur_header = (cat_txt, rnd_txt)
                    self._cur_teams = []
            return

        if self._in_set_td:
            if tag == "sup":
                self._in_set_sup = False
            elif tag == "td":
                self._in_set_td = False
                if self._tr_team is not None:
                    val = " ".join("".join(self._set_td_buf).split())
                    self._tr_team["sets"].append(val)
            return

        if self._in_team_td:
            if self._in_name_div:
                if tag == "span" and self._in_name_span:
                    self._in_name_span = False
                    txt = " ".join("".join(self._name_span_buf).split())
                    if txt:
                        self._cur_player_spans.append(txt)
                elif tag == "div":
                    self._name_div_depth -= 1
                    if self._name_div_depth <= 0:
                        self._in_name_div = False
                        if self._tr_team is not None and self._cur_player_spans:
                            if len(self._cur_player_spans) >= 2:
                                init_part = self._cur_player_spans[0]
                                surname_part = " ".join(self._cur_player_spans[1:])
                            else:
                                # Por si viene todo en un único span
                                parts = self._cur_player_spans[0].split()
                                init_part = parts[0] if len(parts) > 1 else ""
                                surname_part = " ".join(parts[1:]) if len(parts) > 1 else parts[0]
                            self._tr_team["players"].append({
                                "initial": init_part.strip(),
                                "surname": surname_part.strip(),
                                "nationality": self._cur_flag,
                            })
                            if self._cur_player_winner:
                                self._tr_team["is_winner"] = True
                            self._cur_flag = ""
            if tag == "td":
                self._team_td_depth -= 1
                if self._team_td_depth <= 0:
                    self._in_team_td = False
            return

        if tag == "tr" and self._in_tr:
            self._in_tr = False
            if self._tr_team is not None and len(self._tr_team["players"]) == 2:
                self._cur_teams.append(self._tr_team)
                self._flush_match_if_ready()
            self._tr_team = None

    def handle_data(self, data: str) -> None:
        if self._in_th:
            if self._in_th_b:
                self._th_b_buf.append(data)
            elif self._in_th_div:
                self._th_div_buf.append(data)
            return
        if self._in_set_td and not self._in_set_sup:
            self._set_td_buf.append(data)
            return
        if self._in_name_span:
            self._name_span_buf.append(data)


def parse_day_html(html_text: str) -> list[dict]:
    parser = MatchScorerDayParser()
    parser.feed(html_text)
    parser.close()
    return parser.matches


def classify_category_and_draw(category_raw: str, round_raw: str) -> tuple[str | None, str | None]:
    """Devuelve (category, draw) donde category in ('men', 'women') y draw in ('main', 'qualy')."""
    c = strip_accents_lower(category_raw)
    r = strip_accents_lower(round_raw)

    if any(k in c for k in ("qualif", "previa", "pre previa", "pre-previa")) or re.match(r"^q\d", r):
        draw = "qualy"
    else:
        draw = "main"

    if any(k in c for k in ("women", "female", "femen", "ladies")):
        cat = "women"
    elif any(k in c for k in ("men", "male", "mascul")):
        cat = "men"
    else:
        return None, None

    return cat, draw


def normalize_widget_round(round_raw: str, level: str) -> str | None:
    r = " ".join(strip_accents_lower(round_raw).split())
    if not r or re.match(r"^q\d", r) or "qualif" in r or "previa" in r:
        return None
    if any(k in r for k in ("3rd", "third", "bronze", "3 4", "tercer")):
        return "3RD"
    if "semi" in r or r == "sf":
        return "SF"
    if "quarter" in r or "cuarto" in r or r == "qf":
        return "QF"
    if "final" in r or r == "f":
        return "F"
    if "64" in r:
        return "R64"
    if "32" in r:
        return "R32"
    if "16" in r or "octav" in r:
        return "R16"
    if "1 8" in r:
        return "R16"
    if "1 16" in r:
        return "R32"
    if "1 32" in r:
        return "R64"
    # Fallback genérico para etiquetas tipo "First Round" / "Round 1" (se refina luego por conteo)
    if any(k in r for k in ("round 1", "1st round", "first round", "r1")):
        return "ROUND_1"
    if any(k in r for k in ("round 2", "2nd round", "second round", "r2")):
        return "ROUND_2"
    return None


def extract_set_pairs(team_1: dict, team_2: dict, winner_side: str) -> tuple[list[tuple[int, int]], bool]:
    """Devuelve ([(w_games, l_games), ...], played_real)."""
    s1 = team_1.get("sets") or []
    s2 = team_2.get("sets") or []
    pairs: list[tuple[int, int]] = []
    for a, b in zip(s1, s2):
        ma = re.match(r"^\s*(\d+)", a)
        mb = re.match(r"^\s*(\d+)", b)
        if ma and mb:
            ga, gb = int(ma.group(1)), int(mb.group(1))
            if winner_side == "team_1":
                pairs.append((ga, gb))
            else:
                pairs.append((gb, ga))
    played_real = len(pairs) > 0 and any((g1 > 0 or g2 > 0) for g1, g2 in pairs)
    return pairs, played_real


def parse_canonical_score(score_str: str) -> list[tuple[int, int]]:
    pairs: list[tuple[int, int]] = []
    for m in re.finditer(r"(\d+)\s*-\s*(\d+)", score_str or ""):
        pairs.append((int(m.group(1)), int(m.group(2))))
    return pairs


def extract_days_from_html(html_text: str, widget_id: str) -> list[int]:
    days = {int(d) for d in re.findall(rf"{re.escape(widget_id)}/(\d+)", html_text)}
    return sorted(days)


def extract_dates_from_html(html_text: str, season: int) -> list[datetime.date]:
    """Intenta extraer fechas de los tabs de días en el HTML del widget (si están presentes)."""
    found: list[datetime.date] = []
    # Formato típico "04 Oct" / "Oct 04" / "04/10"
    for m in re.finditer(r"\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|Ene|Abr|Ago|Dic)\b", html_text, re.I):
        day, mon = int(m.group(1)), MONTH_MAP.get(m.group(2).lower()[:3])
        if mon and 1 <= day <= 31:
            try:
                found.append(datetime.date(season, mon, day))
            except ValueError:
                pass
    for m in re.finditer(r"\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2})\b", html_text, re.I):
        mon, day = MONTH_MAP.get(m.group(1).lower()[:3]), int(m.group(2))
        if mon and 1 <= day <= 31:
            try:
                found.append(datetime.date(season, mon, day))
            except ValueError:
                pass
    return sorted(set(found))


# ==============================================================================
# ESCÁNER DIRECTO DE WIDGET.MATCHSCORERLIVE.COM (SIN TOCAR PADELFIP.COM)
# ==============================================================================
def build_canonical_events(seasons: set[int]) -> list[dict]:
    events = []
    for row in seed_mod.CANONICAL_TOURNAMENTS:
        season, name, level, start_date, end_date, mw, mr, ms, ww, wr, ws = row
        if season not in seasons:
            continue
        slug = seed_mod.canonical_tournament_slug(name, level)
        start_dt = datetime.date.fromisoformat(start_date)
        end_dt = datetime.date.fromisoformat(end_date)
        iso_weeks = sorted({start_dt.isocalendar()[1], end_dt.isocalendar()[1]})
        events.append({
            "event_id": f"{season}-{slug}",
            "season": season,
            "tournament": name,
            "level": level,
            "slug": slug,
            "start_date": start_date,
            "end_date": end_date,
            "end_dt": end_dt,
            "iso_weeks": iso_weeks,
            "men": {
                "winners": mw,
                "runners": mr,
                "score": parse_canonical_score(ms or ""),
                "score_raw": ms or "",
            } if mw else None,
            "women": {
                "winners": ww,
                "runners": wr,
                "score": parse_canonical_score(ws or ""),
                "score_raw": ws or "",
            } if ww else None,
        })
    return events


def pair_surname_match_score(widget_players: list[dict], canonical_pair: tuple[str, str]) -> float:
    """Devuelve puntuación 0..1 comparando los apellidos de una pareja del widget vs la canónica."""
    if len(widget_players) != 2 or not canonical_pair or len(canonical_pair) != 2:
        return 0.0
    w_surnames = [norm_tokens(p["surname"]) for p in widget_players]
    c_surnames = [norm_tokens(surname_from_canonical_name(n)) for n in canonical_pair]

    def one_pair_sim(wt: list[str], ct: list[str]) -> float:
        if not wt or not ct:
            return 0.0
        if wt == ct:
            return 1.0
        # Coincidencia por primer apellido o subsecuencia
        if wt[0] == ct[0] or wt[-1] == ct[-1] or set(wt).issubset(set(ct)) or set(ct).issubset(set(wt)):
            return 0.92
        return SequenceMatcher(None, " ".join(wt), " ".join(ct)).ratio()

    direct = 0.5 * (one_pair_sim(w_surnames[0], c_surnames[0]) + one_pair_sim(w_surnames[1], c_surnames[1]))
    swapped = 0.5 * (one_pair_sim(w_surnames[0], c_surnames[1]) + one_pair_sim(w_surnames[1], c_surnames[0]))
    return max(direct, swapped)


def probe_widget_id(widget_id: str, season: int) -> dict | None:
    """
    Sondea 1 widget_id en widget.matchscorerlive.com.
    Si existe, descarga el día de finales y extrae las finales (M y F) para identificación.
    """
    sess = get_session()
    try:
        r1 = sess.get(f"{WIDGET_BASE}/{widget_id}/1?t=tol", timeout=10)
        if r1.status_code != 200:
            return None
    except requests.RequestException:
        return None

    h1 = r1.text
    days = extract_days_from_html(h1, widget_id)
    if not days and "player-names" not in h1:
        return None

    max_day = max(days) if days else 1
    finals_by_cat: dict[str, list[dict]] = defaultdict(list)
    all_dates = extract_dates_from_html(h1, season)

    # Revisar día final (y penúltimo por si hubo lluvia o jornada previa)
    check_days = [max_day] if max_day == 1 else [max_day, max_day - 1]
    for d in check_days:
        html_d = h1 if d == 1 else None
        if html_d is None:
            try:
                rd = sess.get(f"{WIDGET_BASE}/{widget_id}/{d}?t=tol", timeout=10)
                if rd.status_code != 200:
                    continue
                html_d = rd.text
            except requests.RequestException:
                continue

        all_dates = sorted(set(all_dates) | set(extract_dates_from_html(html_d, season)))
        for m in parse_day_html(html_d):
            cat, draw = classify_category_and_draw(m["category_raw"], m["round_raw"])
            if not cat or draw != "main":
                continue
            r_code = normalize_widget_round(m["round_raw"], "p1")
            if r_code != "F":
                continue
            t1, t2 = m["team_1"], m["team_2"]
            if t1["is_winner"] and not t2["is_winner"]:
                win_t, lose_t, wside = t1, t2, "team_1"
            elif t2["is_winner"] and not t1["is_winner"]:
                win_t, lose_t, wside = t2, t1, "team_2"
            else:
                continue
            score_pairs, played = extract_set_pairs(t1, t2, wside)
            finals_by_cat[cat].append({
                "winners": win_t["players"],
                "runners": lose_t["players"],
                "score": score_pairs,
                "played": played,
            })

        if len(finals_by_cat) == 2:
            break

    if not finals_by_cat:
        return None

    m_wk = re.match(r"^FIP-\d{4}-(\d+)(\d{2})$", widget_id)
    widget_week = int(m_wk.group(1)) if m_wk else 0

    return {
        "widget_id": widget_id,
        "season": season,
        "widget_week": widget_week,
        "max_day": max_day,
        "days": days or [1],
        "dates": [dt.isoformat() for dt in all_dates],
        "finals": finals_by_cat,
    }


def score_widget_against_event(probe: dict, event: dict) -> float:
    """Puntúa qué tan bien encaja un widget sondeado con un torneo oficial de CANONICAL_TOURNAMENTS."""
    if probe["season"] != event["season"]:
        return -1.0

    cat_scores: list[float] = []
    score_bonus = 0.0

    for cat in ("men", "women"):
        ev_cat = event.get(cat)
        pr_list = probe["finals"].get(cat)
        if not ev_cat or not pr_list:
            continue
        best_cat_sim = -1.0
        best_cat_bonus = 0.0
        for pr_cat in pr_list:
            w_sim = pair_surname_match_score(pr_cat["winners"], ev_cat["winners"])
            r_sim = pair_surname_match_score(pr_cat["runners"], ev_cat["runners"])
            if w_sim >= 0.80 and r_sim >= 0.80:
                sim = 0.5 * (w_sim + r_sim)
                b = 0.0
                if ev_cat["score"] and pr_cat["score"]:
                    b = 25.0 if ev_cat["score"] == pr_cat["score"] else -35.0
                if (sim + b / 100.0) > (best_cat_sim + best_cat_bonus / 100.0):
                    best_cat_sim = sim
                    best_cat_bonus = b
        if best_cat_sim < 0.80:
            # Si ambos existen para la misma categoría y ninguna final coincide, descartar
            return -1.0
        cat_scores.append(best_cat_sim)
        score_bonus += best_cat_bonus

    if not cat_scores:
        return -1.0

    # Si el torneo tenía M y F y el widget también, exigimos que coincidan ambos (ya validado arriba)
    both_cats_bonus = 20.0 if len(cat_scores) == 2 else 0.0

    # Proximidad de semana (algunos torneos como Rotterdam P2 2026 se movieron 2-3 semanas)
    week_dist = min(abs(probe["widget_week"] - w) for w in event["iso_weeks"])
    if week_dist > 10:
        return -1.0
    week_score = max(0.0, 20.0 - 3.0 * week_dist)

    # Si hay fechas explícitas en los tabs del widget, premiar coincidencia exacta
    date_bonus = 0.0
    if probe.get("dates"):
        end_dt = event["end_dt"]
        min_day_diff = min(abs((datetime.date.fromisoformat(d) - end_dt).days) for d in probe["dates"])
        if min_day_diff <= 2:
            date_bonus = 35.0
        elif min_day_diff > 10:
            return -1.0

    return 100.0 * (sum(cat_scores) / len(cat_scores)) + both_cats_bonus + score_bonus + week_score + date_bonus


def discover_catalog_for_season(
    season: int,
    events: list[dict],
    existing_map: dict[str, dict],
    workers: int = 10,
) -> dict[str, dict]:
    """Escanea widget.matchscorerlive.com para encontrar todos los widget_id de una temporada."""
    unmatched = [e for e in events if e["event_id"] not in existing_map]
    if not unmatched:
        print(f"  [{season}] Todos los {len(events)} torneos ya están en el catálogo.")
        return existing_map

    probed_ids: set[str] = {v["widget_id"] for v in existing_map.values() if v.get("season") == season}
    matched_widget_ids: set[str] = set(probed_ids)

    def run_pass(candidate_ids: list[str], pass_label: str) -> None:
        nonlocal unmatched
        todo = [cid for cid in candidate_ids if cid not in probed_ids]
        if not todo or not unmatched:
            return
        probed_ids.update(todo)
        print(f"  [{season}] {pass_label}: sondeando {len(todo)} códigos para {len(unmatched)} torneos pendientes...")

        found_probes: list[dict] = []
        with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as ex:
            for res in ex.map(lambda cid: probe_widget_id(cid, season), todo):
                if res is not None:
                    found_probes.append(res)

        if not found_probes:
            return

        # Emparejamiento voraz por mayor puntuación (mejor par widget <-> evento primero)
        pairs: list[tuple[float, dict, dict]] = []
        for pr in found_probes:
            if pr["widget_id"] in matched_widget_ids:
                continue
            for ev in unmatched:
                sc = score_widget_against_event(pr, ev)
                if sc >= 85.0:
                    pairs.append((sc, pr, ev))

        pairs.sort(key=lambda x: -x[0])
        newly_matched_events: set[str] = set()
        for sc, pr, ev in pairs:
            if ev["event_id"] in newly_matched_events or pr["widget_id"] in matched_widget_ids:
                continue
            newly_matched_events.add(ev["event_id"])
            matched_widget_ids.add(pr["widget_id"])
            existing_map[ev["event_id"]] = {
                "event_id": ev["event_id"],
                "widget_id": pr["widget_id"],
                "season": season,
                "tournament": ev["tournament"],
                "level": ev["level"],
                "slug": ev["slug"],
                "start_date": ev["start_date"],
                "end_date": ev["end_date"],
                "max_day": pr["max_day"],
                "days": pr["days"],
                "match_score": round(sc, 1),
            }
            print(f"    [OK] {ev['season']} {ev['tournament']:<22} -> {pr['widget_id']} (días={pr['max_day']}, score={sc:.1f})")

        unmatched = [e for e in events if e["event_id"] not in existing_map]

    # Pasada 1: semanas exactas ±2, sufijos 01..12 (cubre >90% de los torneos en ~5-8s)
    weeks_p1: list[int] = []
    for delta in (0, -1, 1, -2, 2):
        for ev in unmatched:
            for w in ev["iso_weeks"]:
                wk = w + delta
                if 1 <= wk <= 53 and wk not in weeks_p1:
                    weeks_p1.append(wk)
    cands_p1 = [f"FIP-{season}-{wk}{idx:02d}" for wk in weeks_p1 for idx in range(1, 13)]
    run_pass(cands_p1, "Pasada 1 (semanas ±2, 01-12)")

    # Pasada 2: semanas ±3, sufijos 13..24 (para semanas muy cargadas de FIP Tour)
    if unmatched:
        weeks_p2: list[int] = []
        for delta in (0, -1, 1, -2, 2, -3, 3):
            for ev in unmatched:
                for w in ev["iso_weeks"]:
                    wk = w + delta
                    if 1 <= wk <= 53 and wk not in weeks_p2:
                        weeks_p2.append(wk)
        cands_p2 = [f"FIP-{season}-{wk}{idx:02d}" for wk in weeks_p2 for idx in range(1, 25)]
        run_pass(cands_p2, "Pasada 2 (semanas ±3, 01-24)")

    # Pasada 3: semanas ±6, sufijos 01..30 (por si algún torneo se reprogramó >3 semanas)
    if unmatched:
        weeks_p3: list[int] = []
        for delta in range(-6, 7):
            for ev in unmatched:
                for w in ev["iso_weeks"]:
                    wk = w + delta
                    if 1 <= wk <= 53 and wk not in weeks_p3:
                        weeks_p3.append(wk)
        cands_p3 = [f"FIP-{season}-{wk}{idx:02d}" for wk in weeks_p3 for idx in range(1, 31)]
        run_pass(cands_p3, "Pasada 3 (semanas ±6, 01-30)")

    if unmatched:
        print(f"  [Aviso {season}] Sin localizar automáticamente ({len(unmatched)}): {[e['tournament'] for e in unmatched]}")
    return existing_map


# ==============================================================================
# RESOLUCIÓN DE JUGADORES (A. Tapia + ARG -> player_id real en data/padel.db)
# ==============================================================================
class PlayerResolver:
    def __init__(self, conn: sqlite3.Connection) -> None:
        self.conn = conn
        self.conn.execute("""
            CREATE TABLE IF NOT EXISTS earnings_player_aliases (
                alias_key TEXT PRIMARY KEY,
                player_id INTEGER NOT NULL,
                player_name TEXT NOT NULL,
                nationality TEXT
            )
        """)
        self.by_cat: dict[str, list[dict]] = {"men": [], "women": []}
        self.cache: dict[str, tuple[int, str, str]] = {}
        self._load_players()

    def _load_players(self) -> None:
        has_snapshots = self.conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ranking_snapshots'"
        ).fetchone() is not None
        has_api_earnings = self.conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'premier_earnings'"
        ).fetchone() is not None

        api_pp_ids: set[int] = set()
        if has_api_earnings:
            api_pp_ids = {
                int(r[0]) for r in self.conn.execute(
                    "SELECT DISTINCT player_id FROM premier_earnings WHERE source = 'padelapi' AND player_id > 0"
                ).fetchall()
            }

        if has_snapshots:
            rows = self.conn.execute(
                """
                SELECT
                    p.id,
                    p.name,
                    p.short_name,
                    p.category,
                    p.nationality,
                    (
                        SELECT MIN(rs.ranking)
                        FROM ranking_snapshots rs
                        WHERE rs.player_id = p.id AND rs.ranking_type = 'official'
                    ) AS best_rank
                FROM players p
                WHERE p.id > 0
                """
            ).fetchall()
        else:
            rows = [
                (r[0], r[1], r[2], r[3], r[4], None)
                for r in self.conn.execute(
                    "SELECT id, name, short_name, category, nationality FROM players WHERE id > 0"
                ).fetchall()
            ]

        for pid, name, short_name, cat, nat, best_rank in rows:
            toks = norm_tokens(name, drop_particles=True)
            if not toks:
                continue
            first_tok = toks[0]
            valid_initials = {first_tok[0]}
            # Añadir iniciales alternativas por apodo (p. ej. Francisco -> P de Paquito)
            if first_tok in EXTRA_INITIALS_BY_FIRSTNAME:
                valid_initials |= EXTRA_INITIALS_BY_FIRSTNAME[first_tok]
            if first_tok in seed_mod.NICKNAME_EXPANSION:
                expanded = seed_mod.NICKNAME_EXPANSION[first_tok].split()
                if expanded:
                    valid_initials.add(expanded[0][0])
            # Nota: NO añadir la inicial de short_name, porque en Padel API short_name es el apellido
            # (ej. 'Rodriguez' en Mario Rodriguez Marcos) y causaba falsos positivos entre apellidos.

            # Segundo nombre posible (p. ej. Jose Antonio -> inicial secundaria 'a')
            second_initial = toks[1][0] if len(toks) >= 3 else ""

            self.by_cat.setdefault(cat, []).append({
                "id": int(pid),
                "name": name,
                "nationality": (nat or "").strip().upper(),
                "tokens": toks,
                "surname_tokens": toks[1:] if len(toks) > 1 else toks,
                "primary_initial": first_tok[0],
                "valid_initials": valid_initials,
                "second_initial": second_initial,
                "rank": int(best_rank) if best_rank is not None else None,
                "in_pp_api": int(pid) in api_pp_ids,
            })

    def rank_candidates(
        self,
        initial_raw: str,
        surname_raw: str,
        nat_iso2: str,
        category: str,
    ) -> list[tuple[tuple[float, int], int, str, str, bool]]:
        """
        Devuelve una lista ordenada (mejor primero) de candidatos:
        [((score, neg_rank), player_id, display_name, nat, is_retired), ...]
        """
        init_letters = [c for c in strip_accents_lower(initial_raw) if c.isalpha()]
        first_init = init_letters[0] if init_letters else ""
        second_init = init_letters[1] if len(init_letters) >= 2 else ""
        s_toks = norm_tokens(surname_raw, drop_particles=True)
        surname_norm = " ".join(s_toks)
        nat = (nat_iso2 or "").strip().upper()

        out: list[tuple[tuple[float, int], int, str, str, bool]] = []
        seen_ids: set[int] = set()

        # 0. Alias explícitos a jugadores activos de padel.db (ej. E. Torre -> Agustin Torre, M. Martinez Lobo -> Marina Lobo)
        if (first_init, surname_norm, category) in KNOWN_ACTIVE_ALIAS_IDS:
            target_pid = KNOWN_ACTIVE_ALIAS_IDS[(first_init, surname_norm, category)]
            for c in self.by_cat.get(category, []):
                if c["id"] == target_pid:
                    out.append(((600.0, -(c["rank"] or 0)), c["id"], c["name"], c["nationality"] or nat, False))
                    seen_ids.add(c["id"])
                    break

        # 1. Retirados prioritarios (leyendas, gemelas Sánchez Alayeto y retirados con homónimos)
        if (first_init, surname_norm, category) in KNOWN_RETIRED_PRIORITY:
            for idx, (pid, dname, rnat) in enumerate(KNOWN_RETIRED_PRIORITY[(first_init, surname_norm, category)]):
                out.append(((500.0 - idx, 0), pid, dname, rnat, True))
                seen_ids.add(pid)

        # 2. Candidatos activos en data/padel.db
        candidates = self.by_cat.get(category, [])
        active_scored: list[tuple[tuple[float, int], int, str, str, bool]] = []
        for c in candidates:
            if not s_toks or c["id"] in seen_ids:
                continue

            if first_init and first_init not in c["valid_initials"]:
                continue

            c_stoks = c["surname_tokens"]
            if not c_stoks:
                continue

            sim = self._surname_similarity(s_toks, c_stoks)
            if len(s_toks) >= 2 and s_toks[0] == c["tokens"][0]:
                sim = max(sim, self._surname_similarity(s_toks[1:], c_stoks))
            if sim < 0.86:
                continue

            same_nat = bool(nat and c["nationality"] and c["nationality"] == nat)
            diff_nat = bool(nat and c["nationality"] and c["nationality"] != nat)
            rank_val = c["rank"] if c["rank"] is not None else 99999

            if diff_nat:
                if sim < 0.94 or rank_val > 300:
                    continue

            score = sim * 100.0
            # Coincidencia exacta de todos los apellidos (ej. "M. Sanchez" -> Maxi Sanchez antes que Maxi Sanchez Blasco)
            if s_toks == c_stoks:
                score += 22.0
            if first_init and first_init == c["primary_initial"]:
                score += 4.0

            if same_nat:
                score += 40.0
            elif not nat or not c["nationality"]:
                score += 10.0

            if second_init and c["second_initial"] == second_init:
                score += 12.0

            if rank_val <= 60:
                score += 16.0
            elif rank_val <= 150:
                score += 12.0
            elif rank_val <= 300:
                score += 7.0
            elif rank_val <= 600:
                score += 2.0

            if c["in_pp_api"]:
                score += 6.0

            active_scored.append(((round(score, 3), -rank_val), c["id"], c["name"], c["nationality"] or nat, False))

        # 3. Retirados/inactivos de respaldo (ej. Jorge Ruiz -1023)
        # Se puntúan por encima de amateurs con ranking > 600 (que rondan <=144) pero por debajo
        # de jugadores activos del circuito (ranking <= 600, que superan 150-185).
        if (first_init, surname_norm, category) in KNOWN_RETIRED_FALLBACK:
            for idx, (pid, dname, rnat) in enumerate(KNOWN_RETIRED_FALLBACK[(first_init, surname_norm, category)]):
                if pid not in seen_ids:
                    active_scored.append(((148.0 - idx, 0), pid, dname, rnat, True))
                    seen_ids.add(pid)

        active_scored.sort(key=lambda x: x[0], reverse=True)
        for item in active_scored:
            if item[1] not in {x[1] for x in out}:
                out.append(item)

        return out

    def resolve(
        self,
        initial_raw: str,
        surname_raw: str,
        nat_iso2: str,
        category: str,
        excluded_ids: set[int] | None = None,
    ) -> tuple[int, str, str]:
        excluded = excluded_ids or set()
        init_letters = [c for c in strip_accents_lower(initial_raw) if c.isalpha()]
        first_init = init_letters[0] if init_letters else ""
        second_init = init_letters[1] if len(init_letters) >= 2 else ""
        s_toks = norm_tokens(surname_raw, drop_particles=True)
        surname_norm = " ".join(s_toks)
        nat = (nat_iso2 or "").strip().upper()

        alias_key = f"{category}|{first_init}{second_init}|{surname_norm}|{nat}"
        if not excluded and alias_key in self.cache:
            return self.cache[alias_key]

        for _, pid, dname, pnat, is_ret in self.rank_candidates(initial_raw, surname_raw, nat_iso2, category):
            if pid in excluded:
                continue
            if is_ret:
                self._ensure_retired_player(pid, dname, category, pnat)
            res = (pid, dname, pnat)
            if not excluded:
                self.cache[alias_key] = res
            return res

        # 4. Jugador histórico/retirado no presente en rankings actuales (o homónimo sin segundo candidato activo)
        pretty_init = f"{initial_raw.strip()}" if initial_raw.strip() else ""
        pretty_surname = " ".join(w.capitalize() for w in surname_raw.strip().split())
        display_name = f"{pretty_init} {pretty_surname}".strip() or surname_raw.strip()
        nat_part = nat if (len(s_toks) == 1 and surname_norm in COMMON_SURNAMES) else ""
        salt = 0
        while True:
            seed_str = f"{category}|{first_init}|{surname_norm}|{nat_part}" + (f"|dup{salt}" if salt else "")
            stable_hash = zlib.crc32(seed_str.encode("utf-8")) % 800000
            pid = -(100000 + stable_hash)
            if pid not in excluded:
                break
            salt += 1
        self._ensure_retired_player(pid, display_name, category, nat)
        res = (pid, display_name, nat)
        if not excluded:
            self.cache[alias_key] = res
        return res

    def canonical_player_key(self, p: dict, category: str) -> tuple:
        """
        Clave canónica por jugador basada en su mejor candidato para unificar la misma pareja
        entre distintos días del torneo incluso si MatchScorerLive varía bandera, inicial de apodo
        (C. Nieto <-> J. Nieto) o 2.º apellido (C. Jensen <-> C. Jensen Sirvent).
        """
        cands = self.rank_candidates(
            p.get("initial") or "", p.get("surname") or "", p.get("nationality") or "", category
        )
        if cands:
            return ("id", cands[0][1])
        inits = [c for c in strip_accents_lower(p.get("initial") or "") if c.isalpha()]
        fi = inits[0] if inits else ""
        sn = " ".join(norm_tokens(p.get("surname") or "", drop_particles=True))
        return ("raw", fi, sn)

    def team_entity_keys(self, team: list[dict], category: str) -> list[tuple[tuple, dict]]:
        ckeys = [self.canonical_player_key(p, category) for p in team]
        tkey = tuple(sorted(ckeys))
        counts: dict[tuple, int] = defaultdict(int)
        res = []
        for p, ck in zip(team, ckeys):
            didx = counts[ck]
            counts[ck] += 1
            res.append(((tkey, ck, didx), p))
        return res

    def resolve_tournament_draw(
        self,
        cat_raw_matches: list[dict],
        category: str,
    ) -> dict[tuple, tuple[int, str, str]]:
        """
        Resuelve todos los jugadores de un cuadro garantizando unicidad estricta de player_id
        dentro del torneo (cero colisiones entre hermanos, gemelas o homónimos) y unificando
        la misma pareja entre rondas aunque cambie su grafía o bandera en distintos días.
        """
        round_weight = {"R64": 1, "R32": 2, "R16": 3, "QF": 4, "SF": 5, "3RD": 6, "F": 7}

        entities: dict[tuple, dict] = {}
        for m in cat_raw_matches:
            rw = round_weight.get(m["round_code"], 0)
            for side in ("team_1", "team_2"):
                is_win = (m["winner_side"] == side)
                eff_w = rw * 2 + (1 if is_win else 0)
                for ekey, p in self.team_entity_keys(m[side], category):
                    cur = entities.get(ekey)
                    if cur is None:
                        entities[ekey] = {"p": p, "weight": eff_w}
                    else:
                        if eff_w > cur["weight"]:
                            cur["weight"] = eff_w
                        if not cur["p"].get("nationality") and p.get("nationality"):
                            cur["p"] = p

        # Calcular mejor puntuación candidata para desempate dentro de la misma ronda
        scored_entities = []
        for ekey, info in entities.items():
            p = info["p"]
            cands = self.rank_candidates(p["initial"], p["surname"], p["nationality"], category)
            top_score = cands[0][0] if cands else (0.0, -999999)
            scored_entities.append((info["weight"], top_score, ekey, p))

        # Los jugadores que llegaron más lejos (y con mayor afinidad/ranking) eligen primero su ID
        scored_entities.sort(key=lambda x: (x[0], x[1]), reverse=True)

        assigned: dict[tuple, tuple[int, str, str]] = {}
        used_ids: set[int] = set()
        for _, _, ekey, p in scored_entities:
            pid, pname, pnat = self.resolve(
                p["initial"], p["surname"], p["nationality"], category, excluded_ids=used_ids
            )
            used_ids.add(pid)
            assigned[ekey] = (pid, pname, pnat)

        return assigned

    @staticmethod
    def _surname_similarity(q_toks: list[str], c_toks: list[str]) -> float:
        if q_toks == c_toks:
            return 1.0

        # Variantes de query: si MatchScorerLive incluyó un 2.º nombre de pila delante del apellido
        # (ej. "L. Roman Augsburger" -> ["roman", "augsburger"]), probar también sin ese nombre intermedio
        q_variants: list[tuple[list[str], float]] = [(q_toks, 0.0)]
        if len(q_toks) >= 2 and q_toks[0] in MIDDLE_NAMES:
            q_variants.append((q_toks[1:], 0.015))

        # Si el candidato tiene nombre compuesto (e.g. Jose Antonio Garcia Diestro -> c_toks = [antonio, garcia, diestro])
        # probar también saltando el primer token de c_toks
        c_variants = [c_toks]
        if len(c_toks) >= 2:
            c_variants.append(c_toks[1:])

        best = 0.0
        for qt, q_pen in q_variants:
            for vt in c_variants:
                if not qt or not vt:
                    continue
                if qt == vt:
                    best = max(best, 0.99 - q_pen)
                    continue

                shorter, longer = (qt, vt) if len(qt) <= len(vt) else (vt, qt)
                # Guardia de 2.º apellido: si ambos tienen >=2 tokens y el último discrepa, no emparejar
                if len(qt) >= 2 and len(vt) >= 2:
                    if SequenceMatcher(None, qt[-1], vt[-1]).ratio() < 0.78:
                        continue

                # Verificar que el primer apellido coincide bien
                first_sim = SequenceMatcher(None, shorter[0], longer[0]).ratio()
                if first_sim < 0.86:
                    continue

                per_tok = [max(SequenceMatcher(None, st, lt).ratio() for lt in longer) for st in shorter]
                if min(per_tok) < 0.86:
                    continue
                avg_sim = sum(per_tok) / len(per_tok)
                # Leve preferencia por coincidencia exacta de longitud (evita que "Garcia" gane a "Garcia Garcia" si se busca "Garcia Garcia")
                len_penalty = 0.02 * abs(len(qt) - len(vt))
                best = max(best, avg_sim - len_penalty - q_pen)

        return best

    def _ensure_retired_player(self, pid: int, name: str, category: str, nat: str) -> None:
        # Los IDs curados (-1001..-9999) actualizan siempre su nombre canónico (ej. separar gemelas -1004/-1021)
        if -10000 < pid < 0:
            self.conn.execute(
                """
                INSERT INTO players (id, name, short_name, category, nationality, side, age, birthdate, is_retired)
                VALUES (?, ?, NULL, ?, ?, NULL, NULL, NULL, 1)
                ON CONFLICT(id) DO UPDATE SET
                    name = excluded.name,
                    nationality = COALESCE(NULLIF(excluded.nationality, ''), players.nationality),
                    is_retired = 1
                """,
                (pid, name, category, nat),
            )
            return
        self.conn.execute(
            """
            INSERT INTO players (id, name, short_name, category, nationality, side, age, birthdate, is_retired)
            VALUES (?, ?, NULL, ?, ?, NULL, NULL, NULL, 1)
            ON CONFLICT(id) DO UPDATE SET
                name = COALESCE(NULLIF(players.name, ''), excluded.name),
                nationality = COALESCE(NULLIF(players.nationality, ''), excluded.nationality)
            """,
            (pid, name, category, nat),
        )


# ==============================================================================
# DESCARGA COMPLETA DE UN TORNEO DE MATCHSCORERLIVE Y GUARDADO EN SQLITE
# ==============================================================================
def fetch_all_tournament_matches(widget_id: str, days: list[int], level: str) -> list[dict]:
    sess = get_session()
    raw_matches: list[dict] = []
    seen_sigs: set[str] = set()

    for d in sorted(set(days)):
        try:
            r = sess.get(f"{WIDGET_BASE}/{widget_id}/{d}?t=tol", timeout=15)
            if r.status_code != 200:
                continue
        except requests.RequestException:
            continue

        for m in parse_day_html(r.text):
            cat, draw = classify_category_and_draw(m["category_raw"], m["round_raw"])
            if not cat or draw != "main":
                continue
            r_code = normalize_widget_round(m["round_raw"], level)
            if not r_code:
                continue

            t1, t2 = m["team_1"], m["team_2"]
            if t1["is_winner"] and not t2["is_winner"]:
                winner_side = "team_1"
            elif t2["is_winner"] and not t1["is_winner"]:
                winner_side = "team_2"
            else:
                continue

            set_pairs, played_real = extract_set_pairs(t1, t2, winner_side)
            score_str = " / ".join(f"{a}-{b}" for a, b in set_pairs) if played_real else "W.O."
            if not played_real:
                m_status = "walkover"
            else:
                # Si el ganador no completó 2 sets reglamentarios (6+ juegos o super-tiebreak), fue retirada
                completed_sets_won = sum(1 for a, b in set_pairs if a >= 6 and (a - b >= 2 or a == 7))
                m_status = "finished" if completed_sets_won >= 2 else "retired"
                if m_status == "retired" and score_str:
                    score_str = f"{score_str} (ret)"

            sig_names = tuple(sorted(
                f"{p['initial']}_{p['surname']}" for p in (t1["players"] + t2["players"])
            ))
            sig = f"{cat}|{r_code}|{sig_names}"
            if sig in seen_sigs:
                continue
            seen_sigs.add(sig)

            raw_matches.append({
                "category": cat,
                "round_code": r_code,
                "winner_side": winner_side,
                "played_real": played_real,
                "status": m_status,
                "score": score_str,
                "team_1": t1["players"],
                "team_2": t2["players"],
            })

    # Refinar etiquetas genéricas ROUND_1 / ROUND_2 según el número de partidos en la ronda
    for cat in ("men", "women"):
        r1_count = sum(1 for m in raw_matches if m["category"] == cat and m["round_code"] == "ROUND_1")
        r2_count = sum(1 for m in raw_matches if m["category"] == cat and m["round_code"] == "ROUND_2")
        if r1_count > 0:
            r1_mapped = "R64" if r1_count > 16 else "R32"
            for m in raw_matches:
                if m["category"] == cat and m["round_code"] == "ROUND_1":
                    m["round_code"] = r1_mapped
        if r2_count > 0:
            r2_mapped = "R32" if r2_count > 8 else "R16"
            for m in raw_matches:
                if m["category"] == cat and m["round_code"] == "ROUND_2":
                    m["round_code"] = r2_mapped

    return raw_matches


ROUND_CODE_TO_LABEL = {
    "F": "Final",
    "3RD": "3rd Place",
    "SF": "Semifinal",
    "QF": "Quarterfinal",
    "R16": "Round of 16",
    "R32": "Round of 32",
    "R64": "Round of 64",
}


def backfill_from_catalog(
    conn: sqlite3.Connection,
    catalog: dict[str, dict],
    overwrite_api: bool = False,
    force: bool = False,
    matches_only: bool = False,
) -> None:
    resolver = PlayerResolver(conn)
    saved_draws = 0
    skipped_api = 0
    skipped_cached = 0
    unresolved_historical = 0

    for event_id, entry in sorted(catalog.items(), key=lambda kv: (kv[1]["season"], kv[1]["end_date"])):
        season = int(entry["season"])
        tname = entry["tournament"]
        level = entry["level"]
        slug = entry["slug"]
        widget_id = entry["widget_id"]
        days = entry.get("days") or list(range(1, int(entry.get("max_day", 8)) + 1))

        # Determinar qué categorías faltan por sincronizar
        cats_needed: list[tuple[str, str]] = []
        for cat in ("men", "women"):
            tkey = f"{season}-{slug}-{cat}"
            row = conn.execute(
                "SELECT source, matches_count FROM premier_earnings_tournaments WHERE tournament_key = ?",
                (tkey,),
            ).fetchone()
            has_matches = bool(
                conn.execute("SELECT 1 FROM premier_matches WHERE tournament_key = ?", (tkey,)).fetchone()
            )
            if row and row[1] > 0:
                if row[0] == "padelapi" and not overwrite_api:
                    skipped_api += 1
                    continue
                if not force and (has_matches or not matches_only and has_matches):
                    skipped_cached += 1
                    continue
            cats_needed.append((cat, tkey))

        if not cats_needed:
            continue

        raw_matches = fetch_all_tournament_matches(widget_id, days, level)
        if not raw_matches:
            print(f"  [Aviso] {widget_id} ({season} {tname}): 0 partidos de cuadro principal extraídos.")
            continue

        for cat, tkey in cats_needed:
            cat_raw = [m for m in raw_matches if m["category"] == cat]
            if not cat_raw:
                continue

            draw_assignments = resolver.resolve_tournament_draw(cat_raw, cat)

            def lookup_team(team_players: list[dict]) -> list[dict]:
                resolved_list = []
                for ekey, _ in resolver.team_entity_keys(team_players, cat):
                    pid, pname, pnat = draw_assignments[ekey]
                    if pid <= -100000:
                        nonlocal unresolved_historical
                        unresolved_historical += 1
                    resolved_list.append({"id": pid, "name": pname, "nationality": pnat})
                return resolved_list

            api_shaped_matches = []
            for m in cat_raw:
                t1_resolved = lookup_team(m["team_1"])
                t2_resolved = lookup_team(m["team_2"])

                api_shaped_matches.append({
                    "category": cat,
                    "draw": "main",
                    "round_name": ROUND_CODE_TO_LABEL.get(m["round_code"], m["round_code"]),
                    "status": m.get("status") or ("finished" if m["played_real"] else "walkover"),
                    "winner": m["winner_side"],
                    "score": m.get("score") or "",
                    "players": {"team_1": t1_resolved, "team_2": t2_resolved},
                })

            match_records = earn_mod.extract_draw_matches(api_shaped_matches, level, cat)
            if not matches_only:
                entries = earn_mod.compute_draw_earnings(api_shaped_matches, season, level, cat, tournament_key=tkey)
                if not entries:
                    continue

                earn_mod.save_tournament_earnings(
                    conn,
                    tkey=tkey,
                    tid=None,
                    season=season,
                    tname=tname,
                    level=level,
                    category=cat,
                    start_date=entry["start_date"],
                    end_date=entry["end_date"],
                    matches_count=len(api_shaped_matches),
                    entries=entries,
                    source="matchscorerlive",
                )
                saved_m = earn_mod.save_tournament_matches(conn, tkey, match_records, source="matchscorerlive")
                total_eur = sum(e["amount_eur"] for e in entries)
                saved_draws += 1
                print(
                    f"  [+] {tkey:<34} ({widget_id}) | {len(entries):>3} jug. | "
                    f"{saved_m:>2} part. | €{total_eur:,}"
                )
            else:
                saved_m = earn_mod.save_tournament_matches(conn, tkey, match_records, source="matchscorerlive")
                saved_draws += 1
                print(f"  [+] {tkey:<34} ({widget_id}) | {saved_m:>2} partidos guardados")

    print(
        f"\n-> Backfill MatchScorerLive completado: {saved_draws} cuadros guardados, "
        f"{skipped_api} preservados de Padel API, {skipped_cached} ya cacheados."
    )
    if unresolved_historical:
        print(f"   (Se asignaron IDs históricos negativos a {unresolved_historical} apariciones de jugadores retirados/sin ranking actual)")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Backfill gratuito (2023-2026) de Premier Padel Earnings desde widget.matchscorerlive.com."
    )
    parser.add_argument(
        "--seasons",
        default="2023,2024,2025,2026",
        help="Temporadas separadas por coma (por defecto: 2023,2024,2025,2026).",
    )
    parser.add_argument("--workers", type=int, default=10, help="Hilos concurrentes para el escaneo (por defecto 10).")
    parser.add_argument("--scan-only", action="store_true", help="Solo descubre y guarda data/matchscorer_catalog.json.")
    parser.add_argument("--no-scan", action="store_true", help="Usa el catálogo existente sin escanear de nuevo.")
    parser.add_argument("--force", action="store_true", help="Re-descarga cuadros de MatchScorerLive ya cacheados.")
    parser.add_argument("--overwrite-api", action="store_true", help="Sobrescribe también cuadros ya traídos de Padel API.")
    parser.add_argument("--matches-only", action="store_true", help="Solo rellena premier_matches sin modificar premier_earnings.")
    args = parser.parse_args()

    seasons = {int(s.strip()) for s in args.seasons.split(",") if s.strip().isdigit()}
    all_events = build_canonical_events(seasons)
    print(f"Torneos objetivo en temporadas {sorted(seasons)}: {len(all_events)}")

    catalog: dict[str, dict] = {}
    if CATALOG_PATH.exists():
        try:
            loaded = json.loads(CATALOG_PATH.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                catalog = loaded
        except json.JSONDecodeError:
            catalog = {}

    if not args.no_scan:
        t0 = time.monotonic()
        for yr in sorted(seasons):
            yr_events = [e for e in all_events if e["season"] == yr]
            catalog = discover_catalog_for_season(yr, yr_events, catalog, workers=args.workers)
            # Guardar catálogo tras cada temporada para poder reanudar si se interrumpe
            CATALOG_PATH.parent.mkdir(parents=True, exist_ok=True)
            CATALOG_PATH.write_text(json.dumps(catalog, ensure_ascii=False, indent=2), encoding="utf-8")

        elapsed = time.monotonic() - t0
        by_year = defaultdict(int)
        for v in catalog.values():
            by_year[v["season"]] += 1
        print(f"\n[OK] Catálogo guardado en {CATALOG_PATH.relative_to(BASE_DIR)} en {elapsed:.1f}s: {dict(sorted(by_year.items()))} (Total: {len(catalog)}/{len(all_events)})")

    if args.scan_only:
        return

    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    earn_mod.init_earnings_schema(conn)

    backfill_from_catalog(
        conn, catalog, overwrite_api=args.overwrite_api, force=args.force, matches_only=args.matches_only
    )
    with conn:
        cur = conn.execute(
            """
            DELETE FROM players
            WHERE id <= -100000
              AND id NOT IN (SELECT DISTINCT player_id FROM premier_earnings)
              AND id NOT IN (SELECT DISTINCT winner_1_id FROM premier_matches)
              AND id NOT IN (SELECT DISTINCT winner_2_id FROM premier_matches)
              AND id NOT IN (SELECT DISTINCT loser_1_id FROM premier_matches)
              AND id NOT IN (SELECT DISTINCT loser_2_id FROM premier_matches)
            """
        )
        if cur.rowcount:
            print(f"-> Limpiados {cur.rowcount} registros temporales antiguos en players.")
    earn_mod.deduplicate_tournaments(conn)
    earn_mod.apply_finals_third_place_fixes(conn)
    earn_mod.export_earnings_seed(conn)
    earn_mod.export_matches_seed(conn)
    earn_mod.export_earnings_json(conn)
    earn_mod.export_matches_json(conn)
    conn.close()


if __name__ == "__main__":
    main()
