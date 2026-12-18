const PAGE_SIZE = 50;

const state = {
  view: "players", // "players" | "countries"
  countrySort: "points", // "points" | "top100" | "ranked"
  type: "official", // "official" | "race"
  category: "men", // "men" | "women"
  search: "",
  country: "",
  ageOp: "<", // "<" | ">"
  ageValue: null, // number | null
  range: "", // "" | "10" | "50" | "100"
  sortBy: null, // null | "ranking" | "age" | "diff" | "points" | "secondary" | "metric"
  sortDir: null, // null | "asc" | "desc"
  density: "comfortable", // "comfortable" | "compact"
  page: 1,
  totalPages: 1,
  cache: {},
  countriesList: [],
  countryQuery: "",
  countryOpen: false,
  ageOpen: false,
  sheetOpen: false,
  highlightedIndex: 0,
  expandedCountries: new Set(),
};

const els = {
  pageHeading: document.getElementById("page-heading"),
  metaInfo: document.getElementById("meta-info"),
  metaDate: document.getElementById("meta-date"),
  themeToggle: document.getElementById("theme-toggle"),
  spot1Label: document.getElementById("spot-1-label"),
  spot1Value: document.getElementById("spot-1-value"),
  spot1Sub: document.getElementById("spot-1-sub"),
  spot2Label: document.getElementById("spot-2-label"),
  spot2Value: document.getElementById("spot-2-value"),
  spot2Sub: document.getElementById("spot-2-sub"),
  spot3Label: document.getElementById("spot-3-label"),
  spot3Value: document.getElementById("spot-3-value"),
  spot3Sub: document.getElementById("spot-3-sub"),
  search: document.getElementById("search-input"),
  countryFilterField: document.getElementById("country-filter-field"),
  rangeFilterField: document.getElementById("range-filter-field"),
  rangeSelect: document.getElementById("range-select"),
  criteriaBar: document.getElementById("countries-criteria-bar"),
  activeChips: document.getElementById("active-chips"),
  mobileFiltersBtn: document.getElementById("mobile-filters-btn"),
  mobileFiltersBadge: document.getElementById("mobile-filters-badge"),
  filtersSheet: document.getElementById("filters-sheet"),
  filtersBackdrop: document.getElementById("filters-sheet-backdrop"),
  sheetCloseBtn: document.getElementById("sheet-close-btn"),
  sheetClearBtn: document.getElementById("sheet-clear-btn"),
  sheetApplyBtn: document.getElementById("sheet-apply-btn"),
  countryPicker: document.getElementById("country-picker"),
  countryShell: document.getElementById("country-shell"),
  countryTrigger: document.getElementById("country-trigger"),
  countryTriggerLabel: document.getElementById("country-trigger-label"),
  countryClear: document.getElementById("country-clear"),
  countryDropdown: document.getElementById("country-dropdown"),
  countrySearch: document.getElementById("country-search"),
  countryOptions: document.getElementById("country-options"),
  agePicker: document.getElementById("age-picker"),
  ageShell: document.getElementById("age-shell"),
  ageTrigger: document.getElementById("age-trigger"),
  ageTriggerLabel: document.getElementById("age-trigger-label"),
  ageClear: document.getElementById("age-clear"),
  ageDropdown: document.getElementById("age-dropdown"),
  ageInput: document.getElementById("age-input"),
  ageResetBtn: document.getElementById("age-reset-btn"),
  ageCloseBtn: document.getElementById("age-close-btn"),
  thead: document.getElementById("table-head"),
  tbody: document.getElementById("ranking-body"),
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

/* ==========================================================================
   Helpers & Formatting
   ========================================================================== */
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

function flagImgHtml(code, extraClass = "") {
  const clean = String(code || "").trim();
  if (clean.length !== 2) return "";
  const lower = clean.toLowerCase();
  const upper = clean.toUpperCase();
  const cls = extraClass ? `flag-img ${extraClass}` : "flag-img";
  return `<img class="${cls}" src="https://flagcdn.com/w20/${encodeURIComponent(lower)}.png" srcset="https://flagcdn.com/w40/${encodeURIComponent(lower)}.png 2x" alt="Bandera ${escapeHtml(upper)}" width="21" height="14" loading="lazy" onerror="this.style.display='none'" />`;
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

function formatRankBadge(rank) {
  const num = Number(rank);
  const podiumClass = num === 1 ? "rank-1" : num === 2 ? "rank-2" : num === 3 ? "rank-3" : "";
  return `<span class="rank-badge ${podiumClass}">${escapeHtml(rank)}</span>`;
}

function formatRankDiff(diff) {
  if (typeof diff !== "number" || Number.isNaN(diff)) {
    return '<span class="diff-pill diff-flat">—</span>';
  }
  if (diff > 0) return `<span class="diff-pill diff-up">▲ ${diff}</span>`;
  if (diff < 0) return `<span class="diff-pill diff-down">▼ ${Math.abs(diff)}</span>`;
  return '<span class="diff-pill diff-flat">=</span>';
}

function formatMobileRankDiff(diff) {
  if (typeof diff !== "number" || Number.isNaN(diff) || diff === 0) return "";
  if (diff > 0) return `<span class="mobile-rank-diff is-up">▲${diff}</span>`;
  return `<span class="mobile-rank-diff is-down">▼${Math.abs(diff)}</span>`;
}

function formatPointsDiff(diff) {
  if (typeof diff !== "number" || Number.isNaN(diff) || diff === 0) return "";
  const cls = diff > 0 ? "is-up" : "is-down";
  const sign = diff > 0 ? "+" : "";
  return `<span class="pts-diff ${cls}">${sign}${diff.toLocaleString("es-ES")}</span>`;
}

function computeAverageAge(players) {
  let sum = 0;
  let count = 0;
  for (const p of players) {
    const n = Number(p.age);
    if (Number.isFinite(n) && n > 0) {
      sum += n;
      count += 1;
    }
  }
  return count > 0 ? (sum / count) : null;
}

/* ==========================================================================
   Theme & Density Persistence
   ========================================================================== */
function setTheme(theme) {
  const next = theme === "light" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  try {
    localStorage.setItem("padelrank-theme", next);
  } catch { /* ignore */ }
}

function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme") === "light" ? "light" : "dark";
  setTheme(current === "light" ? "dark" : "light");
}

function applyDensity(density) {
  state.density = density === "compact" ? "compact" : "comfortable";
  document.body.classList.toggle("density-compact", state.density === "compact");
  document.querySelectorAll(".density-btn").forEach((btn) => {
    const active = btn.dataset.density === state.density;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
  try {
    localStorage.setItem("padelrank-density", state.density);
  } catch { /* ignore */ }
}

function initDensity() {
  try {
    const saved = localStorage.getItem("padelrank-density");
    if (saved === "compact" || saved === "comfortable") {
      applyDensity(saved);
      return;
    }
  } catch { /* ignore */ }
  applyDensity("comfortable");
}

/* ==========================================================================
   URL State Synchronization (1-based pagination)
   ========================================================================== */
function readStateFromUrl() {
  const params = new URLSearchParams(window.location.search);

  const view = params.get("view");
  if (view === "players" || view === "countries") state.view = view;

  const type = params.get("type");
  if (type === "official" || type === "race") state.type = type;

  const cat = params.get("cat");
  if (cat === "men" || cat === "women") state.category = cat;

  const csort = params.get("csort");
  if (csort === "points" || csort === "top100" || csort === "ranked") state.countrySort = csort;

  const q = params.get("q");
  if (q) {
    state.search = q;
    els.search.value = q;
  }

  const country = params.get("country");
  if (country && /^[a-zA-Z]{2}$/.test(country.trim())) {
    state.country = country.trim().toUpperCase();
  }

  const ageOp = params.get("ageOp");
  if (ageOp === "gt") state.ageOp = ">";
  if (ageOp === "lt") state.ageOp = "<";

  const age = params.get("age");
  if (age !== null && age.trim() !== "") {
    const parsed = Math.floor(Number(age));
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 99) {
      state.ageValue = parsed;
    }
  }

  const range = params.get("range");
  if (range === "10" || range === "50" || range === "100") {
    state.range = range;
  }

  const sort = params.get("sort");
  if (sort && sort.includes(":")) {
    const [col, dir] = sort.split(":");
    if (["ranking", "age", "diff", "points", "secondary", "metric"].includes(col) && (dir === "asc" || dir === "desc")) {
      state.sortBy = col;
      state.sortDir = dir;
    }
  }

  const page = Math.floor(Number(params.get("page")));
  if (Number.isFinite(page) && page >= 1) {
    state.page = page;
  }
}

function syncUrlFromState() {
  const params = new URLSearchParams();
  if (state.view !== "players") params.set("view", state.view);
  if (state.type !== "official") params.set("type", state.type);
  if (state.category !== "men") params.set("cat", state.category);
  if (state.view === "countries" && state.countrySort !== "points") params.set("csort", state.countrySort);
  if (state.search.trim()) params.set("q", state.search.trim());
  if (state.view === "players" && state.country) params.set("country", state.country);
  if (state.ageValue !== null) {
    params.set("ageOp", state.ageOp === ">" ? "gt" : "lt");
    params.set("age", String(state.ageValue));
  }
  if (state.view === "players" && state.range) params.set("range", state.range);
  if (state.sortBy && state.sortDir) params.set("sort", `${state.sortBy}:${state.sortDir}`);
  if (state.page > 1) params.set("page", String(state.page));

  const query = params.toString();
  const nextUrl = query ? `${window.location.pathname}?${query}` : window.location.pathname;
  if (nextUrl !== window.location.pathname + window.location.search) {
    window.history.replaceState(null, "", nextUrl);
  }
}

/* ==========================================================================
   3-State Column Sorting
   ========================================================================== */
function getDefaultSortDir(col) {
  if (col === "ranking" || col === "age") return "asc";
  return "desc";
}

function toggleColumnSort(col) {
  if (state.sortBy !== col) {
    state.sortBy = col;
    state.sortDir = getDefaultSortDir(col);
  } else {
    const firstDir = getDefaultSortDir(col);
    const secondDir = firstDir === "asc" ? "desc" : "asc";
    if (state.sortDir === firstDir) {
      state.sortDir = secondDir;
    } else {
      state.sortBy = null;
      state.sortDir = null;
    }
  }
  state.page = 1;
  state.expandedCountries.clear();
  render();
}

function sortHeaderHtml(col, label) {
  const isSorted = state.sortBy === col && Boolean(state.sortDir);
  const dirAttr = isSorted ? `data-dir="${state.sortDir}"` : "";
  return `
    <button type="button" class="sort-btn ${isSorted ? "is-sorted" : ""}" data-sort-col="${col}" ${dirAttr}>
      <span>${label}</span>
      <span class="sort-arrows" aria-hidden="true">
        <span class="arrow-up">▲</span>
        <span class="arrow-down">▼</span>
      </span>
    </button>
  `;
}

function ariaSortAttr(col) {
  if (state.sortBy !== col || !state.sortDir) return 'aria-sort="none"';
  return `aria-sort="${state.sortDir === "asc" ? "ascending" : "descending"}"`;
}

function compareNullableNumber(aVal, bVal, dir) {
  const aValid = typeof aVal === "number" && Number.isFinite(aVal);
  const bValid = typeof bVal === "number" && Number.isFinite(bVal);
  if (!aValid && !bValid) return 0;
  if (!aValid) return 1; // missing values always sink to bottom
  if (!bValid) return -1;
  return dir === "asc" ? aVal - bVal : bVal - aVal;
}

/* ==========================================================================
   Mobile Bottom Sheet
   ========================================================================== */
function openFiltersSheet() {
  state.sheetOpen = true;
  els.filtersSheet.classList.add("is-open");
  els.filtersBackdrop.classList.remove("hidden");
  els.mobileFiltersBtn.setAttribute("aria-expanded", "true");
  document.body.classList.add("sheet-open");
}

function closeFiltersSheet() {
  if (!state.sheetOpen) return;
  state.sheetOpen = false;
  closeCountryDropdown();
  closeAgeDropdown();
  els.filtersSheet.classList.remove("is-open");
  els.filtersBackdrop.classList.add("hidden");
  els.mobileFiltersBtn.setAttribute("aria-expanded", "false");
  document.body.classList.remove("sheet-open");
}

function updateMobileFilterBadge() {
  let count = 0;
  if (state.view === "players" && state.country) count += 1;
  if (state.ageValue !== null) count += 1;
  if (state.view === "players" && state.range) count += 1;

  els.mobileFiltersBadge.textContent = String(count);
  els.mobileFiltersBadge.classList.toggle("hidden", count === 0);
}

/* ==========================================================================
   Active Filter Chips
   ========================================================================== */
function renderActiveChips() {
  const chips = [];

  if (state.search.trim()) {
    chips.push({
      key: "search",
      label: `Búsqueda: "${state.search.trim()}"`,
    });
  }
  if (state.view === "players" && state.country) {
    chips.push({
      key: "country",
      label: `País: ${getCountryName(state.country)} (${state.country})`,
    });
  }
  if (state.ageValue !== null) {
    chips.push({
      key: "age",
      label: `Edad ${state.ageOp} ${state.ageValue}`,
    });
  }
  if (state.view === "players" && state.range) {
    chips.push({
      key: "range",
      label: `Top ${state.range}`,
    });
  }

  updateMobileFilterBadge();

  if (chips.length === 0) {
    els.activeChips.classList.add("hidden");
    els.activeChips.innerHTML = "";
    return;
  }

  els.activeChips.classList.remove("hidden");
  els.activeChips.innerHTML =
    chips
      .map(
        (c) => `
      <span class="filter-chip">
        <span>${escapeHtml(c.label)}</span>
        <button type="button" class="filter-chip-remove" data-remove-chip="${c.key}" aria-label="Quitar ${escapeHtml(c.label)}">&times;</button>
      </span>
    `
      )
      .join("") +
    '<button type="button" class="clear-all-btn" id="chips-clear-all">Limpiar todo</button>';
}

function resetAllFilters() {
  state.search = "";
  els.search.value = "";
  state.country = "";
  state.ageValue = null;
  els.ageInput.value = "";
  state.range = "";
  els.rangeSelect.value = "";
  els.rangeSelect.classList.remove("is-active");
  state.page = 1;
  state.expandedCountries.clear();

  updateAgeTrigger();
  updateCountryTrigger();

  const key = `${state.type}_${state.category}`;
  if (state.cache[key]) {
    buildCountriesList(state.cache[key].players);
  }
  render();
}

/* ==========================================================================
   Age Picker UI
   ========================================================================== */
function updateAgeTrigger() {
  if (state.ageValue === null) {
    els.ageTriggerLabel.textContent = "Edad";
    els.ageShell.classList.remove("is-active");
    els.ageClear.classList.add("hidden");
  } else {
    els.ageTriggerLabel.textContent = `Edad ${state.ageOp} ${state.ageValue}`;
    els.ageShell.classList.add("is-active");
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
  els.ageShell.classList.add("is-open");
  els.ageTrigger.setAttribute("aria-expanded", "true");
  requestAnimationFrame(() => els.ageInput.focus());
}

function closeAgeDropdown() {
  if (!state.ageOpen) return;
  state.ageOpen = false;
  els.ageDropdown.classList.add("hidden");
  els.ageShell.classList.remove("is-open");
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

/* ==========================================================================
   Searchable Country Picker (Players View)
   ========================================================================== */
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
    els.countryShell.classList.remove("is-active");
    els.countryClear.classList.add("hidden");
    return;
  }

  const name = getCountryName(state.country);
  els.countryTriggerLabel.innerHTML = `
    ${flagImgHtml(state.country, "flag-sm")}
    <span>${escapeHtml(name)} (${escapeHtml(state.country)})</span>
  `;
  els.countryShell.classList.add("is-active");
  els.countryClear.classList.remove("hidden");
}

function renderCountryOptions() {
  const matches = getFilteredCountries();
  const showAllOption = state.countryQuery.trim() === "";
  const items = [];

  if (showAllOption) {
    items.push({ code: "", name: "Todas las nacionalidades", count: null });
  }
  for (const m of matches) items.push(m);

  if (items.length === 0) {
    els.countryOptions.innerHTML = '<li class="country-empty">No se encontraron países</li>';
    return;
  }

  if (state.highlightedIndex >= items.length) state.highlightedIndex = 0;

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
  els.countryShell.classList.add("is-open");
  els.countryTrigger.setAttribute("aria-expanded", "true");
  renderCountryOptions();
  requestAnimationFrame(() => els.countrySearch.focus());
}

function closeCountryDropdown() {
  if (!state.countryOpen) return;
  state.countryOpen = false;
  els.countryDropdown.classList.add("hidden");
  els.countryShell.classList.remove("is-open");
  els.countryTrigger.setAttribute("aria-expanded", "false");
}

function selectCountry(code) {
  state.country = code;
  state.page = 1;
  updateCountryTrigger();
  closeCountryDropdown();
  render();
}

/* ==========================================================================
   Pagination
   ========================================================================== */
function buildPageItems(current, total) {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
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
      if (item === "...") return '<span class="page-ellipsis">…</span>';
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

/* ==========================================================================
   Spotlight Summary Cards
   ========================================================================== */
function renderPlayersSpotlight(allPlayers, filteredPlayers) {
  // Card 1: #1 Leader(s) of current dataset
  const topRank = allPlayers.length > 0 ? allPlayers[0].ranking : null;
  const leaders = topRank !== null ? allPlayers.filter((p) => p.ranking === topRank) : [];

  els.spot1Label.textContent = leaders.length > 1 ? `Colíderes #${topRank}` : "Número 1";
  if (leaders.length > 0) {
    const first = leaders[0];
    const names = leaders.map((l) => l.name).join(" · ");
    els.spot1Value.innerHTML = `${flagImgHtml(first.nationality)}<span class="spotlight-value-text" title="${escapeHtml(names)}">${escapeHtml(names)}</span>`;
    els.spot1Sub.innerHTML = `<strong>${Number(first.points).toLocaleString("es-ES")} pts</strong>${state.type === "race" ? ' · <span class="spotlight-tag-lime">RACE</span>' : ""}`;
  } else {
    els.spot1Value.textContent = "—";
    els.spot1Sub.textContent = "Sin datos";
  }

  // Card 2: Biggest climber (or Top 10 cut-off if no snapshot diff yet)
  let bestClimber = null;
  for (const p of filteredPlayers) {
    if (typeof p.ranking_diff === "number" && p.ranking_diff > 0) {
      if (!bestClimber || p.ranking_diff > bestClimber.ranking_diff) {
        bestClimber = p;
      }
    }
  }

  if (bestClimber) {
    els.spot2Label.textContent = "Mayor subida";
    els.spot2Value.innerHTML = `${flagImgHtml(bestClimber.nationality)}<span class="spotlight-value-text">${escapeHtml(bestClimber.name)}</span>`;
    els.spot2Sub.innerHTML = `<span class="spotlight-tag-up">▲ +${bestClimber.ranking_diff} puestos</span> · #${escapeHtml(bestClimber.ranking)}`;
  } else {
    const tenth = allPlayers[9] || allPlayers[allPlayers.length - 1];
    els.spot2Label.textContent = allPlayers.length >= 10 ? "Corte Top 10" : "Último en lista";
    if (tenth) {
      els.spot2Value.innerHTML = `<span>${Number(tenth.points).toLocaleString("es-ES")} pts</span>`;
      els.spot2Sub.innerHTML = `#${escapeHtml(tenth.ranking)} · <strong>${escapeHtml(tenth.name)}</strong>`;
    } else {
      els.spot2Value.textContent = "—";
      els.spot2Sub.textContent = "Sin datos";
    }
  }

  // Card 3: Filtered subset & average age
  const avgAge = computeAverageAge(filteredPlayers);
  const countriesCount = new Set(filteredPlayers.map((p) => (p.nationality || "").trim().toUpperCase()).filter(Boolean)).size;
  els.spot3Label.textContent = filteredPlayers.length === allPlayers.length ? "Total en tabla" : "Filtro activo";
  els.spot3Value.textContent = `${filteredPlayers.length.toLocaleString("es-ES")} jugadores`;
  els.spot3Sub.innerHTML = avgAge !== null
    ? `Edad media: <strong>${avgAge.toFixed(1).replace(".", ",")} años</strong> · ${countriesCount} países`
    : `${countriesCount} países representados`;
}

function renderCountriesSpotlight(filteredCountries, ageFilteredPlayers) {
  const leader = filteredCountries[0];

  els.spot1Label.textContent = "País líder";
  if (leader) {
    els.spot1Value.innerHTML = `${flagImgHtml(leader.code)}<span class="spotlight-value-text">${escapeHtml(leader.name)}</span>`;
    els.spot1Sub.innerHTML = `<strong>${leader.totalPoints.toLocaleString("es-ES")} pts</strong> · ${leader.rankedCount.toLocaleString("es-ES")} jug.`;
  } else {
    els.spot1Value.textContent = "—";
    els.spot1Sub.textContent = "Sin resultados";
  }

  els.spot2Label.textContent = "Cuota del líder";
  if (leader) {
    const shareLabel = leader.sharePct >= 0.1 ? `${leader.sharePct.toFixed(1).replace(".", ",")} %` : "<0,1 %";
    const metricDesc =
      state.countrySort === "top100"
        ? `${leader.top100Count} en el Top 100`
        : state.countrySort === "ranked"
          ? `${leader.rankedCount.toLocaleString("es-ES")} jugadores`
          : "del total de puntos";
    els.spot2Value.textContent = shareLabel;
    els.spot2Sub.innerHTML = `<strong>${escapeHtml(leader.name)}</strong> · ${metricDesc}`;
  } else {
    els.spot2Value.textContent = "—";
    els.spot2Sub.textContent = "Sin resultados";
  }

  const avgAge = computeAverageAge(ageFilteredPlayers);
  els.spot3Label.textContent = "Países clasificados";
  els.spot3Value.textContent = `${filteredCountries.length.toLocaleString("es-ES")} países`;
  els.spot3Sub.innerHTML = avgAge !== null
    ? `${ageFilteredPlayers.length.toLocaleString("es-ES")} jug. · Edad media <strong>${avgAge.toFixed(1).replace(".", ",")}</strong>`
    : `${ageFilteredPlayers.length.toLocaleString("es-ES")} jugadores evaluados`;
}

/* ==========================================================================
   Country Ranking Aggregation & Contributors Drawer (No Initials)
   ========================================================================== */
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
      entry.bestPlayer = { name: p.name || "", ranking: rank, points: pts };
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
    list.sort((a, b) => b.top100Count - a.top100Count || b.totalPoints - a.totalPoints || a.name.localeCompare(b.name, "es"));
  } else if (sortBy === "ranked") {
    list = list.filter((c) => c.rankedCount > 0);
    list.sort((a, b) => b.rankedCount - a.rankedCount || b.totalPoints - a.totalPoints || a.name.localeCompare(b.name, "es"));
  } else {
    list.sort((a, b) => b.totalPoints - a.totalPoints || b.rankedCount - a.rankedCount || a.name.localeCompare(b.name, "es"));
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
      metricVal: val,
      secondaryVal: sortBy === "points" ? item.rankedCount : item.totalPoints,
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
      const pctLabel = pctOfCountry >= 0.1 ? `${pctOfCountry.toFixed(1).replace(".", ",")}%` : (p.points > 0 ? "<0,1%" : "0%");
      const barWidth = topPlayerPts > 0 ? Math.max(p.points > 0 ? 3 : 0, Math.round((p.points / topPlayerPts) * 100)) : 0;
      const globalRankHtml = Number.isFinite(p.ranking)
        ? `<span class="contrib-global-rank" title="Ranking mundial">#${escapeHtml(p.ranking)}</span>`
        : "";

      return `
        <div class="contributor-row" data-player-name="${escapeHtml(normalize(p.name))}">
          <span class="contrib-pos">${idx + 1}</span>
          <div class="contrib-name-wrap">
            <span class="contrib-name">${escapeHtml(p.name)}</span>
            ${globalRankHtml}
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

/* ==========================================================================
   Skeleton Loader (Delayed > 250ms to prevent flash on fast loads)
   ========================================================================== */
function renderSkeletonRows(cols) {
  const rows = [];
  for (let i = 0; i < 10; i++) {
    if (cols === 6) {
      rows.push(`
        <tr class="skeleton-row" aria-hidden="true">
          <td class="col-rank"><span class="skel" style="width:32px;height:26px"></span></td>
          <td><span class="skel" style="width:${55 + (i % 4) * 10}%"></span></td>
          <td class="col-country"><span class="skel" style="width:58px"></span></td>
          <td class="col-age"><span class="skel" style="width:28px"></span></td>
          <td class="col-diff"><span class="skel" style="width:42px"></span></td>
          <td class="col-points"><span class="skel" style="width:64px"></span></td>
        </tr>
      `);
    } else {
      rows.push(`
        <tr class="skeleton-row" aria-hidden="true">
          <td class="col-rank"><span class="skel" style="width:32px;height:26px"></span></td>
          <td><span class="skel" style="width:${48 + (i % 4) * 12}%"></span></td>
          <td class="col-players-count"><span class="skel" style="width:40px"></span></td>
          <td class="col-leader"><span class="skel" style="width:62%"></span></td>
          <td class="col-points"><span class="skel" style="width:72px"></span></td>
        </tr>
      `);
    }
  }
  els.tbody.innerHTML = rows.join("");
}

/* ==========================================================================
   Data Loading
   ========================================================================== */
async function loadDataset() {
  const key = `${state.type}_${state.category}`;

  if (!state.cache[key]) {
    let skeletonTimer = setTimeout(() => {
      renderSkeletonRows(state.view === "countries" ? 5 : 6);
    }, 250);

    try {
      const resp = await fetch(`data/ranking_${key}.json`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      state.cache[key] = await resp.json();
    } catch {
      clearTimeout(skeletonTimer);
      els.metaInfo.textContent = "Error al cargar los datos";
      els.tbody.innerHTML = `<tr><td colspan="6" class="status-cell">
        No se pudo leer <code>data/ranking_${key}.json</code>.
      </td></tr>`;
      return;
    } finally {
      clearTimeout(skeletonTimer);
    }
  }

  buildCountriesList(state.cache[key].players.filter(matchesAgeFilter));
  render();
}

/* ==========================================================================
   View Controls & Rendering
   ========================================================================== */
function syncAllControlsFromState() {
  document.querySelectorAll(".view-tab").forEach((tab) => {
    const active = tab.dataset.view === state.view;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", String(active));
  });

  document.querySelectorAll(".seg-btn[data-type]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.type === state.type);
  });

  document.querySelectorAll(".seg-btn[data-category]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.category === state.category);
  });

  document.querySelectorAll(".criteria-pill[data-country-sort]").forEach((btn) => {
    const active = btn.dataset.countrySort === state.countrySort;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-checked", String(active));
  });

  els.rangeSelect.value = state.range;
  els.rangeSelect.classList.toggle("is-active", Boolean(state.range));

  if (state.view === "countries") {
    closeCountryDropdown();
    els.countryFilterField.classList.add("hidden");
    els.rangeFilterField.classList.add("hidden");
    els.criteriaBar.classList.remove("hidden");
    els.search.placeholder = "Buscar país (ej. España, Argentina, IT)...";
  } else {
    els.countryFilterField.classList.remove("hidden");
    els.rangeFilterField.classList.remove("hidden");
    els.criteriaBar.classList.add("hidden");
    els.search.placeholder = "Buscar jugador (ej. Tapia, Triay, Galán)...";
  }

  updateAgeTrigger();
  updateCountryTrigger();
}

function updateHeading(dataset) {
  const typeLabel = state.type === "race" ? "FIP Race" : "FIP Oficial";
  const catLabel = state.category === "women" ? "Femenino" : "Masculino";
  const viewPrefix = state.view === "countries" ? "Ranking por Países" : "Ranking";
  els.pageHeading.textContent = `${viewPrefix} ${typeLabel} · ${catLabel}`;
  els.metaDate.textContent = dataset.updated_at || "—";
}

function renderEmptyRow(colspan, message) {
  const hasFilters = Boolean(
    state.search.trim() ||
    (state.view === "players" && state.country) ||
    state.ageValue !== null ||
    (state.view === "players" && state.range)
  );

  els.tbody.innerHTML = `
    <tr>
      <td colspan="${colspan}" class="status-cell">
        <div class="empty-state">
          <span>${escapeHtml(message)}</span>
          ${hasFilters ? '<button type="button" class="empty-reset-btn" data-empty-reset>Restablecer filtros</button>' : ""}
        </div>
      </td>
    </tr>
  `;
}

function renderPlayersView(dataset) {
  els.thead.innerHTML = `
    <tr>
      <th class="col-rank" ${ariaSortAttr("ranking")}>${sortHeaderHtml("ranking", "Ranking")}</th>
      <th class="col-name">Nombre</th>
      <th class="col-country">Nacionalidad</th>
      <th class="col-age" ${ariaSortAttr("age")}>${sortHeaderHtml("age", "Edad")}</th>
      <th class="col-diff" ${ariaSortAttr("diff")}>${sortHeaderHtml("diff", "Variación")}</th>
      <th class="col-points" ${ariaSortAttr("points")}>${sortHeaderHtml("points", "Puntos")}</th>
    </tr>
  `;

  const q = normalize(state.search.trim());
  const maxRank = state.range ? Number(state.range) : null;

  let filtered = dataset.players.filter((p) => {
    if (!matchesAgeFilter(p)) return false;
    if (q && !normalize(p.name).includes(q)) return false;
    if (state.country && (p.nationality || "").trim().toUpperCase() !== state.country) return false;
    if (maxRank !== null && Number(p.ranking) > maxRank) return false;
    return true;
  });

  if (state.sortBy && state.sortDir) {
    filtered = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (state.sortBy === "ranking") cmp = compareNullableNumber(Number(a.ranking), Number(b.ranking), state.sortDir);
      else if (state.sortBy === "age") cmp = compareNullableNumber(a.age != null ? Number(a.age) : null, b.age != null ? Number(b.age) : null, state.sortDir);
      else if (state.sortBy === "diff") cmp = compareNullableNumber(typeof a.ranking_diff === "number" ? a.ranking_diff : null, typeof b.ranking_diff === "number" ? b.ranking_diff : null, state.sortDir);
      else if (state.sortBy === "points") cmp = compareNullableNumber(Number(a.points), Number(b.points), state.sortDir);
      return cmp !== 0 ? cmp : (Number(a.ranking) - Number(b.ranking));
    });
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (state.page > totalPages) state.page = totalPages;

  const start = (state.page - 1) * PAGE_SIZE;
  const slice = filtered.slice(start, start + PAGE_SIZE);

  updateHeading(dataset);
  els.metaInfo.textContent = `Actualizado ${dataset.updated_at} · ${filtered.length.toLocaleString("es-ES")} jugadores`;
  renderPlayersSpotlight(dataset.players, filtered);
  renderActiveChips();

  if (slice.length === 0) {
    renderEmptyRow(6, "No hay jugadores que coincidan con los filtros seleccionados.");
  } else {
    els.tbody.innerHTML = slice
      .map((p) => {
        const code = (p.nationality || "").trim().toUpperCase();
        const ageNum = Number(p.age);
        const ageMeta = Number.isFinite(ageNum) && ageNum > 0 ? ` · ${ageNum} años` : "";
        return `
      <tr>
        <td class="col-rank">
          <div class="rank-cell-stack">
            ${formatRankBadge(p.ranking)}
            ${formatMobileRankDiff(p.ranking_diff)}
          </div>
        </td>
        <td>
          <div class="player-stack">
            <span class="player-name">${escapeHtml(p.name)}</span>
            <span class="mobile-meta">
              ${code ? `${flagImgHtml(code, "flag-sm")}<span>${escapeHtml(code)}</span>` : "—"}<span>${escapeHtml(ageMeta)}</span>
            </span>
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
    `;
      })
      .join("");
  }

  renderPagination(totalPages);
  syncUrlFromState();
}

function renderCountriesView(dataset) {
  const metricHeader =
    state.countrySort === "top100"
      ? "En el Top 100"
      : state.countrySort === "ranked"
        ? "En el ranking"
        : "Puntos totales";

  const secondaryHeader = state.countrySort === "points" ? "Jugadores" : "Puntos totales";

  els.thead.innerHTML = `
    <tr>
      <th class="col-rank" ${ariaSortAttr("ranking")}>${sortHeaderHtml("ranking", "Ranking")}</th>
      <th>País</th>
      <th class="col-players-count" ${ariaSortAttr("secondary")}>${sortHeaderHtml("secondary", secondaryHeader)}</th>
      <th class="col-leader">Líder del país</th>
      <th class="col-points" ${ariaSortAttr("metric")}>${sortHeaderHtml("metric", metricHeader)}</th>
    </tr>
  `;

  const ageFilteredPlayers = dataset.players.filter(matchesAgeFilter);
  const allCountries = buildCountryRanking(ageFilteredPlayers, state.countrySort);
  const q = normalize(state.search.trim());
  let filtered = q
    ? allCountries.filter((c) => normalize(c.name).includes(q) || normalize(c.code).includes(q))
    : allCountries;

  if (state.sortBy && state.sortDir) {
    filtered = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (state.sortBy === "ranking") cmp = compareNullableNumber(a.rank, b.rank, state.sortDir);
      else if (state.sortBy === "secondary") cmp = compareNullableNumber(a.secondaryVal, b.secondaryVal, state.sortDir);
      else if (state.sortBy === "metric") cmp = compareNullableNumber(a.metricVal, b.metricVal, state.sortDir);
      return cmp !== 0 ? cmp : (a.rank - b.rank);
    });
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (state.page > totalPages) state.page = totalPages;

  const start = (state.page - 1) * PAGE_SIZE;
  const slice = filtered.slice(start, start + PAGE_SIZE);

  const totalRankedPlayers = filtered.reduce((acc, c) => acc + c.rankedCount, 0);
  updateHeading(dataset);
  els.metaInfo.textContent = `Actualizado ${dataset.updated_at} · ${filtered.length} países · ${totalRankedPlayers.toLocaleString("es-ES")} jugadores con puntos`;
  renderCountriesSpotlight(filtered, ageFilteredPlayers);
  renderActiveChips();

  if (slice.length === 0) {
    renderEmptyRow(5, "No se encontraron países con esos filtros.");
  } else {
    els.tbody.innerHTML = slice
      .map((c) => {
        const isExpanded = state.expandedCountries.has(c.code);
        const shareText = c.sharePct >= 0.1 ? `${c.sharePct.toFixed(1).replace(".", ",")}%` : "<0,1%";
        const barWidth = Math.max(2, Math.round(c.barPct));
        const leaderHtml = c.bestPlayer
          ? `<div class="leader-cell">
               <span class="leader-rank">#${escapeHtml(c.bestPlayer.ranking)}</span>
               <span>${escapeHtml(c.bestPlayer.name)}</span>
             </div>`
          : '<span class="diff-flat">—</span>';

        const mobileSub =
          state.countrySort === "points"
            ? `${c.rankedCount.toLocaleString("es-ES")} jug.${c.bestPlayer ? ` · #${c.bestPlayer.ranking} ${c.bestPlayer.name}` : ""}`
            : `${c.totalPoints.toLocaleString("es-ES")} pts${c.bestPlayer ? ` · #${c.bestPlayer.ranking} ${c.bestPlayer.name}` : ""}`;

        const secondaryCellHtml = `<span class="players-pill">${c.secondaryVal.toLocaleString("es-ES")}</span>`;
        const mainMetricValue = c.metricVal.toLocaleString("es-ES");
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
            <div class="country-main-stack">
              <div class="country-main-text">
                <span class="country-main-name">${escapeHtml(c.name)}</span>
                <span class="country-code-tag">${escapeHtml(c.code)}</span>
              </div>
              <span class="mobile-meta">${escapeHtml(mobileSub)}</span>
            </div>
          </div>
        </td>
        <td class="col-players-count">${secondaryCellHtml}</td>
        <td class="col-leader">${leaderHtml}</td>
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
  syncUrlFromState();
}

function toggleCountryExpand(code) {
  if (state.expandedCountries.has(code)) state.expandedCountries.delete(code);
  else state.expandedCountries.add(code);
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

/* ==========================================================================
   Event Listeners
   ========================================================================== */
els.themeToggle.addEventListener("click", toggleTheme);

document.querySelectorAll(".density-btn").forEach((btn) => {
  btn.addEventListener("click", () => applyDensity(btn.dataset.density));
});

document.querySelectorAll(".view-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    const nextView = tab.dataset.view;
    if (nextView === state.view) return;
    state.view = nextView;
    state.search = "";
    els.search.value = "";
    state.sortBy = null;
    state.sortDir = null;
    state.page = 1;
    state.expandedCountries.clear();
    syncAllControlsFromState();
    render();
  });
});

document.querySelectorAll(".criteria-pill[data-country-sort]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const nextSort = btn.dataset.countrySort;
    if (nextSort === state.countrySort) return;
    state.countrySort = nextSort;
    state.sortBy = null;
    state.sortDir = null;
    state.page = 1;
    state.expandedCountries.clear();
    syncAllControlsFromState();
    render();
  });
});

document.querySelectorAll(".seg-btn[data-type]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (btn.dataset.type === state.type) return;
    state.type = btn.dataset.type;
    state.page = 1;
    state.expandedCountries.clear();
    syncAllControlsFromState();
    loadDataset();
  });
});

document.querySelectorAll(".seg-btn[data-category]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (btn.dataset.category === state.category) return;
    state.category = btn.dataset.category;
    state.page = 1;
    state.expandedCountries.clear();
    syncAllControlsFromState();
    loadDataset();
  });
});

els.search.addEventListener("input", (e) => {
  state.search = e.target.value;
  state.page = 1;
  render();
});

els.rangeSelect.addEventListener("change", (e) => {
  state.range = e.target.value;
  els.rangeSelect.classList.toggle("is-active", Boolean(state.range));
  state.page = 1;
  render();
});

/* Active Chips & Empty Reset */
els.activeChips.addEventListener("click", (e) => {
  if (e.target.id === "chips-clear-all") {
    resetAllFilters();
    return;
  }
  const removeBtn = e.target.closest("[data-remove-chip]");
  if (!removeBtn) return;
  const chipKey = removeBtn.dataset.removeChip;
  if (chipKey === "search") {
    state.search = "";
    els.search.value = "";
    state.page = 1;
    render();
  } else if (chipKey === "country") {
    selectCountry("");
  } else if (chipKey === "age") {
    clearAgeFilter();
  } else if (chipKey === "range") {
    state.range = "";
    els.rangeSelect.value = "";
    els.rangeSelect.classList.remove("is-active");
    state.page = 1;
    render();
  }
});

/* Column Sort Click */
els.thead.addEventListener("click", (e) => {
  const btn = e.target.closest(".sort-btn[data-sort-col]");
  if (!btn) return;
  toggleColumnSort(btn.dataset.sortCol);
});

/* Table Body Interactions */
els.tbody.addEventListener("click", (e) => {
  if (e.target.closest("[data-empty-reset]")) {
    resetAllFilters();
    return;
  }
  if (state.view !== "countries") return;
  const row = e.target.closest("tr.country-row");
  if (!row) return;
  const code = row.dataset.countryCode;
  if (code) toggleCountryExpand(code);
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
  if (emptyEl) emptyEl.classList.toggle("hidden", visibleCount > 0);
});

/* Mobile Bottom Sheet Events */
els.mobileFiltersBtn.addEventListener("click", openFiltersSheet);
els.filtersBackdrop.addEventListener("click", closeFiltersSheet);
els.sheetCloseBtn.addEventListener("click", closeFiltersSheet);
els.sheetApplyBtn.addEventListener("click", closeFiltersSheet);
els.sheetClearBtn.addEventListener("click", () => {
  resetAllFilters();
  closeFiltersSheet();
});

/* Age Filter Events */
els.ageTrigger.addEventListener("click", () => {
  if (state.ageOpen) closeAgeDropdown();
  else openAgeDropdown();
});

els.ageClear.addEventListener("click", clearAgeFilter);

document.querySelectorAll(".age-preset-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.ageOp = btn.dataset.presetOp;
    els.ageInput.value = btn.dataset.presetVal;
    applyAgeFilterFromInput();
    closeAgeDropdown();
  });
});

document.querySelectorAll(".age-op-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    state.ageOp = btn.dataset.ageOp;
    updateAgeTrigger();
    if (state.ageValue !== null) applyAgeFilterFromInput();
  });
});

els.ageInput.addEventListener("input", applyAgeFilterFromInput);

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

els.ageResetBtn.addEventListener("click", clearAgeFilter);
els.ageCloseBtn.addEventListener("click", () => {
  applyAgeFilterFromInput();
  closeAgeDropdown();
});

/* Country Picker Events */
els.countryTrigger.addEventListener("click", () => {
  if (state.countryOpen) closeCountryDropdown();
  else openCountryDropdown();
});

els.countryClear.addEventListener("click", () => selectCountry(""));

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
  if (li) selectCountry(li.dataset.code || "");
});

/* Global Outside Click & Escape */
document.addEventListener("click", (e) => {
  if (state.countryOpen && !els.countryPicker.contains(e.target)) {
    closeCountryDropdown();
  }
  if (state.ageOpen && !els.agePicker.contains(e.target)) {
    closeAgeDropdown();
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && state.sheetOpen) {
    closeFiltersSheet();
  }
});

/* Pagination Events */
els.prev.addEventListener("click", () => goToPage(state.page - 1));
els.next.addEventListener("click", () => goToPage(state.page + 1));

els.pageNumbers.addEventListener("click", (e) => {
  const btn = e.target.closest(".page-num-btn");
  if (btn) goToPage(btn.dataset.page);
});

els.pageJumpForm.addEventListener("submit", (e) => {
  e.preventDefault();
  goToPage(els.pageJumpInput.value);
});

/* Init */
initDensity();
readStateFromUrl();
syncAllControlsFromState();
loadDataset();
