const PAGE_SIZE = 50;

const state = {
  view: "players", // "players" | "countries"
  countrySort: "points", // "points" | "top100" | "ranked"
  type: "official",
  category: "men",
  search: "",
  country: "",
  ageOp: "<", // "<" | ">"
  ageValue: null, // number | null
  ageOpen: false,
  page: 1,
  totalPages: 1,
  cache: {},
  countriesList: [],
  countryQuery: "",
  countryOpen: false,
  highlightedIndex: 0,
  expandedCountries: new Set(),
};

const els = {
  meta: document.getElementById("meta-info"),
  toolbar: document.getElementById("toolbar"),
  criteriaBar: document.getElementById("countries-criteria-bar"),
  thead: document.getElementById("table-head"),
  tbody: document.getElementById("ranking-body"),
  search: document.getElementById("search-input"),
  agePicker: document.getElementById("age-picker"),
  ageTrigger: document.getElementById("age-trigger"),
  ageTriggerLabel: document.getElementById("age-trigger-label"),
  ageClear: document.getElementById("age-clear"),
  ageDropdown: document.getElementById("age-dropdown"),
  ageInput: document.getElementById("age-input"),
  ageResetBtn: document.getElementById("age-reset-btn"),
  ageCloseBtn: document.getElementById("age-close-btn"),
  countryPicker: document.getElementById("country-picker"),
  countryTrigger: document.getElementById("country-trigger"),
  countryTriggerLabel: document.getElementById("country-trigger-label"),
  countryClear: document.getElementById("country-clear"),
  countryDropdown: document.getElementById("country-dropdown"),
  countrySearch: document.getElementById("country-search"),
  countryOptions: document.getElementById("country-options"),
  prev: document.getElementById("prev-page"),
  next: document.getElementById("next-page"),
  pageNumbers: document.getElementById("page-numbers"),
  pageJumpForm: document.getElementById("page-jump-form"),
  pageJumpInput: document.getElementById("page-jump-input"),
};

let regionDisplayNames = null;
try {
  regionDisplayNames = new Intl.DisplayNames(["es"], { type: "region" });
} catch {
  regionDisplayNames = null;
}

function getCountryName(code) {
  const upper = String(code || "").trim().toUpperCase();
  if (!upper || upper.length !== 2 || !regionDisplayNames) return upper;
  try {
    return regionDisplayNames.of(upper) || upper;
  } catch {
    return upper;
  }
}

function normalize(str) {
  return (str || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function initials(name) {
  const parts = (name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function flagImgHtml(code, extraClass = "") {
  const clean = String(code || "").trim();
  if (clean.length !== 2) return "";
  const lower = clean.toLowerCase();
  const upper = clean.toUpperCase();
  const cls = extraClass ? `flag-img ${extraClass}` : "flag-img";
  return `<img class="${cls}" src="https://flagcdn.com/w20/${encodeURIComponent(lower)}.png" srcset="https://flagcdn.com/w40/${encodeURIComponent(lower)}.png 2x" alt="Bandera ${escapeHtml(upper)}" loading="lazy" onerror="this.style.display='none'" />`;
}

function renderNationality(code) {
  if (!code) return '<span class="diff-flat">—</span>';
  const clean = String(code).trim();
  const upper = clean.toUpperCase();
  const fullName = getCountryName(upper);
  if (clean.length !== 2) return escapeHtml(upper);

  return `
    <span class="country-cell" title="${escapeHtml(fullName)}">
      ${flagImgHtml(upper)}
      <span>${escapeHtml(upper)}</span>
    </span>
  `;
}

function formatAge(age) {
  if (age === null || age === undefined || age === "") return '<span class="diff-flat">—</span>';
  const n = Number(age);
  if (!Number.isFinite(n) || n <= 0) return '<span class="diff-flat">—</span>';
  return `${n}`;
}

function matchesAgeFilter(player) {
  if (state.ageValue === null) return true;
  const age = Number(player.age);
  if (!Number.isFinite(age) || age <= 0) return false;
  return state.ageOp === "<" ? age < state.ageValue : age > state.ageValue;
}

function getAgeMetaSuffix() {
  return state.ageValue !== null ? ` · Edad ${state.ageOp} ${state.ageValue}` : "";
}

function formatRankBadge(rank) {
  const num = Number(rank);
  const podiumClass = num === 1 ? "rank-1" : num === 2 ? "rank-2" : num === 3 ? "rank-3" : "";
  return `<span class="rank-badge ${podiumClass}">${escapeHtml(rank)}</span>`;
}

function formatRankDiff(diff) {
  if (diff === null || diff === undefined || typeof diff !== "number" || Number.isNaN(diff)) {
    return '<span class="diff-pill diff-flat">—</span>';
  }
  if (diff > 0) return `<span class="diff-pill diff-up">▲ ${diff}</span>`;
  if (diff < 0) return `<span class="diff-pill diff-down">▼ ${Math.abs(diff)}</span>`;
  return '<span class="diff-pill diff-flat">=</span>';
}

function formatPointsDiff(diff) {
  if (diff === null || diff === undefined || typeof diff !== "number" || diff === 0) return "";
  const cls = diff > 0 ? "is-up" : "is-down";
  const sign = diff > 0 ? "+" : "";
  return `<span class="pts-diff ${cls}">${sign}${diff.toLocaleString("es-ES")}</span>`;
}

/* Age Picker UI */
function updateAgeTrigger() {
  if (state.ageValue === null) {
    els.ageTriggerLabel.textContent = "Filtro de edad";
    els.ageTrigger.classList.remove("is-active");
    els.ageClear.classList.add("hidden");
  } else {
    els.ageTriggerLabel.textContent = `Edad ${state.ageOp} ${state.ageValue}`;
    els.ageTrigger.classList.add("is-active");
    els.ageClear.classList.remove("hidden");
  }

  document.querySelectorAll(".age-op-btn").forEach((btn) => {
    const active = btn.dataset.ageOp === state.ageOp;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
}

function openAgeDropdown() {
  closeCountryDropdown();
  state.ageOpen = true;
  els.ageInput.value = state.ageValue !== null ? String(state.ageValue) : "";
  els.ageDropdown.classList.remove("hidden");
  els.ageTrigger.setAttribute("aria-expanded", "true");
  requestAnimationFrame(() => els.ageInput.focus());
}

function closeAgeDropdown() {
  if (!state.ageOpen) return;
  state.ageOpen = false;
  els.ageDropdown.classList.add("hidden");
  els.ageTrigger.setAttribute("aria-expanded", "false");
}

function applyAgeFilterFromInput() {
  const raw = els.ageInput.value.trim();
  if (raw === "") {
    state.ageValue = null;
  } else {
    const parsed = Number(raw);
    state.ageValue = Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : null;
  }
  state.page = 1;
  state.expandedCountries.clear();
  updateAgeTrigger();

  const key = `${state.type}_${state.category}`;
  if (state.cache[key]) {
    buildCountriesList(state.cache[key].players.filter(matchesAgeFilter));
  }
  render();
}

function clearAgeFilter() {
  state.ageValue = null;
  els.ageInput.value = "";
  state.page = 1;
  state.expandedCountries.clear();
  updateAgeTrigger();
  closeAgeDropdown();

  const key = `${state.type}_${state.category}`;
  if (state.cache[key]) {
    buildCountriesList(state.cache[key].players);
  }
  render();
}

/* Pagination Renderer */
function buildPageItems(current, total) {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  const pages = [1];
  const left = Math.max(2, current - 1);
  const right = Math.min(total - 1, current + 1);

  if (left > 2) pages.push("...");
  for (let p = left; p <= right; p++) pages.push(p);
  if (right < total - 1) pages.push("...");
  pages.push(total);
  return pages;
}

function renderPagination(totalPages) {
  state.totalPages = totalPages;
  els.prev.disabled = state.page <= 1;
  els.next.disabled = state.page >= totalPages;

  els.pageJumpInput.max = String(totalPages);
  els.pageJumpInput.value = String(state.page);
  els.pageJumpForm.classList.toggle("hidden", totalPages <= 1);

  const items = buildPageItems(state.page, totalPages);
  els.pageNumbers.innerHTML = items
    .map((item) => {
      if (item === "...") {
        return '<span class="page-ellipsis">…</span>';
      }
      const active = item === state.page ? "active" : "";
      return `<button type="button" class="page-num-btn ${active}" data-page="${item}" ${active ? 'aria-current="page"' : ""}>${item}</button>`;
    })
    .join("");
}

function goToPage(target) {
  const num = Math.max(1, Math.min(state.totalPages, Math.floor(Number(target) || 1)));
  if (num === state.page) return;
  state.page = num;
  state.expandedCountries.clear();
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* Searchable Country Picker (Players view) */
function buildCountriesList(players) {
  const counts = new Map();
  for (const p of players) {
    const code = (p.nationality || "").trim().toUpperCase();
    if (!code) continue;
    counts.set(code, (counts.get(code) || 0) + 1);
  }

  state.countriesList = [...counts.entries()]
    .map(([code, count]) => ({
      code,
      name: getCountryName(code),
      count,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));

  if (state.country && !counts.has(state.country)) {
    state.country = "";
  }

  updateCountryTrigger();
  renderCountryOptions();
}

function getFilteredCountries() {
  const q = normalize(state.countryQuery.trim());
  if (!q) return state.countriesList;
  return state.countriesList.filter(
    (c) => normalize(c.name).includes(q) || normalize(c.code).includes(q)
  );
}

function updateCountryTrigger() {
  if (!state.country) {
    els.countryTriggerLabel.textContent = "Todas las nacionalidades";
    els.countryClear.classList.add("hidden");
    return;
  }

  const name = getCountryName(state.country);
  els.countryTriggerLabel.innerHTML = `
    ${flagImgHtml(state.country)}
    <span>${escapeHtml(name)} (${escapeHtml(state.country)})</span>
  `;
  els.countryClear.classList.remove("hidden");
}

function renderCountryOptions() {
  const matches = getFilteredCountries();
  const showAllOption = state.countryQuery.trim() === "";
  const items = [];

  if (showAllOption) {
    items.push({ code: "", name: "Todas las nacionalidades", count: null });
  }
  for (const m of matches) {
    items.push(m);
  }

  if (items.length === 0) {
    els.countryOptions.innerHTML = '<li class="country-empty">No se encontraron países</li>';
    return;
  }

  if (state.highlightedIndex >= items.length) {
    state.highlightedIndex = 0;
  }

  els.countryOptions.innerHTML = items
    .map((item, idx) => {
      const isSelected = item.code === state.country;
      const isHighlighted = idx === state.highlightedIndex;
      const classes = [
        "country-option",
        isSelected ? "is-selected" : "",
        isHighlighted ? "is-highlighted" : "",
      ]
        .filter(Boolean)
        .join(" ");

      return `
        <li class="${classes}" role="option" aria-selected="${isSelected}" data-code="${escapeHtml(item.code)}" data-idx="${idx}">
          <span class="country-option-main">
            ${item.code ? flagImgHtml(item.code) : ""}
            <span class="country-option-name">${escapeHtml(item.name)}</span>
          </span>
          ${
            item.code
              ? `<span class="country-option-meta"><span>${escapeHtml(item.code)}</span><span class="country-count">${item.count}</span></span>`
              : ""
          }
        </li>
      `;
    })
    .join("");
}

function openCountryDropdown() {
  closeAgeDropdown();
  state.countryOpen = true;
  state.countryQuery = "";
  state.highlightedIndex = 0;
  els.countrySearch.value = "";
  els.countryDropdown.classList.remove("hidden");
  els.countryTrigger.setAttribute("aria-expanded", "true");
  renderCountryOptions();
  requestAnimationFrame(() => els.countrySearch.focus());
}

function closeCountryDropdown() {
  if (!state.countryOpen) return;
  state.countryOpen = false;
  els.countryDropdown.classList.add("hidden");
  els.countryTrigger.setAttribute("aria-expanded", "false");
}

function selectCountry(code) {
  state.country = code;
  state.page = 1;
  updateCountryTrigger();
  closeCountryDropdown();
  render();
}

/* Country Ranking Aggregation */
function buildCountryRanking(players, sortBy) {
  const map = new Map();
  let grandTotalPoints = 0;
  let grandTop100 = 0;
  let grandRanked = 0;

  for (const p of players) {
    const code = (p.nationality || "").trim().toUpperCase();
    if (!code) continue;

    const pts = Number(p.points) || 0;
    const rank = Number(p.ranking) || Infinity;
    const hasDiff = typeof p.points_diff === "number" && !Number.isNaN(p.points_diff);
    const isTop100 = Number.isFinite(rank) && rank <= 100 && pts >= 1;
    const isRanked = pts >= 1;

    grandTotalPoints += pts;
    if (isTop100) grandTop100 += 1;
    if (isRanked) grandRanked += 1;

    let entry = map.get(code);
    if (!entry) {
      entry = {
        code,
        name: getCountryName(code),
        totalPoints: 0,
        playerCount: 0,
        top100Count: 0,
        rankedCount: 0,
        pointsDiff: 0,
        hasPointsDiff: false,
        bestPlayer: null,
        players: [],
      };
      map.set(code, entry);
    }

    entry.totalPoints += pts;
    entry.playerCount += 1;
    if (isTop100) entry.top100Count += 1;
    if (isRanked) entry.rankedCount += 1;

    entry.players.push({
      id: p.id,
      name: p.name || "",
      ranking: rank,
      points: pts,
      points_diff: hasDiff ? p.points_diff : null,
      isTop100,
      isRanked,
    });

    if (hasDiff) {
      entry.pointsDiff += p.points_diff;
      entry.hasPointsDiff = true;
    }

    if (
      !entry.bestPlayer ||
      rank < entry.bestPlayer.ranking ||
      (rank === entry.bestPlayer.ranking && pts > entry.bestPlayer.points)
    ) {
      entry.bestPlayer = {
        name: p.name || "",
        ranking: rank,
        points: pts,
      };
    }
  }

  for (const entry of map.values()) {
    entry.players.sort((a, b) => {
      if (b.points !== a.points) return b.points - a.points;
      if (a.ranking !== b.ranking) return a.ranking - b.ranking;
      return a.name.localeCompare(b.name, "es");
    });
  }

  let list = [...map.values()];

  if (sortBy === "top100") {
    list = list.filter((c) => c.top100Count > 0);
    list.sort((a, b) => {
      if (b.top100Count !== a.top100Count) return b.top100Count - a.top100Count;
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      return a.name.localeCompare(b.name, "es");
    });
  } else if (sortBy === "ranked") {
    list = list.filter((c) => c.rankedCount > 0);
    list.sort((a, b) => {
      if (b.rankedCount !== a.rankedCount) return b.rankedCount - a.rankedCount;
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      return a.name.localeCompare(b.name, "es");
    });
  } else {
    list.sort((a, b) => {
      if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints;
      if (b.rankedCount !== a.rankedCount) return b.rankedCount - a.rankedCount;
      return a.name.localeCompare(b.name, "es");
    });
  }

  const getMetric = (c) =>
    sortBy === "top100" ? c.top100Count : sortBy === "ranked" ? c.rankedCount : c.totalPoints;

  const maxMetric = list.length > 0 ? getMetric(list[0]) : 0;
  const grandMetric =
    sortBy === "top100" ? grandTop100 : sortBy === "ranked" ? grandRanked : grandTotalPoints;

  return list.map((item, idx) => {
    const val = getMetric(item);
    return {
      ...item,
      rank: idx + 1,
      sharePct: grandMetric > 0 ? (val / grandMetric) * 100 : 0,
      barPct: maxMetric > 0 ? (val / maxMetric) * 100 : 0,
    };
  });
}

function renderContributorsDrawer(country) {
  const playersToShow =
    state.countrySort === "top100"
      ? country.players.filter((p) => p.isTop100)
      : state.countrySort === "ranked"
        ? country.players.filter((p) => p.isRanked)
        : country.players;

  const showFilter = playersToShow.length > 8;
  const topPlayerPts = playersToShow.length > 0 ? playersToShow[0].points : 0;
  const drawerTotalPts = playersToShow.reduce((acc, p) => acc + p.points, 0);

  const titleSuffix =
    state.countrySort === "top100"
      ? "en el Top 100"
      : state.countrySort === "ranked"
        ? "con puntos en el ranking"
        : "";

  const rowsHtml = playersToShow
    .map((p, idx) => {
      const pctOfCountry = drawerTotalPts > 0 ? (p.points / drawerTotalPts) * 100 : 0;
      const pctLabel = pctOfCountry >= 0.1 ? `${pctOfCountry.toFixed(1)}%` : (p.points > 0 ? "<0.1%" : "0%");
      const barWidth = topPlayerPts > 0 ? Math.max(p.points > 0 ? 3 : 0, Math.round((p.points / topPlayerPts) * 100)) : 0;
      const globalRankHtml = Number.isFinite(p.ranking)
        ? `<span class="contrib-global-rank" title="Ranking mundial">#${escapeHtml(p.ranking)}</span>`
        : "";

      return `
        <div class="contributor-row" data-player-name="${escapeHtml(normalize(p.name))}">
          <span class="contrib-pos">${idx + 1}</span>
          <div class="contrib-player">
            <span class="avatar avatar-sm">${escapeHtml(initials(p.name))}</span>
            <div class="contrib-name-wrap">
              <span class="contrib-name">${escapeHtml(p.name)}</span>
              ${globalRankHtml}
            </div>
          </div>
          <div class="contrib-share" title="Aporta el ${pctLabel} de los puntos mostrados de ${escapeHtml(country.name)}">
            <div class="contrib-share-track"><div class="contrib-share-fill" style="width:${barWidth}%"></div></div>
            <span class="contrib-share-pct">${pctLabel}</span>
          </div>
          <div class="contrib-points">
            <span class="contrib-points-val">${p.points.toLocaleString("es-ES")}</span><span class="contrib-points-unit">pts</span>
            ${formatPointsDiff(p.points_diff)}
          </div>
        </div>
      `;
    })
    .join("");

  return `
    <tr class="country-detail-row" data-detail-for="${escapeHtml(country.code)}">
      <td colspan="5">
        <div class="contributors-panel">
          <div class="contributors-header">
            <div class="contributors-title-group">
              <span class="contributors-title">Contribuidores de ${escapeHtml(country.name)} ${titleSuffix}</span>
              <span class="contributors-subtitle">
                ${playersToShow.length.toLocaleString("es-ES")} ${playersToShow.length === 1 ? "jugador" : "jugadores"} · ${drawerTotalPts.toLocaleString("es-ES")} pts
              </span>
            </div>
            ${
              showFilter
                ? `<div class="contributors-search-wrap">
                     <svg class="input-icon small" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                       <circle cx="11" cy="11" r="7"></circle>
                       <path d="m20 20-3.5-3.5"></path>
                     </svg>
                     <input
                       type="search"
                       class="contributors-filter"
                       placeholder="Filtrar en ${escapeHtml(country.name)}..."
                       autocomplete="off"
                     />
                   </div>`
                : ""
            }
          </div>
          <div class="contributors-list">
            ${rowsHtml}
            <div class="contributors-empty hidden">No se encontraron jugadores con ese nombre.</div>
          </div>
        </div>
      </td>
    </tr>
  `;
}

/* View Switching UI */
function syncViewControls() {
  document.querySelectorAll(".view-tab").forEach((tab) => {
    const active = tab.dataset.view === state.view;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", String(active));
  });

  if (state.view === "countries") {
    closeCountryDropdown();
    els.countryPicker.classList.add("hidden");
    els.toolbar.classList.add("is-single-col");
    els.criteriaBar.classList.remove("hidden");
    els.search.placeholder = "Buscar país (ej. España, Argentina, IT)...";
  } else {
    els.countryPicker.classList.remove("hidden");
    els.toolbar.classList.remove("is-single-col");
    els.criteriaBar.classList.add("hidden");
    els.search.placeholder = "Buscar jugador (ej. Tapia, Triay, Galán)...";
  }
}

function switchView(nextView) {
  state.view = nextView;
  state.search = "";
  els.search.value = "";
  state.page = 1;
  state.expandedCountries.clear();
  syncViewControls();
  render();
}

/* Data Loading */
async function loadDataset() {
  const key = `${state.type}_${state.category}`;
  if (!state.cache[key]) {
    els.tbody.innerHTML = '<tr><td colspan="6" class="status-cell">Cargando ranking...</td></tr>';
    try {
      const resp = await fetch(`data/ranking_${key}.json`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      state.cache[key] = await resp.json();
    } catch {
      els.meta.textContent = "Error al cargar los datos";
      els.tbody.innerHTML = `<tr><td colspan="6" class="status-cell">
        No se pudo leer <code>data/ranking_${key}.json</code>.
      </td></tr>`;
      return;
    }
  }

  buildCountriesList(state.cache[key].players.filter(matchesAgeFilter));
  render();
}

/* Rendering */
function renderPlayersView(dataset) {
  els.thead.innerHTML = `
    <tr>
      <th class="col-rank">Ranking</th>
      <th>Nombre</th>
      <th class="col-country">Nacionalidad</th>
      <th class="col-age">Edad</th>
      <th class="col-diff">Variación</th>
      <th class="col-points">Puntos</th>
    </tr>
  `;

  const q = normalize(state.search);
  const filtered = dataset.players.filter((p) => {
    if (!matchesAgeFilter(p)) return false;
    if (q && !normalize(p.name).includes(q)) return false;
    if (state.country && (p.nationality || "").trim().toUpperCase() !== state.country) return false;
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (state.page > totalPages) state.page = totalPages;

  const start = (state.page - 1) * PAGE_SIZE;
  const slice = filtered.slice(start, start + PAGE_SIZE);

  els.meta.textContent = `Actualizado: ${dataset.updated_at} · ${filtered.length.toLocaleString("es-ES")} jugadores${getAgeMetaSuffix()}`;

  if (slice.length === 0) {
    els.tbody.innerHTML = '<tr><td colspan="6" class="status-cell">No hay jugadores que coincidan con los filtros.</td></tr>';
  } else {
    els.tbody.innerHTML = slice
      .map(
        (p) => `
      <tr>
        <td class="col-rank">${formatRankBadge(p.ranking)}</td>
        <td>
          <div class="player-cell">
            <span class="avatar">${escapeHtml(initials(p.name))}</span>
            <span class="player-name">${escapeHtml(p.name)}</span>
          </div>
        </td>
        <td class="col-country">${renderNationality(p.nationality)}</td>
        <td class="col-age">${formatAge(p.age)}</td>
        <td class="col-diff">${formatRankDiff(p.ranking_diff)}</td>
        <td class="col-points">
          <span class="points-main">${Number(p.points).toLocaleString("es-ES")}</span>
          ${formatPointsDiff(p.points_diff)}
        </td>
      </tr>
    `
      )
      .join("");
  }

  renderPagination(totalPages);
}

function renderCountriesView(dataset) {
  const metricHeader =
    state.countrySort === "top100"
      ? "En el Top 100"
      : state.countrySort === "ranked"
        ? "En el ranking"
        : "Puntos totales";

  const secondaryHeader =
    state.countrySort === "points" ? "Jugadores" : "Puntos totales";

  els.thead.innerHTML = `
    <tr>
      <th class="col-rank">Ranking</th>
      <th>País</th>
      <th class="col-players-count">${secondaryHeader}</th>
      <th>Líder del país</th>
      <th class="col-points">${metricHeader}</th>
    </tr>
  `;

  const ageFilteredPlayers = dataset.players.filter(matchesAgeFilter);
  const allCountries = buildCountryRanking(ageFilteredPlayers, state.countrySort);
  const q = normalize(state.search.trim());
  const filtered = q
    ? allCountries.filter((c) => normalize(c.name).includes(q) || normalize(c.code).includes(q))
    : allCountries;

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (state.page > totalPages) state.page = totalPages;

  const start = (state.page - 1) * PAGE_SIZE;
  const slice = filtered.slice(start, start + PAGE_SIZE);

  const totalRankedPlayers = filtered.reduce((acc, c) => acc + c.rankedCount, 0);
  els.meta.textContent = `Actualizado: ${dataset.updated_at} · ${filtered.length} países · ${totalRankedPlayers.toLocaleString("es-ES")} jugadores con puntos${getAgeMetaSuffix()}`;

  if (slice.length === 0) {
    els.tbody.innerHTML = '<tr><td colspan="5" class="status-cell">No se encontraron países con esos filtros.</td></tr>';
  } else {
    els.tbody.innerHTML = slice
      .map((c) => {
        const isExpanded = state.expandedCountries.has(c.code);
        const shareText = c.sharePct >= 0.1 ? `${c.sharePct.toFixed(1)}%` : "<0.1%";
        const barWidth = Math.max(2, Math.round(c.barPct));
        const leaderHtml = c.bestPlayer
          ? `<div class="leader-cell">
               <span class="leader-rank">#${escapeHtml(c.bestPlayer.ranking)}</span>
               <span>${escapeHtml(c.bestPlayer.name)}</span>
             </div>`
          : '<span class="diff-flat">—</span>';

        const secondaryCellHtml =
          state.countrySort === "points"
            ? `<span class="players-pill">${c.rankedCount.toLocaleString("es-ES")}</span>`
            : `<span class="players-pill">${c.totalPoints.toLocaleString("es-ES")}</span>`;

        const mainMetricValue =
          state.countrySort === "top100"
            ? c.top100Count.toLocaleString("es-ES")
            : state.countrySort === "ranked"
              ? c.rankedCount.toLocaleString("es-ES")
              : c.totalPoints.toLocaleString("es-ES");

        const diffHtml =
          state.countrySort === "points" && c.hasPointsDiff ? formatPointsDiff(c.pointsDiff) : "";

        const countryRowHtml = `
      <tr
        class="country-row ${isExpanded ? "is-expanded" : ""}"
        data-country-code="${escapeHtml(c.code)}"
        tabindex="0"
        aria-expanded="${isExpanded}"
        title="Haz clic para ${isExpanded ? "ocultar" : "desplegar"} contribuidores de ${escapeHtml(c.name)}"
      >
        <td class="col-rank">${formatRankBadge(c.rank)}</td>
        <td>
          <div class="country-main-cell">
            <svg class="expand-chevron" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z" clip-rule="evenodd" />
            </svg>
            ${flagImgHtml(c.code, "flag-lg")}
            <div class="country-main-text">
              <span class="country-main-name">${escapeHtml(c.name)}</span>
              <span class="country-code-tag">${escapeHtml(c.code)}</span>
            </div>
          </div>
        </td>
        <td class="col-players-count">${secondaryCellHtml}</td>
        <td>${leaderHtml}</td>
        <td class="col-points">
          <div class="points-bar-wrap">
            <span class="points-main">${mainMetricValue}</span>
            ${diffHtml}
            <div class="points-share-row" title="${shareText} del total">
              <div class="share-track"><div class="share-fill" style="width:${barWidth}%"></div></div>
              <span class="share-pct">${shareText}</span>
            </div>
          </div>
        </td>
      </tr>
    `;

        return isExpanded ? countryRowHtml + renderContributorsDrawer(c) : countryRowHtml;
      })
      .join("");
  }

  renderPagination(totalPages);
}

function toggleCountryExpand(code) {
  if (state.expandedCountries.has(code)) {
    state.expandedCountries.delete(code);
  } else {
    state.expandedCountries.add(code);
  }
  render();
}

function render() {
  const key = `${state.type}_${state.category}`;
  const dataset = state.cache[key];
  if (!dataset) return;

  if (state.view === "countries") {
    renderCountriesView(dataset);
  } else {
    renderPlayersView(dataset);
  }
}

/* Events */
document.querySelectorAll(".view-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    const nextView = tab.dataset.view;
    if (nextView === state.view) return;
    switchView(nextView);
  });
});

document.querySelectorAll(".criteria-pill[data-country-sort]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const nextSort = btn.dataset.countrySort;
    if (nextSort === state.countrySort) return;

    document.querySelectorAll(".criteria-pill[data-country-sort]").forEach((b) => {
      const isActive = b === btn;
      b.classList.toggle("active", isActive);
      b.setAttribute("aria-checked", String(isActive));
    });

    state.countrySort = nextSort;
    state.page = 1;
    state.expandedCountries.clear();
    render();
  });
});

document.querySelectorAll(".seg-btn[data-type]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".seg-btn[data-type]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.type = btn.dataset.type;
    state.page = 1;
    state.expandedCountries.clear();
    loadDataset();
  });
});

document.querySelectorAll(".seg-btn[data-category]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".seg-btn[data-category]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.category = btn.dataset.category;
    state.page = 1;
    state.expandedCountries.clear();
    loadDataset();
  });
});

/* Age Filter Events */
els.ageTrigger.addEventListener("click", (e) => {
  if (e.target === els.ageClear) return;
  if (state.ageOpen) {
    closeAgeDropdown();
  } else {
    openAgeDropdown();
  }
});

els.ageClear.addEventListener("click", (e) => {
  e.stopPropagation();
  clearAgeFilter();
});

els.ageClear.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    e.stopPropagation();
    clearAgeFilter();
  }
});

document.querySelectorAll(".age-op-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.ageOp = btn.dataset.ageOp;
    updateAgeTrigger();
    if (state.ageValue !== null) {
      applyAgeFilterFromInput();
    }
  });
});

els.ageInput.addEventListener("input", () => {
  applyAgeFilterFromInput();
});

els.ageInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    applyAgeFilterFromInput();
    closeAgeDropdown();
  } else if (e.key === "Escape") {
    closeAgeDropdown();
    els.ageTrigger.focus();
  }
});

els.ageResetBtn.addEventListener("click", () => {
  clearAgeFilter();
});

els.ageCloseBtn.addEventListener("click", () => {
  applyAgeFilterFromInput();
  closeAgeDropdown();
});

els.search.addEventListener("input", (e) => {
  state.search = e.target.value;
  state.page = 1;
  render();
});

els.tbody.addEventListener("click", (e) => {
  if (state.view !== "countries") return;
  const row = e.target.closest("tr.country-row");
  if (!row) return;
  const code = row.dataset.countryCode;
  if (!code) return;
  toggleCountryExpand(code);
});

els.tbody.addEventListener("keydown", (e) => {
  if (state.view !== "countries") return;
  if (e.key !== "Enter" && e.key !== " ") return;
  const row = e.target.closest("tr.country-row");
  if (!row) return;
  e.preventDefault();
  const code = row.dataset.countryCode;
  if (code) toggleCountryExpand(code);
});

els.tbody.addEventListener("input", (e) => {
  if (!e.target.matches(".contributors-filter")) return;
  const panel = e.target.closest(".contributors-panel");
  if (!panel) return;

  const q = normalize(e.target.value.trim());
  const rows = panel.querySelectorAll(".contributor-row");
  let visibleCount = 0;

  rows.forEach((row) => {
    const match = !q || (row.dataset.playerName || "").includes(q);
    row.classList.toggle("hidden", !match);
    if (match) visibleCount++;
  });

  const emptyEl = panel.querySelector(".contributors-empty");
  if (emptyEl) {
    emptyEl.classList.toggle("hidden", visibleCount > 0);
  }
});

els.countryTrigger.addEventListener("click", (e) => {
  if (e.target === els.countryClear) return;
  if (state.countryOpen) {
    closeCountryDropdown();
  } else {
    openCountryDropdown();
  }
});

els.countryClear.addEventListener("click", (e) => {
  e.stopPropagation();
  selectCountry("");
});

els.countryClear.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    e.stopPropagation();
    selectCountry("");
  }
});

els.countrySearch.addEventListener("input", (e) => {
  state.countryQuery = e.target.value;
  state.highlightedIndex = 0;
  renderCountryOptions();
});

els.countrySearch.addEventListener("keydown", (e) => {
  const options = els.countryOptions.querySelectorAll(".country-option");
  if (!options.length) {
    if (e.key === "Escape") closeCountryDropdown();
    return;
  }

  if (e.key === "ArrowDown") {
    e.preventDefault();
    state.highlightedIndex = (state.highlightedIndex + 1) % options.length;
    renderCountryOptions();
    els.countryOptions.querySelector(".is-highlighted")?.scrollIntoView({ block: "nearest" });
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    state.highlightedIndex = (state.highlightedIndex - 1 + options.length) % options.length;
    renderCountryOptions();
    els.countryOptions.querySelector(".is-highlighted")?.scrollIntoView({ block: "nearest" });
  } else if (e.key === "Enter") {
    e.preventDefault();
    const active = options[state.highlightedIndex];
    if (active) selectCountry(active.dataset.code || "");
  } else if (e.key === "Escape") {
    closeCountryDropdown();
    els.countryTrigger.focus();
  }
});

els.countryOptions.addEventListener("click", (e) => {
  const li = e.target.closest(".country-option");
  if (!li) return;
  selectCountry(li.dataset.code || "");
});

document.addEventListener("click", (e) => {
  if (state.countryOpen && !els.countryPicker.contains(e.target)) {
    closeCountryDropdown();
  }
  if (state.ageOpen && !els.agePicker.contains(e.target)) {
    closeAgeDropdown();
  }
});

els.prev.addEventListener("click", () => goToPage(state.page - 1));
els.next.addEventListener("click", () => goToPage(state.page + 1));

els.pageNumbers.addEventListener("click", (e) => {
  const btn = e.target.closest(".page-num-btn");
  if (!btn) return;
  goToPage(btn.dataset.page);
});

els.pageJumpForm.addEventListener("submit", (e) => {
  e.preventDefault();
  goToPage(els.pageJumpInput.value);
});

updateAgeTrigger();
syncViewControls();
loadDataset();
