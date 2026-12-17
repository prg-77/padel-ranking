# Ranking FIP de Pádel (Web estática + Padel API Free)

## Prueba rápida en local
1. Crea un archivo `.env` en la raíz copiando `.env.example` y pega tu token de `padelapi.org`.
2. Instala dependencias: `pip install -r requirements.txt`
3. Prueba rápida (Top 50 de cada tabla, ~20 segundos):
   `python scripts/sync_rankings.py --test`
4. Descarga completa de todos los jugadores (~5-7 minutos):
   `python scripts/sync_rankings.py`
5. Abre la web en local:
   `python -m http.server -d docs 8000`
   y entra en `http://localhost:8000`
