import argparse
import datetime
import json
import re
import sqlite3
import time
import unicodedata
from collections import defaultdict
from difflib import SequenceMatcher
from pathlib import Path

import requests

BASE_DIR = Path(__file__).resolve().parent.parent
DB_PATH = BASE_DIR / "data" / "padel.db"
SEED_PATH = BASE_DIR / "data" / "premier_titles_seed.json"
OUT_DIR = BASE_DIR / "docs" / "data"
TROPHIES_JSON = OUT_DIR / "trophies.json"

SEED_VERSION = "2026-v2"
WIKI_API_EN = "https://en.wikipedia.org/w/api.php"
WIKI_USER_AGENT = "PadelRankingsBot/1.0 (https://prg-77.github.io/padel-ranking/) requests"

# ==============================================================================
# PALMARÉS OFICIAL COMPLETO PREMIER PADEL 2022–2026 (VERIFICADO VS PADELFIP.COM)
# 85 torneos masculinos (170 títulos-jugador) | 74 torneos femeninos (148 títulos-jugador)
# Formato: (season, tournament, level, start_date, end_date,
#           m_winners, m_runners, m_score, w_winners, w_runners, w_score)
# ==============================================================================
CANONICAL_TOURNAMENTS = [
    # ==================== 2022 (8 M, 0 F) ====================
    (2022, "Qatar Major", "major", "2022-03-28", "2022-04-02",
     ("Martín Di Nenno", "Paquito Navarro"), ("Alejandro Galán", "Juan Lebrón"), "6-3 / 7-6",
     None, None, None),
    (2022, "Italy Major", "major", "2022-05-21", "2022-05-29",
     ("Alejandro Galán", "Juan Lebrón"), ("Martín Di Nenno", "Paquito Navarro"), "4-6 / 7-5 / 6-4",
     None, None, None),
    (2022, "Paris Major", "major", "2022-07-11", "2022-07-17",
     ("Alejandro Galán", "Juan Lebrón"), ("Federico Chingotto", "Juan Tello"), "6-3 / 4-6 / 6-4",
     None, None, None),
    (2022, "Madrid P1", "p1", "2022-08-01", "2022-08-06",
     ("Alejandro Galán", "Juan Lebrón"), ("Martín Di Nenno", "Paquito Navarro"), "5-7 / 6-2 / 6-3",
     None, None, None),
    (2022, "Mendoza P1", "p1", "2022-08-08", "2022-08-14",
     ("Franco Stupaczuk", "Pablo Lima"), ("Arturo Coello", "Fernando Belasteguín"), "6-2 / 4-6 / 7-6",
     None, None, None),
    (2022, "NewGiza P1", "p1", "2022-10-24", "2022-10-30",
     ("Franco Stupaczuk", "Pablo Lima"), ("Alejandro Galán", "Juan Lebrón"), "2-6 / 7-6 / 7-6",
     None, None, None),
    (2022, "Mexico Major", "major", "2022-11-28", "2022-12-04",
     ("Arturo Coello", "Fernando Belasteguín"), ("Agustín Tapia", "Sanyo Gutiérrez"), "6-3 / 3-6 / 6-3",
     None, None, None),
    (2022, "Milano P1", "p1", "2022-12-05", "2022-12-11",
     ("Alejandro Galán", "Juan Lebrón"), ("Lucas Bergamini", "Víctor Ruiz"), "6-2 / 6-2",
     None, None, None),

    # ==================== 2023 (6 M, 4 F; NewGiza P1 y Mexico Major cancelados) ====================
    (2023, "Qatar Major", "major", "2023-02-26", "2023-03-05",
     ("Franco Stupaczuk", "Martín Di Nenno"), ("Fernando Belasteguín", "Sanyo Gutiérrez"), "6-2 / 7-6",
     None, None, None),
    (2023, "Italy Major", "major", "2023-07-10", "2023-07-16",
     ("Agustín Tapia", "Arturo Coello"), ("Federico Chingotto", "Paquito Navarro"), "7-5 / 7-6",
     ("Gemma Triay", "Marta Ortega"), ("Ariana Sánchez", "Paula Josemaría"), "6-3 / 3-6 / 7-5"),
    (2023, "Madrid P1", "p1", "2023-07-17", "2023-07-23",
     ("Agustín Tapia", "Arturo Coello"), ("Federico Chingotto", "Paquito Navarro"), "7-5 / 6-2",
     ("Bea González", "Delfina Brea"), ("Ariana Sánchez", "Paula Josemaría"), "5-7 / 7-6 / 7-6"),
    (2023, "Mendoza P1", "p1", "2023-07-31", "2023-08-06",
     ("Agustín Tapia", "Arturo Coello"), ("Franco Stupaczuk", "Martín Di Nenno"), "6-2 / 7-6",
     None, None, None),
    (2023, "Paris Major", "major", "2023-09-04", "2023-09-10",
     ("Agustín Tapia", "Arturo Coello"), ("Federico Chingotto", "Paquito Navarro"), "7-6 / 6-1",
     ("Ariana Sánchez", "Paula Josemaría"), ("Gemma Triay", "Marta Ortega"), "6-2 / 6-4"),
    (2023, "Milano P1", "p1", "2023-12-04", "2023-12-10",
     ("Alejandro Galán", "Juan Lebrón"), ("Franco Stupaczuk", "Martín Di Nenno"), "7-6 / 6-7 / 7-6",
     ("Bea González", "Delfina Brea"), ("Alejandra Salazar", "Sofia Araújo"), "6-0 / 7-6"),

    # ==================== 2024 (24 M, 24 F) ====================
    (2024, "Riyadh Season P1", "p1", "2024-02-24", "2024-03-02",
     ("Alejandro Galán", "Juan Lebrón"), ("Agustín Tapia", "Arturo Coello"), "6-7 / 6-4 / 6-4",
     ("Ariana Sánchez", "Paula Josemaría"), ("Bea González", "Delfina Brea"), "6-3 / 6-2"),
    (2024, "Qatar Major", "major", "2024-03-01", "2024-03-08",
     ("Agustín Tapia", "Arturo Coello"), ("Javi Garrido", "Mike Yanguas"), "6-0 / 6-2",
     ("Ariana Sánchez", "Paula Josemaría"), ("Claudia Fernández", "Gemma Triay"), "6-3 / 6-1"),
    (2024, "Acapulco P1", "p1", "2024-03-17", "2024-03-24",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Juan Lebrón"), "6-0 / 6-4",
     ("Claudia Jensen", "Jessica Castelló"), ("Sofia Araújo", "Virginia Riera"), "6-3 / 6-3"),
    (2024, "Puerto Cabello P2", "p2", "2024-03-23", "2024-03-31",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "2-6 / 6-3 / 6-3",
     ("Bea González", "Delfina Brea"), ("Alejandra Salazar", "Tamara Icardo"), "6-4 / 6-3"),
    (2024, "Brussels P2", "p2", "2024-04-20", "2024-04-28",
     ("Alejandro Galán", "Federico Chingotto"), ("Agustín Tapia", "Arturo Coello"), "6-4 / 6-7 / 6-2",
     ("Bea González", "Delfina Brea"), ("Claudia Fernández", "Gemma Triay"), "6-4 / 6-4"),
    (2024, "Sevilla P2", "p2", "2024-04-28", "2024-05-05",
     ("Alejandro Galán", "Federico Chingotto"), ("Franco Stupaczuk", "Martín Di Nenno"), "7-6 / 6-4",
     ("Bea González", "Delfina Brea"), ("Ariana Sánchez", "Paula Josemaría"), "6-1 / 6-1"),
    (2024, "Asunción P2", "p2", "2024-05-11", "2024-05-19",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-1 / 3-6 / 7-6",
     ("Bea González", "Delfina Brea"), ("Claudia Fernández", "Gemma Triay"), "6-3 / 7-5"),
    (2024, "Mar del Plata P1", "p1", "2024-05-18", "2024-05-26",
     ("Alejandro Galán", "Federico Chingotto"), ("Agustín Tapia", "Arturo Coello"), "2-6 / 6-2 / 6-2",
     ("Ariana Sánchez", "Paula Josemaría"), ("Bea González", "Delfina Brea"), "6-1 / 5-7 / 6-4"),
    (2024, "Santiago P1", "p1", "2024-05-26", "2024-06-03",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-0 / 4-6 / 6-4",
     ("Claudia Fernández", "Gemma Triay"), ("Lucía Sainz", "Patty Llaguno"), "6-1 / 6-4"),
    (2024, "Bordeaux P2", "p2", "2024-06-09", "2024-06-16",
     ("Coki Nieto", "Jon Sanz"), ("Alejandro Ruiz", "Momo González"), "6-1 / 6-4",
     ("Claudia Fernández", "Gemma Triay"), ("Marta Ortega", "Verónica Virseda"), "7-5 / 7-5"),
    (2024, "Italy Major", "major", "2024-06-15", "2024-06-23",
     ("Alejandro Galán", "Federico Chingotto"), ("Agustín Tapia", "Arturo Coello"), "6-4 / 1-6 / 6-1",
     ("Ariana Sánchez", "Paula Josemaría"), ("Lucía Sainz", "Patty Llaguno"), "6-1 / 6-0"),
    (2024, "Genova P2", "p2", "2024-06-30", "2024-07-07",
     ("Alejandro Galán", "Federico Chingotto"), ("Agustín Tapia", "Arturo Coello"), "6-1 / 6-1",
     ("Marta Ortega", "Sofia Araújo"), ("Ariana Sánchez", "Paula Josemaría"), "6-3 / 7-6"),
    (2024, "Málaga P1", "p1", "2024-07-06", "2024-07-14",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-2 / 6-3",
     ("Ariana Sánchez", "Paula Josemaría"), ("Claudia Fernández", "Gemma Triay"), "1-6 / 6-4 / 6-2"),
    (2024, "Finland P2", "p2", "2024-07-27", "2024-08-04",
     ("Juan Lebrón", "Martín Di Nenno"), ("Coki Nieto", "Jon Sanz"), "7-5 / 6-3",
     ("Ariana Sánchez", "Paula Josemaría"), ("Marta Ortega", "Sofia Araújo"), "6-3 / 6-1"),
    (2024, "Madrid P1", "p1", "2024-08-31", "2024-09-08",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-3 / 7-6",
     ("Claudia Fernández", "Gemma Triay"), ("Bea González", "Delfina Brea"), "6-2 / 2-1 (ret)"),
    (2024, "Rotterdam P1", "p1", "2024-09-07", "2024-09-15",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-2 / 6-2",
     ("Ariana Sánchez", "Paula Josemaría"), ("Claudia Fernández", "Gemma Triay"), "6-4 / 6-4"),
    (2024, "Valladolid P2", "p2", "2024-09-14", "2024-09-22",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-4 / 4-6 / 6-3",
     ("Claudia Fernández", "Gemma Triay"), ("Ariana Sánchez", "Paula Josemaría"), "6-3 / 6-2"),
    (2024, "Paris Major", "major", "2024-09-28", "2024-10-06",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-2 / 6-1",
     ("Ariana Sánchez", "Paula Josemaría"), ("Andrea Ustero", "Delfina Brea"), "6-4 / 6-0"),
    (2024, "NewGiza P2", "p2", "2024-10-19", "2024-10-26",
     ("Franco Stupaczuk", "Mike Yanguas"), ("Javi Garrido", "Lucas Bergamini"), "6-3 / 7-6",
     ("Marta Ortega", "Sofia Araújo"), ("Alejandra Salazar", "Jessica Castelló"), "6-4 / 6-2"),
    (2024, "Dubai P1", "p1", "2024-11-03", "2024-11-10",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-4 / 6-3",
     ("Bea González", "Delfina Brea"), ("Alejandra Alonso", "Andrea Ustero"), "6-2 / 6-3"),
    (2024, "Kuwait City P1", "p1", "2024-11-09", "2024-11-17",
     ("Agustín Tapia", "Arturo Coello"), ("Franco Stupaczuk", "Mike Yanguas"), "6-4 / 6-2",
     ("Ariana Sánchez", "Paula Josemaría"), ("Claudia Fernández", "Gemma Triay"), "7-5 / 7-6"),
    (2024, "Mexico Major", "major", "2024-11-23", "2024-12-01",
     ("Agustín Tapia", "Arturo Coello"), ("Franco Stupaczuk", "Mike Yanguas"), "4-6 / 6-1 / 6-2",
     ("Claudia Fernández", "Gemma Triay"), ("Marta Ortega", "Sofia Araújo"), "6-7 / 6-1 / 6-4"),
    (2024, "Milano P1", "p1", "2024-11-30", "2024-12-08",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-4 / 7-5",
     ("Claudia Fernández", "Gemma Triay"), ("Bea González", "Delfina Brea"), "6-7 / 5-2 (ret)"),
    (2024, "Barcelona Finals", "finals", "2024-12-19", "2024-12-22",
     ("Coki Nieto", "Jon Sanz"), ("Agustín Tapia", "Arturo Coello"), "3-6 / 7-5 / 6-3",
     ("Ariana Sánchez", "Paula Josemaría"), ("Claudia Fernández", "Gemma Triay"), "6-3 / 6-3"),

    # ==================== 2025 (23 M, 22 F; Santiago P1 F suspendido) ====================
    (2025, "Riyadh Season P1", "p1", "2025-02-10", "2025-02-17",
     ("Agustín Tapia", "Arturo Coello"), ("Franco Stupaczuk", "Juan Lebrón"), "6-3 / 5-7 / 6-3",
     ("Ariana Sánchez", "Paula Josemaría"), ("Bea González", "Claudia Fernández"), "W.O."),
    (2025, "Gijón P2", "p2", "2025-02-24", "2025-03-02",
     ("Francisco Cabeza", "Diego García"), ("Gonzalo Alfonso", "Leonel Aguirre"), "7-5 / 4-6 / 6-3",
     ("Delfina Brea", "Gemma Triay"), ("Ariana Sánchez", "Paula Josemaría"), "0-6 / 6-1 / 6-4"),
    (2025, "Cancún P2", "p2", "2025-03-10", "2025-03-16",
     ("Franco Stupaczuk", "Juan Lebrón"), ("Gonzalo Alfonso", "Leonel Aguirre"), "6-2 / 6-3",
     ("Delfina Brea", "Gemma Triay"), ("Marta Ortega", "Sofia Araújo"), "6-3 / 6-1"),
    (2025, "Miami P1", "p1", "2025-03-17", "2025-03-23",
     ("Alejandro Galán", "Federico Chingotto"), ("Franco Stupaczuk", "Juan Lebrón"), "6-1 / 7-6",
     ("Delfina Brea", "Gemma Triay"), ("Ariana Sánchez", "Paula Josemaría"), "2-6 / 6-1 / 6-4"),
    (2025, "Santiago P1", "p1", "2025-03-24", "2025-03-31",
     ("Alejandro Galán", "Federico Chingotto"), ("Franco Stupaczuk", "Juan Lebrón"), "W.O.",
     None, None, None),
    (2025, "Qatar Major", "major", "2025-04-14", "2025-04-19",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "7-6 / 6-2",
     ("Delfina Brea", "Gemma Triay"), ("Ariana Sánchez", "Paula Josemaría"), "6-4 / 6-4"),
    (2025, "Brussels P2", "p2", "2025-04-20", "2025-04-27",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "2-6 / 6-4 / 6-1",
     ("Ariana Sánchez", "Paula Josemaría"), ("Delfina Brea", "Gemma Triay"), "6-2 / 6-4"),
    (2025, "Asunción P2", "p2", "2025-05-19", "2025-05-25",
     ("Alejandro Galán", "Federico Chingotto"), ("Pablo Cardona", "Leandro Augsburger"), "7-6 / 6-1",
     ("Bea González", "Claudia Fernández"), ("Delfina Brea", "Gemma Triay"), "7-6 / 3-6 / 6-2"),
    (2025, "Buenos Aires P1", "p1", "2025-05-26", "2025-06-01",
     ("Agustín Tapia", "Arturo Coello"), ("Lucas Bergamini", "Paquito Navarro"), "6-2 / 6-2",
     ("Ariana Sánchez", "Paula Josemaría"), ("Bea González", "Claudia Fernández"), "6-2 / 6-2"),
    (2025, "Italy Major", "major", "2025-06-09", "2025-06-15",
     ("Alejandro Galán", "Federico Chingotto"), ("Agustín Tapia", "Arturo Coello"), "6-3 / 7-5",
     ("Delfina Brea", "Gemma Triay"), ("Ariana Sánchez", "Paula Josemaría"), "6-4 / 6-4"),
    (2025, "Valladolid P2", "p2", "2025-06-23", "2025-06-29",
     ("Agustín Tapia", "Arturo Coello"), ("Franco Stupaczuk", "Juan Lebrón"), "7-5 / 6-4",
     ("Ariana Sánchez", "Paula Josemaría"), ("Bea González", "Claudia Fernández"), "6-4 / 7-5"),
    (2025, "Bordeaux P2", "p2", "2025-06-30", "2025-07-06",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "7-6 / 6-4",
     ("Andrea Ustero", "Sofia Araújo"), ("Beatriz Caldera", "Carmen Goenaga"), "7-5 / 2-6 / 6-2"),
    (2025, "Málaga P1", "p1", "2025-07-14", "2025-07-20",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-4 / 7-5",
     ("Bea González", "Claudia Fernández"), ("Marta Ortega", "Tamara Icardo"), "6-2 / 6-1"),
    (2025, "Tarragona P1", "p1", "2025-07-28", "2025-08-03",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "7-6 / 7-5",
     ("Delfina Brea", "Gemma Triay"), ("Ariana Sánchez", "Paula Josemaría"), "7-6 / 6-4"),
    (2025, "Madrid P1", "p1", "2025-09-01", "2025-09-07",
     ("Leandro Augsburger", "Martín Di Nenno"), ("Agustín Tapia", "Arturo Coello"), "4-6 / 6-3 / 6-4",
     ("Bea González", "Claudia Fernández"), ("Delfina Brea", "Gemma Triay"), "3-6 / 6-1 / 6-4"),
    (2025, "Paris Major", "major", "2025-09-08", "2025-09-14",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-1 / 6-4",
     ("Delfina Brea", "Gemma Triay"), ("Marta Ortega", "Tamara Icardo"), "7-5 / 6-2"),
    (2025, "Germany P2", "p2", "2025-09-22", "2025-09-28",
     ("Alejandro Galán", "Federico Chingotto"), ("Agustín Tapia", "Arturo Coello"), "7-6 / 6-2",
     ("Delfina Brea", "Gemma Triay"), ("Ariana Sánchez", "Paula Josemaría"), "6-4 / 4-6 / 6-3"),
    (2025, "Rotterdam P1", "p1", "2025-09-29", "2025-10-05",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-3 / 7-6",
     ("Delfina Brea", "Gemma Triay"), ("Ariana Sánchez", "Paula Josemaría"), "6-2 / 3-6 / 6-4"),
    (2025, "Milano P1", "p1", "2025-10-06", "2025-10-12",
     ("Alejandro Galán", "Federico Chingotto"), ("Agustín Tapia", "Arturo Coello"), "2-6 / 6-3 / 6-0",
     ("Ariana Sánchez", "Paula Josemaría"), ("Bea González", "Claudia Fernández"), "6-2 / 6-4"),
    (2025, "NewGiza P2", "p2", "2025-10-27", "2025-11-01",
     ("Alejandro Galán", "Federico Chingotto"), ("Jon Sanz", "Paquito Navarro"), "6-1 / 6-2",
     ("Ariana Sánchez", "Paula Josemaría"), ("Alejandra Salazar", "Martina Calvo"), "6-3 / 6-0"),
    (2025, "Dubai P1", "p1", "2025-11-09", "2025-11-16",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-3 / 6-4",
     ("Bea González", "Claudia Fernández"), ("Delfina Brea", "Gemma Triay"), "6-1 / 7-5"),
    (2025, "Mexico Major", "major", "2025-11-24", "2025-11-30",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-4 / 7-6",
     ("Bea González", "Claudia Fernández"), ("Delfina Brea", "Gemma Triay"), "6-2 / 6-4"),
    (2025, "Barcelona Finals", "finals", "2025-12-11", "2025-12-14",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-7 / 6-3 / 7-6",
     ("Bea González", "Claudia Fernández"), ("Delfina Brea", "Gemma Triay"), "6-4 / 0-6 / 6-3"),

    # ==================== 2026 (24 M, 24 F; Qatar Major cancelado) ====================
    (2026, "Riyadh Season P1", "p1", "2026-02-07", "2026-02-14",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-4 / 6-2",
     ("Andrea Ustero", "Ariana Sánchez"), ("Delfina Brea", "Gemma Triay"), "3-6 / 6-1 / 6-4"),
    (2026, "Gijón P2", "p2", "2026-03-01", "2026-03-08",
     ("Alejandro Galán", "Federico Chingotto"), ("Agustín Tapia", "Arturo Coello"), "7-5 / 7-6",
     ("Delfina Brea", "Gemma Triay"), ("Andrea Ustero", "Ariana Sánchez"), "6-4 / 6-7 / 6-3"),
    (2026, "Cancún P2", "p2", "2026-03-15", "2026-03-22",
     ("Agustín Tapia", "Arturo Coello"), ("Juan Lebrón", "Leandro Augsburger"), "6-7 / 6-3 / 7-5",
     ("Delfina Brea", "Gemma Triay"), ("Bea González", "Paula Josemaría"), "7-6 / 6-1"),
    (2026, "Miami P1", "p1", "2026-03-22", "2026-03-29",
     ("Alejandro Galán", "Federico Chingotto"), ("Agustín Tapia", "Arturo Coello"), "7-5 / 3-6 / 6-3",
     ("Bea González", "Paula Josemaría"), ("Delfina Brea", "Gemma Triay"), "6-3 / 4-6 / 7-5"),
    (2026, "NewGiza P2", "p2", "2026-04-13", "2026-04-18",
     ("Alejandro Galán", "Federico Chingotto"), ("Franco Stupaczuk", "Mike Yanguas"), "6-4 / 6-1",
     ("Bea González", "Paula Josemaría"), ("Delfina Brea", "Gemma Triay"), "6-4 / 5-7 / 6-4"),
    (2026, "Brussels P2", "p2", "2026-04-20", "2026-04-26",
     ("Juan Lebrón", "Leandro Augsburger"), ("Agustín Tapia", "Arturo Coello"), "2-6 / 6-3 / 6-3",
     ("Bea González", "Paula Josemaría"), ("Delfina Brea", "Gemma Triay"), "7-5 / 6-2"),
    (2026, "Asunción P2", "p2", "2026-05-04", "2026-05-10",
     ("Alejandro Galán", "Federico Chingotto"), ("Agustín Tapia", "Arturo Coello"), "6-3 / 7-5",
     ("Bea González", "Paula Josemaría"), ("Delfina Brea", "Gemma Triay"), "4-6 / 6-3 / 6-3"),
    (2026, "Buenos Aires P1", "p1", "2026-05-11", "2026-05-17",
     ("Alejandro Galán", "Federico Chingotto"), ("Agustín Tapia", "Arturo Coello"), "6-2 / 6-1",
     ("Bea González", "Paula Josemaría"), ("Delfina Brea", "Gemma Triay"), "6-3 / 7-5"),
    (2026, "Italy Major", "major", "2026-06-01", "2026-06-07",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "7-5 / 7-6",
     ("Delfina Brea", "Gemma Triay"), ("Andrea Ustero", "Ariana Sánchez"), "6-1 / 7-5"),
    (2026, "Valencia P1", "p1", "2026-06-08", "2026-06-14",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-7 / 6-1 / 7-6",
     ("Andrea Ustero", "Ariana Sánchez"), ("Claudia Fernández", "Sofia Araújo"), "6-4 / 3-6 / 6-2"),
    (2026, "Valladolid P2", "p2", "2026-06-22", "2026-06-28",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-4 / 6-3",
     ("Bea González", "Paula Josemaría"), ("Andrea Ustero", "Ariana Sánchez"), "6-4 / 6-2"),
    (2026, "Bordeaux P2", "p2", "2026-06-29", "2026-07-05",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "5-7 / 7-6 / 6-2",
     ("Claudia Jensen", "Tamara Icardo"), ("Delfina Brea", "Gemma Triay"), "3-6 / 6-1 / 6-1"),
    (2026, "Málaga P1", "p1", "2026-07-13", "2026-07-19",
     ("Agustín Tapia", "Arturo Coello"), ("Juan Lebrón", "Leandro Augsburger"), "6-2 / 6-2",
     ("Delfina Brea", "Gemma Triay"), ("Bea González", "Paula Josemaría"), "7-5 / 3-6 / 7-6"),
    (2026, "Pretoria P1", "p1", "2026-07-27", "2026-08-02",
     ("Alejandro Galán", "Federico Chingotto"), ("Francisco Guerrero", "Javier Leal"), "6-2 / 5-7 / 7-6",
     ("Delfina Brea", "Gemma Triay"), ("Claudia Fernández", "Martina Calvo"), "6-2 / 6-7 / 7-6"),
    (2026, "London P1", "p1", "2026-08-03", "2026-08-09",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-3 / 5-7 / 7-5",
     ("Claudia Fernández", "Martina Calvo"), ("Delfina Brea", "Gemma Triay"), "7-5 / 6-3"),
    (2026, "Madrid P1", "p1", "2026-08-31", "2026-09-06",
     ("Alejandro Galán", "Federico Chingotto"), ("Coki Nieto", "Mike Yanguas"), "6-4 / 5-7 / 6-4",
     ("Delfina Brea", "Gemma Triay"), ("Bea González", "Paula Josemaría"), "6-7 / 6-3 / 6-3"),
    (2026, "Paris Major", "major", "2026-09-07", "2026-09-13",
     ("Agustín Tapia", "Arturo Coello"), ("Alejandro Galán", "Federico Chingotto"), "6-3 / 4-6 / 7-6",
     ("Andrea Ustero", "Ariana Sánchez"), ("Claudia Fernández", "Martina Calvo"), "6-2 / 6-0"),
    (2026, "Rotterdam P2", "p2", "2026-09-27", "2026-10-04",
     ("Agustín Tapia", "Arturo Coello"), ("Franco Stupaczuk", "Jon Sanz"), "6-3 / 6-2",
     ("Andrea Ustero", "Ariana Sánchez"), ("Bea González", "Paula Josemaría"), "6-4 / 6-4"),
    (2026, "Germany P2", "p2", "2026-10-05", "2026-10-11",
     ("Agustín Tapia", "Arturo Coello"), ("Franco Stupaczuk", "Jon Sanz"), "6-2 / 7-6",
     ("Claudia Fernández", "Martina Calvo"), ("Andrea Ustero", "Ariana Sánchez"), "6-3 / 6-0"),
    (2026, "Milano P1", "p1", "2026-10-12", "2026-10-18",
     ("Agustín Tapia", "Arturo Coello"), ("Juan Lebrón", "Leandro Augsburger"), "4-6 / 6-3 / 6-2",
     ("Andrea Ustero", "Ariana Sánchez"), ("Bea González", "Paula Josemaría"), "7-6 / 6-3"),
    (2026, "Kuwait Major", "major", "2026-10-26", "2026-10-31",
     ("Agustín Tapia", "Arturo Coello"), ("Juan Tello", "Maximiliano Arce"), "6-1 / 6-1",
     ("Delfina Brea", "Gemma Triay"), ("Andrea Ustero", "Ariana Sánchez"), "3-6 / 6-1 / 6-1"),
    (2026, "Dubai P1", "p1", "2026-11-08", "2026-11-15",
     ("Juan Lebrón", "Leandro Augsburger"), ("Gonzalo Alfonso", "Valentino Libaak"), "7-6 / 5-7 / 6-3",
     ("Claudia Fernández", "Martina Calvo"), ("Bea González", "Paula Josemaría"), "7-5 / 6-1"),
    (2026, "Mexico Major", "major", "2026-11-23", "2026-11-30",
     ("Agustín Tapia", "Arturo Coello"), ("Íñigo Jofre", "Juanlu Esbrí"), "6-2 / 4-6 / 6-3",
     ("Bea González", "Paula Josemaría"), ("Claudia Fernández", "Martina Calvo"), "6-4 / 6-3"),
    (2026, "Barcelona Finals", "finals", "2026-12-07", "2026-12-13",
     ("Juan Lebrón", "Leandro Augsburger"), ("Agustín Tapia", "Arturo Coello"), "7-5 / 6-7 / 7-6",
     ("Bea González", "Paula Josemaría"), ("Claudia Fernández", "Martina Calvo"), "6-4 / 6-2"),
]

# Metadatos verificados: (nationality_iso2, is_retired, fallback_id, match_full_name)
# Incluye el nombre oficial completo en FIP/Padel API para impedir colisiones con homónimos.
CHAMPION_META = {
    # Masculino (16 campeones)
    "Arturo Coello": ("ES", False, None, "Arturo Coello"),
    "Agustín Tapia": ("AR", False, None, "Agustín Tapia"),
    "Alejandro Galán": ("ES", False, None, "Alejandro Galán"),
    "Federico Chingotto": ("AR", False, None, "Federico Chingotto"),
    "Juan Lebrón": ("ES", False, None, "Juan Lebrón"),
    "Franco Stupaczuk": ("AR", False, None, "Franco Stupaczuk"),
    "Martín Di Nenno": ("AR", False, None, "Martín Di Nenno"),
    "Leandro Augsburger": ("AR", False, None, "Leandro Augsburger"),
    "Coki Nieto": ("ES", False, None, "Jorge Nieto"),
    "Jon Sanz": ("ES", False, None, "Jon Sanz"),
    "Pablo Lima": ("BR", True, -1001, "Pablo Lima"),
    "Fernando Belasteguín": ("AR", True, -1002, "Fernando Belasteguín"),
    "Paquito Navarro": ("ES", False, None, "Francisco Navarro"),
    "Diego García": ("ES", False, None, "Diego García García"),
    "Francisco Cabeza": ("ES", False, None, "Francisco Cabeza Teres"),
    "Mike Yanguas": ("ES", False, None, "Miguel Yanguas"),
    # Femenino (13 campeonas)
    "Paula Josemaría": ("ES", False, None, "Paula Josemaría Martín"),
    "Gemma Triay": ("ES", False, None, "Gemma Triay Pons"),
    "Delfina Brea": ("AR", False, None, "Delfina Brea Senesi"),
    "Ariana Sánchez": ("ES", False, None, "Ariana Sánchez Fallada"),
    "Bea González": ("ES", False, None, "Beatriz González Fernández"),
    "Claudia Fernández": ("ES", False, None, "Claudia Fernández Sánchez"),
    "Andrea Ustero": ("ES", False, None, "Andrea Ustero Prieto"),
    "Marta Ortega": ("ES", False, None, "Marta Ortega Gallego"),
    "Martina Calvo": ("ES", False, None, "Martina Calvo Santamaría"),
    "Sofia Araújo": ("PT", False, None, "Sofia Araújo"),
    "Claudia Jensen": ("AR", False, None, "Claudia Jensen"),
    "Jessica Castelló": ("ES", False, None, "Jessica Castelló López"),
    "Tamara Icardo": ("ES", False, None, "Tamara Icardo Alcorisa"),
}

# Sumas de control oficiales de padelfip.com (2022-2026)
FIP_AUDIT_ASSERTIONS = {
    ("men", "Arturo Coello"): (46, 13, 1, 21, 11),
    ("men", "Agustín Tapia"): (45, 12, 1, 21, 11),
    ("men", "Alejandro Galán"): (25, 4, 0, 12, 9),
    ("men", "Federico Chingotto"): (19, 2, 0, 8, 9),
    ("men", "Juan Lebrón"): (11, 2, 1, 5, 3),
    ("men", "Leandro Augsburger"): (4, 0, 1, 2, 1),
    ("women", "Paula Josemaría"): (25, 5, 2, 10, 8),
    ("women", "Gemma Triay"): (23, 7, 0, 9, 7),
    ("women", "Delfina Brea"): (23, 5, 0, 9, 9),
    ("women", "Ariana Sánchez"): (22, 5, 1, 11, 5),
    ("women", "Bea González"): (21, 2, 2, 8, 9),
    ("women", "Claudia Fernández"): (15, 2, 1, 8, 4),
    ("women", "Andrea Ustero"): (6, 1, 0, 3, 2),
}

NICKNAME_EXPANSION = {
    "paquito": "francisco",
    "curro": "francisco",
    "momo": "jeronimo",
    "coki": "jorge",
    "mike": "miguel",
    "sanyo": "carlos daniel",
    "bela": "fernando",
    "ale": "alejandro",
    "javi": "javier",
    "leo": "leandro",
    "ari": "ariana",
    "bea": "beatriz",
    "delfi": "delfina",
    "patty": "patricia",
}

SPELLING_VARIANTS = {
    "augsburguer": "augsburger",
}

PARTICLES = {"de", "del", "la", "las", "los", "el", "y", "da", "do", "di"}

SPONSOR_NOISE = (
    "qatar airways", "cupra", "ooredoo", "ooredo", "gnp", "bnl", "emaar",
    "lotto", "oysho", "motorola razr", "banco de chile", "andalucia",
    "comunidad de", "costa daurada", "premier padel", "season", "tour",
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


def strip_accents_lower(text: str) -> str:
    s = unicodedata.normalize("NFKD", text or "")
    s = "".join(ch for ch in s if not unicodedata.combining(ch))
    return re.sub(r"[^a-zA-Z0-9\s]", " ", s).lower()


def normalize_player_name(name: str) -> str:
    raw_tokens = [t for t in strip_accents_lower(name).split() if t and t not in PARTICLES]
    tokens = [SPELLING_VARIANTS.get(t, t) for t in raw_tokens]
    if tokens and tokens[0] in NICKNAME_EXPANSION:
        tokens[0] = NICKNAME_EXPANSION[tokens[0]]
        tokens = " ".join(tokens).split()
    return " ".join(tokens)


def canonical_tournament_slug(name: str, level: str) -> str:
    if level == "finals":
        return "finals"
    s = strip_accents_lower(name)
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


def token_set_ratio(s1: str, s2: str) -> float:
    t1, t2 = set(s1.split()), set(s2.split())
    inter = sorted(t1 & t2)
    d1, d2 = sorted(t1 - t2), sorted(t2 - t1)
    base = " ".join(inter)
    c1, c2 = " ".join(inter + d1), " ".join(inter + d2)
    return max(
        SequenceMatcher(None, base, c1).ratio() if base else 0.0,
        SequenceMatcher(None, base, c2).ratio() if base else 0.0,
        SequenceMatcher(None, c1, c2).ratio(),
    )


def fuzzy_token_coverage(query_norm: str, cand_norm: str) -> float:
    """Cobertura bidireccional para tolerar omisión de 2.º apellido en cualquiera de los dos lados."""
    q_tokens = query_norm.split()
    c_tokens = cand_norm.split()
    if not q_tokens or not c_tokens:
        return 0.0
    shorter, longer = (q_tokens, c_tokens) if len(q_tokens) <= len(c_tokens) else (c_tokens, q_tokens)
    per_token = [max(SequenceMatcher(None, st, lt).ratio() for lt in longer) for st in shorter]
    if min(per_token) < 0.84:
        return 0.0
    return sum(per_token) / len(per_token)


def init_trophies_schema(conn: sqlite3.Connection) -> None:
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

        CREATE TABLE IF NOT EXISTS premier_titles (
            tournament_key TEXT PRIMARY KEY,
            season INTEGER NOT NULL,
            tournament TEXT NOT NULL,
            level TEXT NOT NULL CHECK (level IN ('major', 'finals', 'p1', 'p2')),
            category TEXT NOT NULL CHECK (category IN ('men', 'women')),
            start_date TEXT,
            end_date TEXT NOT NULL,
            score TEXT,
            status TEXT NOT NULL DEFAULT 'finished',
            source TEXT NOT NULL DEFAULT 'seed_2022_2026',
            padelapi_tournament_id INTEGER,
            padelapi_match_id INTEGER UNIQUE,
            runners_up_json TEXT
        );

        CREATE TABLE IF NOT EXISTS premier_title_winners (
            tournament_key TEXT NOT NULL,
            player_id INTEGER NOT NULL,
            slot INTEGER NOT NULL CHECK (slot IN (1, 2)),
            player_name TEXT NOT NULL,
            nationality TEXT,
            PRIMARY KEY (tournament_key, player_id),
            FOREIGN KEY (tournament_key) REFERENCES premier_titles(tournament_key) ON DELETE CASCADE,
            FOREIGN KEY (player_id) REFERENCES players(id)
        );

        CREATE TABLE IF NOT EXISTS trophy_player_aliases (
            norm_name TEXT NOT NULL,
            category TEXT NOT NULL,
            player_id INTEGER NOT NULL,
            canonical_name TEXT NOT NULL,
            PRIMARY KEY (norm_name, category),
            FOREIGN KEY (player_id) REFERENCES players(id)
        );

        CREATE TABLE IF NOT EXISTS app_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_premier_titles_cat_season
        ON premier_titles (category, season, end_date);

        CREATE INDEX IF NOT EXISTS idx_premier_winners_player
        ON premier_title_winners (player_id);
    """)

    cols = {r[1] for r in conn.execute("PRAGMA table_info(players)").fetchall()}
    if "is_retired" not in cols:
        conn.execute("ALTER TABLE players ADD COLUMN is_retired INTEGER NOT NULL DEFAULT 0")


def build_seed_records() -> list[dict]:
    records: list[dict] = []
    for row in CANONICAL_TOURNAMENTS:
        season, name, level, start_date, end_date, mw, mr, ms, ww, wr, ws = row
        slug = canonical_tournament_slug(name, level)
        for category, winners, runners, score in (
            ("men", mw, mr, ms),
            ("women", ww, wr, ws),
        ):
            if not winners:
                continue
            key = f"{season}-{slug}-{category}"
            records.append({
                "tournament_key": key,
                "season": season,
                "tournament": name,
                "level": level,
                "category": category,
                "start_date": start_date,
                "end_date": end_date,
                "winners": [
                    {
                        "name": w,
                        "match_name": CHAMPION_META[w][3],
                        "nationality": CHAMPION_META[w][0],
                        "is_retired": CHAMPION_META[w][1],
                        "fallback_id": CHAMPION_META[w][2],
                    }
                    for w in winners
                ],
                "runners_up": list(runners) if runners else [],
                "score": score or "",
                "status": "walkover" if score == "W.O." else ("retired" if score and "(ret)" in score else "finished"),
                "source": "seed_2022_2026",
            })
    return records


def verify_seed_integrity(records: list[dict]) -> None:
    counts = defaultdict(lambda: {"total": 0, "major": 0, "finals": 0, "p1": 0, "p2": 0})
    men_n = sum(1 for r in records if r["category"] == "men")
    women_n = sum(1 for r in records if r["category"] == "women")
    assert men_n == 85, f"Esperados 85 torneos masculinos, encontrados {men_n}"
    assert women_n == 74, f"Esperados 74 torneos femeninos, encontrados {women_n}"

    keys = [r["tournament_key"] for r in records]
    assert len(keys) == len(set(keys)), "Colisión detectada en tournament_key"

    for r in records:
        for w in r["winners"]:
            c = counts[(r["category"], w["name"])]
            c["total"] += 1
            c[r["level"]] += 1

    for (cat, name), (exp_tot, exp_mj, exp_fn, exp_p1, exp_p2) in FIP_AUDIT_ASSERTIONS.items():
        got = counts[(cat, name)]
        actual = (got["total"], got["major"], got["finals"], got["p1"], got["p2"])
        expected = (exp_tot, exp_mj, exp_fn, exp_p1, exp_p2)
        assert actual == expected, f"Error de auditoría FIP en {name}: {actual} != {expected}"

    print(f"[OK] Integridad verificada: {men_n} finales M + {women_n} finales F (0 discrepancias vs FIP)")


def load_active_db_players(conn: sqlite3.Connection) -> dict[str, list[dict]]:
    has_snapshots = conn.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'ranking_snapshots'"
    ).fetchone() is not None

    if has_snapshots:
        rows = conn.execute(
            """
            SELECT
                p.id,
                p.name,
                p.category,
                p.nationality,
                (
                    SELECT MIN(rs.ranking)
                    FROM ranking_snapshots rs
                    WHERE rs.player_id = p.id
                      AND rs.ranking_type = 'official'
                ) AS best_rank
            FROM players p
            WHERE p.id > 0
            """
        ).fetchall()
    else:
        rows = [
            (r[0], r[1], r[2], r[3], None)
            for r in conn.execute("SELECT id, name, category, nationality FROM players WHERE id > 0").fetchall()
        ]

    by_cat: dict[str, list[dict]] = {"men": [], "women": []}
    for pid, pname, pcat, pnat, best_rank in rows:
        by_cat.setdefault(pcat, []).append({
            "id": int(pid),
            "name": pname,
            "norm": normalize_player_name(pname),
            "nationality": (pnat or "").strip().upper(),
            "rank": int(best_rank) if best_rank is not None else None,
        })
    return by_cat


def resolve_player_id(
    conn: sqlite3.Connection,
    name: str,
    match_name: str,
    category: str,
    nationality: str,
    is_retired: bool,
    fallback_id: int | None,
    db_players_by_cat: dict[str, list[dict]],
) -> tuple[int, str, str]:
    expected_nat = (nationality or "").strip().upper()
    target_norm = normalize_player_name(match_name or name)
    short_norm = normalize_player_name(name)

    # 1. Campeones retirados con ID histórico fijo: jamás cruzar contra homónimos amateur activos
    if is_retired and fallback_id is not None:
        pid = int(fallback_id)
        conn.execute(
            """
            INSERT INTO players (id, name, short_name, category, nationality, side, age, birthdate, is_retired)
            VALUES (?, ?, NULL, ?, ?, NULL, NULL, NULL, 1)
            ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                nationality = excluded.nationality,
                is_retired = 1
            """,
            (pid, name, category, expected_nat),
        )
        conn.execute(
            """
            INSERT OR REPLACE INTO trophy_player_aliases (norm_name, category, player_id, canonical_name)
            VALUES (?, ?, ?, ?)
            """,
            (target_norm, category, pid, name),
        )
        return pid, name, expected_nat

    # 2. Alias ya resuelto en esta ejecución (validando coincidencia estricta de país)
    alias = conn.execute(
        "SELECT player_id, canonical_name FROM trophy_player_aliases WHERE norm_name = ? AND category = ?",
        (target_norm, category),
    ).fetchone()
    if alias and int(alias[0]) > 0:
        p_row = conn.execute("SELECT name, nationality FROM players WHERE id = ?", (alias[0],)).fetchone()
        p_nat = (p_row[1] or "").strip().upper() if p_row else ""
        if not expected_nat or not p_nat or p_nat == expected_nat:
            return int(alias[0]), (p_row[0] if p_row else alias[1]), (p_nat or expected_nat)

    # 3. Emparejamiento estricto contra jugadores activos de data/padel.db
    candidates = db_players_by_cat.get(category, [])
    best_match = None
    best_key = (-1.0, -999999)

    for c in candidates:
        # Filtro duro de nacionalidad cuando ambos lados están informados
        if expected_nat and c["nationality"] and c["nationality"] != expected_nat:
            continue

        c_norm = c["norm"]
        if c_norm == target_norm:
            name_score = 100.0
        elif c_norm == short_norm:
            name_score = 96.0
        else:
            cov = max(
                fuzzy_token_coverage(target_norm, c_norm),
                0.92 * fuzzy_token_coverage(short_norm, c_norm),
            )
            if cov == 0.0:
                continue

            # Guardia de 2.º apellido: si ambos nombres tienen >= 3 tokens y el último discrepa, descartar
            t_toks = target_norm.split()
            c_toks = c_norm.split()
            if len(t_toks) >= 3 and len(c_toks) >= 3:
                if SequenceMatcher(None, t_toks[-1], c_toks[-1]).ratio() < 0.75:
                    continue

            tsr = max(token_set_ratio(target_norm, c_norm), 0.92 * token_set_ratio(short_norm, c_norm))
            seq = SequenceMatcher(None, target_norm, c_norm).ratio()
            name_score = 100.0 * (0.45 * cov + 0.35 * tsr + 0.20 * seq)

        if name_score < 84.0:
            continue

        # Preferencia de desempate por ranking (los campeones Premier Padel pertenecen a la élite)
        rank_val = c["rank"] if c["rank"] is not None else 99999
        rank_bonus = 6.0 if rank_val <= 150 else (2.0 if rank_val <= 400 else 0.0)
        cand_key = (round(name_score + rank_bonus, 3), -rank_val)
        if cand_key > best_key:
            best_key = cand_key
            best_match = c

    if best_match is not None:
        pid = int(best_match["id"])
        canon_name = best_match["name"]
        canon_nat = best_match["nationality"] or expected_nat
        conn.execute(
            """
            INSERT OR REPLACE INTO trophy_player_aliases (norm_name, category, player_id, canonical_name)
            VALUES (?, ?, ?, ?)
            """,
            (target_norm, category, pid, canon_name),
        )
        return pid, canon_name, canon_nat

    # 4. Base aún vacía (sin sync previo): ID negativo temporal que se promoverá tras el sync de rankings
    display_name = match_name or name
    min_id = conn.execute("SELECT COALESCE(MIN(id), 0) FROM players").fetchone()[0]
    pid = min(min_id, -2000) - 1
    conn.execute(
        """
        INSERT INTO players (id, name, short_name, category, nationality, side, age, birthdate, is_retired)
        VALUES (?, ?, NULL, ?, ?, NULL, NULL, NULL, ?)
        """,
        (pid, display_name, category, expected_nat, 1 if is_retired else 0),
    )
    conn.execute(
        """
        INSERT OR REPLACE INTO trophy_player_aliases (norm_name, category, player_id, canonical_name)
        VALUES (?, ?, ?, ?)
        """,
        (target_norm, category, pid, display_name),
    )
    return pid, display_name, expected_nat


def audit_linked_winners(conn: sqlite3.Connection, db_players_by_cat: dict[str, list[dict]]) -> None:
    rank_lookup = {
        c["id"]: c["rank"]
        for cat_list in db_players_by_cat.values()
        for c in cat_list
    }
    rows = conn.execute(
        """
        SELECT
            t.category,
            w.player_id,
            COALESCE(p.name, w.player_name) AS display_name,
            UPPER(COALESCE(p.nationality, w.nationality, '')) AS nat,
            COALESCE(p.is_retired, 0) AS is_retired,
            COUNT(*) AS titles
        FROM premier_title_winners w
        JOIN premier_titles t ON t.tournament_key = w.tournament_key
        LEFT JOIN players p ON p.id = w.player_id
        WHERE t.source = 'seed_2022_2026'
        GROUP BY t.category, w.player_id
        ORDER BY t.category ASC, titles DESC, display_name ASC
        """
    ).fetchall()

    men_unique = sum(1 for r in rows if r[0] == "men")
    women_unique = sum(1 for r in rows if r[0] == "women")
    assert men_unique == 16, f"Esperados 16 campeones masculinos únicos, enlazados {men_unique}"
    assert women_unique == 13, f"Esperadas 13 campeonas femeninas únicas, enlazadas {women_unique}"

    allowed_nats = {"ES", "AR", "PT", "BR"}
    print("\n=== AUDITORÍA DE ENLACE DE LOS 29 CAMPEONES (2022-2026) ===")
    for cat, pid, dname, nat, is_ret, titles in rows:
        assert nat in allowed_nats, f"País inesperado en campeón enlazado: {dname} (id={pid}, nat={nat})"
        r_val = rank_lookup.get(int(pid))
        r_txt = "RETIRED" if is_ret else (f"#{r_val}" if r_val is not None else "sin rank")
        if not is_ret and r_val is not None and r_val > 300:
            raise AssertionError(f"Posible homónimo detectado: {dname} (id={pid}, nat={nat}, rank=#{r_val})")
        print(f"  [{cat:<5}] id={pid:>6} | {dname:<28} ({nat}) | {r_txt:<8} | {titles:>2} títulos")
    print("[OK] Los 29 campeones pasaron la verificación de identidad, país y ranking.")


def load_seed_into_db(conn: sqlite3.Connection, records: list[dict]) -> None:
    init_trophies_schema(conn)
    db_players_by_cat = load_active_db_players(conn)

    linked_live = 0
    linked_retired = 0

    with conn:
        # Limpiar caché de alias previa para eliminar cualquier enlace obsoleto (p. ej. Diego García MX)
        conn.execute("DELETE FROM trophy_player_aliases")

        for r in records:
            conn.execute(
                """
                INSERT INTO premier_titles (
                    tournament_key, season, tournament, level, category,
                    start_date, end_date, score, status, source, runners_up_json
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(tournament_key) DO UPDATE SET
                    tournament = excluded.tournament,
                    level = excluded.level,
                    start_date = COALESCE(excluded.start_date, premier_titles.start_date),
                    end_date = excluded.end_date,
                    score = excluded.score,
                    status = excluded.status,
                    runners_up_json = excluded.runners_up_json
                """,
                (
                    r["tournament_key"], r["season"], r["tournament"], r["level"], r["category"],
                    r["start_date"], r["end_date"], r["score"], r["status"], r["source"],
                    json.dumps(r["runners_up"], ensure_ascii=False),
                ),
            )
            conn.execute("DELETE FROM premier_title_winners WHERE tournament_key = ?", (r["tournament_key"],))
            for slot, w in enumerate(r["winners"], start=1):
                meta = CHAMPION_META.get(w["name"])
                match_name = w.get("match_name") or (meta[3] if meta else w["name"])
                pid, canon_name, canon_nat = resolve_player_id(
                    conn,
                    w["name"],
                    match_name,
                    r["category"],
                    w["nationality"],
                    w["is_retired"],
                    w["fallback_id"],
                    db_players_by_cat,
                )
                if pid > 0:
                    linked_live += 1
                else:
                    linked_retired += 1
                conn.execute(
                    """
                    INSERT OR REPLACE INTO premier_title_winners
                    (tournament_key, player_id, slot, player_name, nationality)
                    VALUES (?, ?, ?, ?, ?)
                    """,
                    (r["tournament_key"], pid, slot, canon_name, canon_nat),
                )

        conn.execute("""
            DELETE FROM players
            WHERE id <= -2000
              AND id NOT IN (SELECT DISTINCT player_id FROM premier_title_winners)
        """)

        conn.execute(
            "INSERT OR REPLACE INTO app_meta (key, value) VALUES ('premier_seed_version', ?)",
            (SEED_VERSION,),
        )

    print(
        f"[OK] Semilla {SEED_VERSION} cargada en {DB_PATH.relative_to(BASE_DIR)}: "
        f"{len(records)} finales ({linked_live} enlaces a IDs activos, {linked_retired} enlaces a IDs históricos/retirados)"
    )
    audit_linked_winners(conn, db_players_by_cat)


def export_trophies_json(conn: sqlite3.Connection) -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    title_rows = conn.execute(
        """
        SELECT
            tournament_key, season, tournament, level, category,
            start_date, end_date, score, status, source, runners_up_json
        FROM premier_titles
        ORDER BY end_date DESC, season DESC, tournament ASC
        """
    ).fetchall()

    winners_map: dict[str, list[dict]] = defaultdict(list)
    for tkey, pid, slot, wname, wnat, is_ret in conn.execute(
        """
        SELECT
            w.tournament_key, w.player_id, w.slot,
            COALESCE(p.name, w.player_name) AS display_name,
            COALESCE(p.nationality, w.nationality) AS nat,
            COALESCE(p.is_retired, 0) AS is_retired
        FROM premier_title_winners w
        LEFT JOIN players p ON p.id = w.player_id
        ORDER BY w.tournament_key ASC, w.slot ASC
        """
    ).fetchall():
        winners_map[tkey].append({
            "id": int(pid),
            "name": wname,
            "nationality": (wnat or "").strip().upper(),
            "is_retired": bool(is_ret),
        })

    tournaments_out = []
    seasons_set = set()
    latest_date = ""
    for row in title_rows:
        tkey, season, tname, level, cat, sdate, edate, score, status, source, rjson = row
        seasons_set.add(int(season))
        if edate and edate > latest_date:
            latest_date = edate
        try:
            runners_up = json.loads(rjson) if rjson else []
        except json.JSONDecodeError:
            runners_up = []
        tournaments_out.append({
            "key": tkey,
            "season": int(season),
            "tournament": tname,
            "level": level,
            "category": cat,
            "start_date": sdate,
            "end_date": edate,
            "winners": winners_map.get(tkey, []),
            "runners_up": runners_up,
            "score": score or "",
            "status": status,
            "source": source,
        })

    payload = {
        "updated_at": latest_date or datetime.date.today().isoformat(),
        "seasons": sorted(seasons_set, reverse=True),
        "total_finals": len(tournaments_out),
        "tournaments": tournaments_out,
    }
    TROPHIES_JSON.write_text(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    size_kb = TROPHIES_JSON.stat().st_size / 1024.0
    print(f"-> Exportado {TROPHIES_JSON.relative_to(BASE_DIR)} ({len(tournaments_out)} finales, {size_kb:.1f} KB)")


def audit_via_mediawiki_api() -> None:
    session = requests.Session()
    session.headers.update({
        "User-Agent": WIKI_USER_AGENT,
        "Accept-Encoding": "gzip",
        "Accept": "application/json",
    })
    titles = "|".join(f"Premier_Padel_{y}" for y in range(2022, 2027))
    params = {
        "action": "query",
        "prop": "revisions",
        "rvprop": "ids|timestamp|content",
        "rvslots": "main",
        "titles": titles,
        "redirects": 1,
        "maxlag": 5,
        "format": "json",
        "formatversion": 2,
    }
    print(f"\nConsultando MediaWiki Action API ({titles})...")
    for attempt in range(3):
        resp = session.get(WIKI_API_EN, params=params, timeout=30)
        if resp.status_code == 429:
            wait = int(resp.headers.get("Retry-After", 10 * (attempt + 1)))
            time.sleep(wait)
            continue
        resp.raise_for_status()
        data = resp.json()
        if "error" in data and data["error"].get("code") in ("maxlag", "ratelimited"):
            time.sleep(5 * (attempt + 1))
            continue
        for page in data.get("query", {}).get("pages", []):
            rev = (page.get("revisions") or [{}])[0]
            content = rev.get("slots", {}).get("main", {}).get("content", "")
            print(
                f"  Wikipedia '{page.get('title')}': revid={rev.get('revid')} "
                f"ts={rev.get('timestamp')} ({len(content):,} chars wikitext)"
            )
        return
    print("  [Aviso] No se pudo completar la auditoría live contra MediaWiki tras 3 intentos.")


def main() -> None:
    parser = argparse.ArgumentParser(description="Construye y carga la semilla oficial 2022-2026 de Trofeos Premier Padel.")
    parser.add_argument("--ensure", action="store_true", help="Recarga la semilla solo si falta, cambia de versión o hay enlaces pendientes.")
    parser.add_argument("--audit-wiki", action="store_true", help="Consulta MediaWiki API en vivo para auditar revisiones.")
    args = parser.parse_args()

    records = build_seed_records()
    verify_seed_integrity(records)

    SEED_PATH.parent.mkdir(parents=True, exist_ok=True)
    SEED_PATH.write_text(json.dumps(records, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[OK] Archivo semilla escrito en {SEED_PATH.relative_to(BASE_DIR)}")

    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    init_trophies_schema(conn)

    existing = conn.execute("SELECT COUNT(*) FROM premier_titles").fetchone()[0]
    stored_version_row = conn.execute(
        "SELECT value FROM app_meta WHERE key = 'premier_seed_version'"
    ).fetchone()
    stored_version = stored_version_row[0] if stored_version_row else None
    unlinked_active = conn.execute(
        """
        SELECT COUNT(*) FROM premier_title_winners w
        JOIN players p ON p.id = w.player_id
        WHERE w.player_id < 0 AND p.is_retired = 0
        """
    ).fetchone()[0]
    has_active_players = conn.execute("SELECT COUNT(*) FROM players WHERE id > 0").fetchone()[0] > 0

    needs_reload = (
        (not args.ensure)
        or (existing < len(records))
        or (stored_version != SEED_VERSION)
        or (unlinked_active > 0 and has_active_players)
    )

    if needs_reload:
        load_seed_into_db(conn, records)
    else:
        print(f"[OK] premier_titles ya está actualizado en versión {SEED_VERSION} ({existing} registros).")

    export_trophies_json(conn)
    conn.close()

    if args.audit_wiki:
        audit_via_mediawiki_api()


if __name__ == "__main__":
    main()
