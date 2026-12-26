const PAGE_SIZE = 50;
const mobileMediaQuery = window.matchMedia("(max-width: 640px)");

const state = {
  view: "players", // "players" | "countries" | "stats"
  statsMode: "trophies", // "trophies" | "earnings" | "matches"
  countrySort: "points", // "points" | "top100" | "ranked"
  type: "official", // "official" | "race"
  category: "men", // "men" | "women"
  trophyYear: "all", // "all" | "2026" | "2025" | ...
  trophyTiers: new Set(), // empty = all types; subset of "major" | "finals" | "p1" | "p2"
  search: "",
  country: "",
  ageOp: "<", // "<" | ">"
  ageValue: null, // number | null
  sortBy: null, // null | column key
  sortDir: null, // null | "asc" | "desc"
  page: 1,
  totalPages: 1,
  cache: {},
  historyCache: {},
  countryHistoryCache: {},
  trophiesData: null,
  earningsData: null,
  matchesData: null,
  playerStatsIndex: { men: null, women: null },
  playerDrawerLoading: false,
  countryHistoryLoading: false,
  playerChartMetric: null, // null = auto ("points" in race, "rank" in official) | "points" | "rank"
  countryChartMetric: null, // null = auto ("points" in race, "rank" in official) | "points" | "rank" | "share"
  countriesList: [],
  countryQuery: "",
  countryOpen: false,
  ageOpen: false,
  yearOpen: false,
  tierOpen: false,
  highlightedIndex: 0,
  expandedPlayers: new Set(),
  expandedCountries: new Set(),
  countryDrawerChart: new Set(),
  expandedTrophyPlayers: new Set(),
  expandedEarningsPlayers: new Set(),
  expandedMatchesPlayers: new Set(),
};

const els = {
  pageHeading: document.getElementById("page-heading"),
  metaInfo: document.getElementById("meta-info"),
  metaDate: document.getElementById("meta-date"),
  themeToggle: document.getElementById("theme-toggle"),
  spotlightGrid: document.getElementById("spotlight-grid"),
  spotlightDots: document.getElementById("spotlight-dots"),
  spot1Label: document.getElementById("spot-1-label"),
  spot1Value: document.getElementById("spot-1-value"),
  spot1Sub: document.getElementById("spot-1-sub"),
  spot2Label: document.getElementById("spot-2-label"),
  spot2Value: document.getElementById("spot-2-value"),
  spot2Sub: document.getElementById("spot-2-sub"),
  spot3Label: document.getElementById("spot-3-label"),
  spot3Value: document.getElementById("spot-3-value"),
  spot3Sub: document.getElementById("spot-3-sub"),
  switchersGroup: document.getElementById("switchers-group"),
  rankingTypeSegmented: document.getElementById("ranking-type-segmented"),
  statsModeSegmented: document.getElementById("stats-mode-segmented"),
  search: document.getElementById("search-input"),
  filtersSecondary: document.getElementById("filters-secondary"),
  filtersSecondaryInner: document.getElementById("filters-secondary-inner"),
  countryFilterField: document.getElementById("country-filter-field"),
  ageFilterField: document.getElementById("age-filter-field"),
  yearFilterField: document.getElementById("year-filter-field"),
  tierFilterField: document.getElementById("tier-filter-field"),
  criteriaBar: document.getElementById("countries-criteria-bar"),
  activeChips: document.getElementById("active-chips"),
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
  yearPicker: document.getElementById("year-picker"),
  yearShell: document.getElementById("year-shell"),
  yearTrigger: document.getElementById("year-trigger"),
  yearTriggerLabel: document.getElementById("year-trigger-label"),
  yearClear: document.getElementById("year-clear"),
  yearDropdown: document.getElementById("year-dropdown"),
  yearOptions: document.getElementById("year-options"),
  tierPicker: document.getElementById("tier-picker"),
  tierShell: document.getElementById("tier-shell"),
  tierTrigger: document.getElementById("tier-trigger"),
  tierTriggerLabel: document.getElementById("tier-trigger-label"),
  tierClear: document.getElementById("tier-clear"),
  tierDropdown: document.getElementById("tier-dropdown"),
  tierOptions: document.getElementById("tier-options"),
  tierResetBtn: document.getElementById("tier-reset-btn"),
  tierCloseBtn: document.getElementById("tier-close-btn"),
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
  regionDisplayNames = new Intl.DisplayNames(["en"], { type: "region" });
} catch {
  regionDisplayNames = null;
}

const TIER_LABELS = {
  major: "Major",
  finals: "Finals",
  p1: "P1",
  p2: "P2",
};

const TIER_ORDER = ["major", "finals", "p1", "p2"];

const TIER_SHORT_LABELS = {
  major: "MJ",
  finals: "FN",
  p1: "P1",
  p2: "P2",
};

const ROUND_ORDER = {
  Q: 1, R64: 2, R32: 3, R16: 4, QF: 5, SF: 6, "4TH": 7, "3RD": 8, F: 9, W: 10,
};

const ROUND_LABELS = {
  W: "Winner",
  F: "Final",
  "3RD": "3rd Place",
  "4TH": "4th Place",
  SF: "Semifinal",
  QF: "Quarterfinal",
  R16: "R16",
  R32: "R32",
  R64: "R64",
  Q: "Qualy",
};

const ROUND_SHORT_LABELS = {
  W: "W",
  F: "F",
  "3RD": "3rd",
  "4TH": "4th",
  SF: "SF",
  QF: "QF",
  R16: "R16",
  R32: "R32",
  R64: "R64",
  Q: "Q",
};

function formatEur(amount) {
  const n = Math.round(Number(amount) || 0);
  return `€${n.toLocaleString("en-US")}`;
}

function formatEurCompact(amount) {
  const n = Number(amount) || 0;
  if (n >= 1000000) return `€${(n / 1000000).toFixed(2)}M`;
  if (n >= 10000) return `€${(n / 1000).toFixed(1)}k`;
  return formatEur(n);
}

function formatRoundBadge(roundCode, compact = false) {
  const code = String(roundCode || "").toUpperCase();
  const label = compact ? (ROUND_SHORT_LABELS[code] || code) : (ROUND_LABELS[code] || code);
  const cls =
    code === "W" ? "is-win" :
    code === "F" ? "is-final" :
    (code === "3RD" || code === "4TH") ? "is-podium" :
    code === "SF" ? "is-sf" : "";
  return `<span class="round-pill ${cls}">${escapeHtml(label)}</span>`;
}

function isPremierEventView(view = state.view) {
  return view === "stats";
}

function isTrophiesActive() {
  return state.view === "stats" && state.statsMode === "trophies";
}

function isEarningsActive() {
  return state.view === "stats" && state.statsMode === "earnings";
}

function isMatchesActive() {
  return state.view === "stats" && state.statsMode === "matches";
}

/* ==========================================================================
   Helpers & Formatting
   ========================================================================== */
function getVisibleColspan(view = state.view) {
  if (mobileMediaQuery.matches) return 3;
  if (view === "trophies" || (view === "stats" && state.statsMode === "trophies")) return 7;
  if (view === "earnings" || view === "matches" || (view === "stats" && (state.statsMode === "earnings" || state.statsMode === "matches"))) return 6;
  return view === "countries" ? 5 : 6;
}

function formatDisplayDate(dateStr) {
  const raw = String(dateStr || "").trim();
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return raw || "—";
  return `${m[3]}/${m[2]}/${m[1].slice(2)}`;
}

const MOBILE_COUNTRY_SHORT_NAMES = {
  AE: "UAE",
  BA: "Bosnia & Herz.",
  DO: "Dominican Rep.",
  TT: "Trinidad & Tob.",
};

function getMobileCountryName(code, fullName) {
  return MOBILE_COUNTRY_SHORT_NAMES[code] || fullName;
}

function formatCompactName(fullName) {
  const parts = String(fullName || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] || "";
  return `${parts[0][0]}. ${parts.slice(1).join(" ")}`;
}

function formatMobileLeaderName(fullName) {
  const clean = String(fullName || "").trim();
  if (clean.length <= 18) return clean;
  return formatCompactName(clean);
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

function flagImgHtml(code, extraClass = "") {
  const clean = String(code || "").trim();
  if (clean.length !== 2) return "";
  const lower = clean.toLowerCase();
  const upper = clean.toUpperCase();
  const cls = extraClass ? `flag-img ${extraClass}` : "flag-img";
  return `<img class="${cls}" src="https://flagcdn.com/w20/${encodeURIComponent(lower)}.png" srcset="https://flagcdn.com/w40/${encodeURIComponent(lower)}.png 2x" alt="${escapeHtml(upper)} flag" width="21" height="14" loading="lazy" onerror="this.style.display='none'" />`;
}

function renderSpotlightLeadersHtml(items) {
  const fullTitle = items.map((l) => l.name).join(" · ");
  const inner = items
    .map(
      (l) => `
      <span class="spotlight-leader-item">
        ${flagImgHtml(l.nationality)}
        <span class="spotlight-leader-name">${escapeHtml(l.name)}</span>
      </span>
    `
    )
    .join('<span class="spotlight-leader-sep" aria-hidden="true">·</span>');

  return `<span class="spotlight-leaders" title="${escapeHtml(fullTitle)}">${inner}</span>`;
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

function formatRankDiff(diff, hasPrevSnapshot = false) {
  if (typeof diff !== "number" || Number.isNaN(diff)) {
    if (hasPrevSnapshot) {
      return '<span class="diff-pill diff-new" title="New entry this week">NEW</span>';
    }
    return '<span class="diff-pill diff-flat">—</span>';
  }
  if (diff > 0) return `<span class="diff-pill diff-up">▲ ${diff}</span>`;
  if (diff < 0) return `<span class="diff-pill diff-down">▼ ${Math.abs(diff)}</span>`;
  return '<span class="diff-pill diff-flat">=</span>';
}

function formatMobileRankDiff(diff, hasPrevSnapshot = false) {
  if (typeof diff !== "number" || Number.isNaN(diff)) {
    return hasPrevSnapshot ? '<span class="mobile-rank-diff is-new">NEW</span>' : "";
  }
  if (diff === 0) return "";
  if (diff > 0) return `<span class="mobile-rank-diff is-up">▲${diff}</span>`;
  return `<span class="mobile-rank-diff is-down">▼${Math.abs(diff)}</span>`;
}

function formatPointsDiff(diff, asBadge = false) {
  if (typeof diff !== "number" || Number.isNaN(diff) || diff === 0) return "";
  const cls = diff > 0 ? "is-up" : "is-down";
  const sign = diff > 0 ? "+" : "";
  if (asBadge) {
    return `<span class="pts-diff-badge ${cls}" title="Weekly points change">${sign}${diff.toLocaleString("en-US")}</span>`;
  }
  return `<span class="pts-diff ${cls}">${sign}${diff.toLocaleString("en-US")}</span>`;
}

function formatTierCount(val, tier) {
  const n = Number(val) || 0;
  if (n <= 0) return '<span class="tier-count is-zero">0</span>';
  return `<span class="tier-count tier-${tier}">${n}</span>`;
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
   Theme Persistence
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

/* ==========================================================================
   URL State Synchronization
   ========================================================================== */
function readStateFromUrl() {
  const params = new URLSearchParams(window.location.search);

  const view = params.get("view");
  if (view === "players" || view === "countries" || view === "stats") {
    state.view = view;
  } else if (view === "trophies" || view === "earnings" || view === "matches") {
    state.view = "stats";
    state.statsMode = view;
  }

  const stat = params.get("stat");
  if (stat === "trophies" || stat === "earnings" || stat === "matches") state.statsMode = stat;

  const type = params.get("type");
  if (type === "official" || type === "race") state.type = type;

  const cat = params.get("cat");
  if (cat === "men" || cat === "women") state.category = cat;

  const csort = params.get("csort");
  if (csort === "points" || csort === "top100" || csort === "ranked") state.countrySort = csort;

  const year = params.get("year");
  if (year && (/^\d{4}$/.test(year.trim()) || year === "all")) {
    state.trophyYear = year.trim();
  }

  const tier = params.get("tier");
  if (tier) {
    const parsedTiers = tier
      .split(",")
      .map((t) => t.trim().toLowerCase())
      .filter((t) => TIER_ORDER.includes(t));
    if (parsedTiers.length > 0 && parsedTiers.length < TIER_ORDER.length) {
      state.trophyTiers = new Set(parsedTiers);
    }
  }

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

  const sort = params.get("sort");
  if (sort && sort.includes(":")) {
    const [col, dir] = sort.split(":");
    const allowedCols = ["ranking", "age", "diff", "points", "secondary", "metric", "major", "finals", "p1", "p2", "total", "events", "avg", "played", "wins", "losses", "winpct"];
    if (allowedCols.includes(col) && (dir === "asc" || dir === "desc")) {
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
  if (state.view === "stats" && state.statsMode !== "trophies") params.set("stat", state.statsMode);
  if (!isPremierEventView() && state.type !== "official") params.set("type", state.type);
  if (state.category !== "men") params.set("cat", state.category);
  if (state.view === "countries" && state.countrySort !== "points") params.set("csort", state.countrySort);
  if (isPremierEventView() && state.trophyYear !== "all") params.set("year", state.trophyYear);
  if (isPremierEventView() && state.trophyTiers.size > 0 && state.trophyTiers.size < TIER_ORDER.length) {
    params.set("tier", TIER_ORDER.filter((t) => state.trophyTiers.has(t)).join(","));
  }
  if (state.search.trim()) params.set("q", state.search.trim());
  if ((state.view === "players" || isPremierEventView()) && state.country) params.set("country", state.country);
  if (!isPremierEventView() && state.ageValue !== null) {
    params.set("ageOp", state.ageOp === ">" ? "gt" : "lt");
    params.set("age", String(state.ageValue));
  }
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
  state.expandedPlayers.clear();
  state.expandedCountries.clear();
  state.countryDrawerChart.clear();
  state.expandedTrophyPlayers.clear();
  state.expandedEarningsPlayers.clear();
  state.expandedMatchesPlayers.clear();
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
  if (!aValid) return 1;
  if (!bValid) return -1;
  return dir === "asc" ? aVal - bVal : bVal - aVal;
}

/* ==========================================================================
   Active Filter Chips
   ========================================================================== */
function renderActiveChips() {
  const chips = [];

  if (state.search.trim()) {
    chips.push({ key: "search", label: `Search: "${state.search.trim()}"` });
  }
  if ((state.view === "players" || isPremierEventView()) && state.country) {
    chips.push({ key: "country", label: `Country: ${getCountryName(state.country)} (${state.country})` });
  }
  if (!isPremierEventView() && state.ageValue !== null) {
    chips.push({ key: "age", label: `Age ${state.ageOp} ${state.ageValue}` });
  }
  if (isPremierEventView() && state.trophyYear !== "all") {
    chips.push({ key: "year", label: `Year: ${state.trophyYear}` });
  }
  if (isPremierEventView() && state.trophyTiers.size > 0 && state.trophyTiers.size < TIER_ORDER.length) {
    const ordered = TIER_ORDER.filter((t) => state.trophyTiers.has(t));
    const names = ordered.map((t) => TIER_LABELS[t]).join(", ");
    chips.push({ key: "tier", label: `${ordered.length === 1 ? "Type" : "Types"}: ${names}` });
  }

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
        <button type="button" class="filter-chip-remove" data-remove-chip="${c.key}" aria-label="Remove ${escapeHtml(c.label)}">&times;</button>
      </span>
    `
      )
      .join("") +
    '<button type="button" class="clear-all-btn" id="chips-clear-all">Clear all</button>';
}

function resetAllFilters() {
  state.search = "";
  els.search.value = "";
  state.country = "";
  state.ageValue = null;
  els.ageInput.value = "";
  state.trophyYear = "all";
  state.trophyTiers.clear();
  state.page = 1;
  state.expandedPlayers.clear();
  state.expandedCountries.clear();
  state.countryDrawerChart.clear();
  state.expandedTrophyPlayers.clear();
  state.expandedEarningsPlayers.clear();
  state.expandedMatchesPlayers.clear();

  updateAgeTrigger();
  updateCountryTrigger();
  updateYearTrigger();
  updateTierTrigger();

  if (isPremierEventView()) {
    render();
    return;
  }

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
    els.ageTriggerLabel.textContent = "Age";
    els.ageShell.classList.remove("is-active");
    els.ageClear.classList.add("hidden");
  } else {
    els.ageTriggerLabel.textContent = `Age ${state.ageOp} ${state.ageValue}`;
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
  closeYearDropdown();
  closeTierDropdown();
  state.ageOpen = true;
  els.ageInput.value = state.ageValue !== null ? String(state.ageValue) : "";
  els.ageDropdown.classList.remove("hidden");
  els.ageShell.classList.add("is-open");
  els.ageTrigger.setAttribute("aria-expanded", "true");
  if (!mobileMediaQuery.matches) {
    requestAnimationFrame(() => els.ageInput.focus({ preventScroll: true }));
  }
}

function closeAgeDropdown() {
  if (!state.ageOpen) return;
  state.ageOpen = false;
  els.ageInput.blur();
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
  state.countryDrawerChart.clear();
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
  state.countryDrawerChart.clear();
  updateAgeTrigger();
  closeAgeDropdown();

  const key = `${state.type}_${state.category}`;
  if (state.cache[key]) {
    buildCountriesList(state.cache[key].players);
  }
  render();
}

/* ==========================================================================
   Searchable Country Picker (Players & Trophies Views)
   ========================================================================== */
function buildCountriesList(players) {
  const counts = new Map();
  for (const p of players) {
    const code = (p.nationality || "").trim().toUpperCase();
    if (!code) continue;
    counts.set(code, (counts.get(code) || 0) + 1);
  }

  state.countriesList = [...counts.entries()]
    .map(([code, count]) => ({ code, name: getCountryName(code), count }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));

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
    els.countryTriggerLabel.innerHTML = isPremierEventView()
      ? '<span class="hide-sm">All countries</span><span class="show-sm">Country</span>'
      : "All countries";
    els.countryShell.classList.remove("is-active");
    els.countryClear.classList.add("hidden");
    return;
  }

  const name = getCountryName(state.country);
  els.countryTriggerLabel.innerHTML = `
    ${flagImgHtml(state.country, "flag-sm")}
    <span>${escapeHtml(name)}<span class="hide-sm"> (${escapeHtml(state.country)})</span></span>
  `;
  els.countryShell.classList.add("is-active");
  els.countryClear.classList.remove("hidden");
}

function renderCountryOptions() {
  const matches = getFilteredCountries();
  const showAllOption = state.countryQuery.trim() === "";
  const items = [];

  if (showAllOption) items.push({ code: "", name: "All nationalities", count: null });
  for (const m of matches) items.push(m);

  if (items.length === 0) {
    els.countryOptions.innerHTML = '<li class="country-empty">No countries found</li>';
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
      ].filter(Boolean).join(" ");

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
  closeYearDropdown();
  closeTierDropdown();
  state.countryOpen = true;
  state.countryQuery = "";
  state.highlightedIndex = 0;
  els.countrySearch.value = "";
  els.countryDropdown.classList.remove("hidden");
  els.countryShell.classList.add("is-open");
  els.countryTrigger.setAttribute("aria-expanded", "true");
  renderCountryOptions();
  if (!mobileMediaQuery.matches) {
    requestAnimationFrame(() => els.countrySearch.focus({ preventScroll: true }));
  }
}

function closeCountryDropdown() {
  if (!state.countryOpen) return;
  state.countryOpen = false;
  els.countrySearch.blur();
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
   Year & Trophy Type Pickers (Trophies View)
   ========================================================================== */
function updateYearTrigger() {
  if (state.trophyYear === "all") {
    els.yearTriggerLabel.innerHTML = '<span class="hide-sm">All years</span><span class="show-sm">Year</span>';
    els.yearShell.classList.remove("is-active");
    els.yearClear.classList.add("hidden");
  } else {
    els.yearTriggerLabel.textContent = state.trophyYear;
    els.yearShell.classList.add("is-active");
    els.yearClear.classList.remove("hidden");
  }
}

function getActiveEventTournaments(category) {
  if (isMatchesActive()) {
    if (!state.matchesData) return [];
    return (state.matchesData.tournaments || [])
      .filter((t) => t.c === category)
      .map((t) => ({ season: t.s, level: t.l, category: t.c }));
  }
  if (isEarningsActive()) {
    if (!state.earningsData) return [];
    return (state.earningsData.tournaments || [])
      .filter((t) => t.c === category)
      .map((t) => ({ season: t.s, level: t.l, category: t.c }));
  }
  if (!state.trophiesData) return [];
  return (state.trophiesData.tournaments || []).filter((t) => t.category === category);
}

function getAvailableEventYears(category) {
  const years = new Set();
  for (const t of getActiveEventTournaments(category)) {
    years.add(String(t.season));
  }
  return [...years].sort((a, b) => Number(b) - Number(a));
}

function renderYearOptions() {
  const years = getAvailableEventYears(state.category);
  if (state.trophyYear !== "all" && !years.includes(state.trophyYear)) {
    state.trophyYear = "all";
  }

  const hasTierFilter = state.trophyTiers.size > 0 && state.trophyTiers.size < TIER_ORDER.length;
  const countsByYear = new Map();
  let totalCount = 0;
  for (const t of getActiveEventTournaments(state.category)) {
    if (hasTierFilter && !state.trophyTiers.has(t.level)) continue;
    const y = String(t.season);
    countsByYear.set(y, (countsByYear.get(y) || 0) + 1);
    totalCount += 1;
  }

  const items = [
    { val: "all", label: "All years", count: totalCount },
    ...years.map((y) => ({ val: y, label: y, count: countsByYear.get(y) || 0 })),
  ];

  els.yearOptions.innerHTML = items
    .map((item) => {
      const isSelected = item.val === state.trophyYear;
      return `
        <li class="country-option ${isSelected ? "is-selected" : ""}" role="option" aria-selected="${isSelected}" data-year-val="${escapeHtml(item.val)}">
          <span class="country-option-main">
            <span class="country-option-name">${escapeHtml(item.label)}</span>
          </span>
          <span class="country-option-meta"><span class="country-count">${item.count}</span></span>
        </li>
      `;
    })
    .join("");

  updateYearTrigger();
}

function openYearDropdown() {
  closeCountryDropdown();
  closeAgeDropdown();
  closeTierDropdown();
  state.yearOpen = true;
  renderYearOptions();
  els.yearDropdown.classList.remove("hidden");
  els.yearShell.classList.add("is-open");
  els.yearTrigger.setAttribute("aria-expanded", "true");
}

function closeYearDropdown() {
  if (!state.yearOpen) return;
  state.yearOpen = false;
  els.yearDropdown.classList.add("hidden");
  els.yearShell.classList.remove("is-open");
  els.yearTrigger.setAttribute("aria-expanded", "false");
}

function selectTrophyYear(val) {
  state.trophyYear = val || "all";
  state.page = 1;
  state.expandedTrophyPlayers.clear();
  state.expandedEarningsPlayers.clear();
  state.expandedMatchesPlayers.clear();
  updateYearTrigger();
  closeYearDropdown();
  render();
}

function updateTierTrigger() {
  const activeTiers = TIER_ORDER.filter((t) => state.trophyTiers.has(t));
  if (activeTiers.length === 0 || activeTiers.length === TIER_ORDER.length) {
    els.tierTriggerLabel.innerHTML = '<span class="hide-sm">All types</span><span class="show-sm">Type</span>';
    els.tierShell.classList.remove("is-active");
    els.tierClear.classList.add("hidden");
    return;
  }

  if (activeTiers.length === 1) {
    els.tierTriggerLabel.textContent = TIER_LABELS[activeTiers[0]];
  } else if (activeTiers.length === 2) {
    const shortPair = activeTiers.map((t) => TIER_SHORT_LABELS[t]).join(" + ");
    els.tierTriggerLabel.textContent = shortPair;
  } else {
    els.tierTriggerLabel.textContent = `${activeTiers.length} types`;
  }
  els.tierShell.classList.add("is-active");
  els.tierClear.classList.remove("hidden");
}

function renderTierOptions() {
  const countsByTier = { major: 0, finals: 0, p1: 0, p2: 0 };
  let totalCount = 0;
  for (const t of getActiveEventTournaments(state.category)) {
    if (state.trophyYear !== "all" && String(t.season) !== state.trophyYear) continue;
    if (countsByTier[t.level] !== undefined) countsByTier[t.level] += 1;
    totalCount += 1;
  }

  const isAll = state.trophyTiers.size === 0 || state.trophyTiers.size === TIER_ORDER.length;
  const allRow = `
    <li class="country-option ${isAll ? "is-selected" : ""}" role="option" aria-selected="${isAll}" data-tier-val="all">
      <span class="country-option-main">
        <span class="tier-option-check" aria-hidden="true">${isAll ? "✓" : ""}</span>
        <span class="country-option-name">All types</span>
      </span>
      <span class="country-option-meta"><span class="country-count">${totalCount}</span></span>
    </li>
    <li class="tier-option-divider" role="separator" aria-hidden="true"></li>
  `;

  const tierRows = TIER_ORDER.map((tier) => {
    const isChecked = state.trophyTiers.has(tier);
    return `
      <li class="country-option ${isChecked ? "is-selected" : ""}" role="option" aria-selected="${isChecked}" data-tier-val="${tier}">
        <span class="country-option-main">
          <span class="tier-option-check" aria-hidden="true">${isChecked ? "✓" : ""}</span>
          <span class="tier-badge tier-${tier}">${escapeHtml(TIER_LABELS[tier])}</span>
        </span>
        <span class="country-option-meta"><span class="country-count">${countsByTier[tier]}</span></span>
      </li>
    `;
  }).join("");

  els.tierOptions.innerHTML = allRow + tierRows;
  updateTierTrigger();
}

function openTierDropdown() {
  closeCountryDropdown();
  closeAgeDropdown();
  closeYearDropdown();
  state.tierOpen = true;
  renderTierOptions();
  els.tierDropdown.classList.remove("hidden");
  els.tierShell.classList.add("is-open");
  els.tierTrigger.setAttribute("aria-expanded", "true");
}

function closeTierDropdown() {
  if (!state.tierOpen) return;
  state.tierOpen = false;
  els.tierDropdown.classList.add("hidden");
  els.tierShell.classList.remove("is-open");
  els.tierTrigger.setAttribute("aria-expanded", "false");
}

function toggleTrophyTier(val) {
  if (val === "all") {
    state.trophyTiers.clear();
    state.page = 1;
    state.expandedTrophyPlayers.clear();
    state.expandedEarningsPlayers.clear();
    state.expandedMatchesPlayers.clear();
    renderTierOptions();
    render();
    return;
  }

  if (!TIER_ORDER.includes(val)) return;
  if (state.trophyTiers.has(val)) {
    state.trophyTiers.delete(val);
  } else {
    state.trophyTiers.add(val);
    if (state.trophyTiers.size === TIER_ORDER.length) {
      state.trophyTiers.clear();
    }
  }
  state.page = 1;
  state.expandedTrophyPlayers.clear();
  state.expandedEarningsPlayers.clear();
  state.expandedMatchesPlayers.clear();
  renderTierOptions();
  render();
}

function clearTrophyTiers() {
  state.trophyTiers.clear();
  state.page = 1;
  state.expandedTrophyPlayers.clear();
  state.expandedEarningsPlayers.clear();
  state.expandedMatchesPlayers.clear();
  updateTierTrigger();
  closeTierDropdown();
  render();
}

/* ==========================================================================
   Pagination
   ========================================================================== */
function buildPageItems(current, total) {
  if (mobileMediaQuery.matches) {
    if (total <= 5) return Array.from({ length: total }, (_, i) => i + 1);
    if (current <= 2) return [1, 2, 3, "...", total];
    if (current >= total - 1) return [1, "...", total - 2, total - 1, total];
    return [1, "...", current, "...", total];
  }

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
  state.expandedPlayers.clear();
  state.expandedCountries.clear();
  state.countryDrawerChart.clear();
  state.expandedTrophyPlayers.clear();
  state.expandedEarningsPlayers.clear();
  state.expandedMatchesPlayers.clear();
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* ==========================================================================
   Spotlight Summary Cards
   ========================================================================== */
function syncSpotlightDots() {
  if (!els.spotlightGrid || !els.spotlightDots) return;
  const width = els.spotlightGrid.clientWidth;
  if (width <= 0) return;
  const activeIdx = Math.max(0, Math.min(2, Math.round(els.spotlightGrid.scrollLeft / width)));
  els.spotlightDots.querySelectorAll(".spotlight-dot").forEach((dot, idx) => {
    dot.classList.toggle("active", idx === activeIdx);
  });
}

function renderPlayersSpotlight(allPlayers, filteredPlayers) {
  const topRank = allPlayers.length > 0 ? allPlayers[0].ranking : null;
  const leaders = topRank !== null ? allPlayers.filter((p) => p.ranking === topRank) : [];

  els.spot1Label.textContent = leaders.length > 1 ? `Co-Leaders #${topRank}` : "World #1";
  if (leaders.length > 0) {
    const first = leaders[0];
    els.spot1Value.innerHTML = renderSpotlightLeadersHtml(leaders);
    els.spot1Sub.innerHTML = `<strong>${Number(first.points).toLocaleString("en-US")} pts</strong>${state.type === "race" ? ' · <span class="spotlight-tag-lime">RACE</span>' : ""}`;
  } else {
    els.spot1Value.textContent = "—";
    els.spot1Sub.textContent = "No data";
  }

  let bestClimber = null;
  for (const p of filteredPlayers) {
    if (typeof p.ranking_diff === "number" && p.ranking_diff > 0) {
      if (!bestClimber || p.ranking_diff > bestClimber.ranking_diff) bestClimber = p;
    }
  }

  if (bestClimber) {
    els.spot2Label.textContent = "Biggest Climber";
    els.spot2Value.innerHTML = `${flagImgHtml(bestClimber.nationality)}<span class="spotlight-value-text">${escapeHtml(bestClimber.name)}</span>`;
    els.spot2Sub.innerHTML = `<span class="spotlight-tag-up">▲ +${bestClimber.ranking_diff} spots</span> · #${escapeHtml(bestClimber.ranking)}`;
  } else {
    const tenth = allPlayers[9] || allPlayers[allPlayers.length - 1];
    els.spot2Label.textContent = allPlayers.length >= 10 ? "Top 10 Cutoff" : "Last Ranked";
    if (tenth) {
      els.spot2Value.innerHTML = `<span>${Number(tenth.points).toLocaleString("en-US")} pts</span>`;
      els.spot2Sub.innerHTML = `#${escapeHtml(tenth.ranking)} · <strong>${escapeHtml(tenth.name)}</strong>`;
    } else {
      els.spot2Value.textContent = "—";
      els.spot2Sub.textContent = "No data";
    }
  }

  const avgAge = computeAverageAge(filteredPlayers);
  const countriesCount = new Set(filteredPlayers.map((p) => (p.nationality || "").trim().toUpperCase()).filter(Boolean)).size;
  els.spot3Label.textContent = filteredPlayers.length === allPlayers.length ? "Total Listed" : "Active Filter";
  els.spot3Value.textContent = `${filteredPlayers.length.toLocaleString("en-US")} ${filteredPlayers.length === 1 ? "player" : "players"}`;
  els.spot3Sub.innerHTML = avgAge !== null
    ? `Avg. age: <strong>${avgAge.toFixed(1)} yrs</strong> · ${countriesCount} ${countriesCount === 1 ? "country" : "countries"}`
    : `${countriesCount} ${countriesCount === 1 ? "country" : "countries"} represented`;
}

function renderCountriesSpotlight(filteredCountries, ageFilteredPlayers) {
  const leader = filteredCountries[0];

  els.spot1Label.textContent = "Leading Country";
  if (leader) {
    els.spot1Value.innerHTML = `${flagImgHtml(leader.code)}<span class="spotlight-value-text">${escapeHtml(leader.name)}</span>`;
    els.spot1Sub.innerHTML = `<strong>${leader.totalPoints.toLocaleString("en-US")} pts</strong> · ${leader.rankedCount.toLocaleString("en-US")} pl.`;
  } else {
    els.spot1Value.textContent = "—";
    els.spot1Sub.textContent = "No results";
  }

  els.spot2Label.textContent = "Leader's Share";
  if (leader) {
    const shareLabel = leader.sharePct >= 0.1 ? `${leader.sharePct.toFixed(1)}%` : "<0.1%";
    const metricDesc =
      state.countrySort === "top100"
        ? `${leader.top100Count} in Top 100`
        : state.countrySort === "ranked"
          ? `${leader.rankedCount.toLocaleString("en-US")} players`
          : "of total points";
    els.spot2Value.textContent = shareLabel;
    els.spot2Sub.innerHTML = `<strong>${escapeHtml(leader.name)}</strong> · ${metricDesc}`;
  } else {
    els.spot2Value.textContent = "—";
    els.spot2Sub.textContent = "No results";
  }

  const avgAge = computeAverageAge(ageFilteredPlayers);
  els.spot3Label.textContent = "Ranked Countries";
  els.spot3Value.textContent = `${filteredCountries.length.toLocaleString("en-US")} ${filteredCountries.length === 1 ? "country" : "countries"}`;
  els.spot3Sub.innerHTML = avgAge !== null
    ? `${ageFilteredPlayers.length.toLocaleString("en-US")} pl. · Avg. age <strong>${avgAge.toFixed(1)}</strong>`
    : `${ageFilteredPlayers.length.toLocaleString("en-US")} players evaluated`;
}

function formatTierBreakdownSummary(countsObj, activeTiers) {
  const tiersToShow = activeTiers.length > 0 ? activeTiers : TIER_ORDER;
  return tiersToShow
    .map((t) => `${countsObj[t] || 0} ${TIER_SHORT_LABELS[t]}`)
    .join(" · ");
}

function renderTrophiesSpotlight(allRanked, scopedTournaments) {
  const activeTiers = TIER_ORDER.filter((t) => state.trophyTiers.has(t));
  const leader = allRanked[0];
  els.spot1Label.textContent = "Most Titles";
  if (leader) {
    const tiedLeaders = allRanked.filter((p) => p.total === leader.total);
    const showList = tiedLeaders.length > 1 && tiedLeaders.length <= 2 ? tiedLeaders : [leader];
    els.spot1Value.innerHTML = renderSpotlightLeadersHtml(showList);
    const leaderBreakdown = activeTiers.length === 1
      ? TIER_LABELS[activeTiers[0]]
      : formatTierBreakdownSummary(leader, activeTiers);
    els.spot1Sub.innerHTML = `<strong>${leader.total} ${leader.total === 1 ? "trophy" : "trophies"}</strong> · ${escapeHtml(leaderBreakdown)}`;
  } else {
    els.spot1Value.textContent = "—";
    els.spot1Sub.textContent = "No titles for this filter";
  }

  const showLatestInsteadOfMajors = activeTiers.length === 1 || (activeTiers.length > 0 && !state.trophyTiers.has("major"));
  if (showLatestInsteadOfMajors) {
    const latest = [...scopedTournaments].sort((a, b) => (b.end_date || "").localeCompare(a.end_date || ""))[0];
    els.spot2Label.textContent = "Latest Champions";
    if (latest && latest.winners && latest.winners.length > 0) {
      els.spot2Value.innerHTML = renderSpotlightLeadersHtml(latest.winners);
      els.spot2Sub.innerHTML = `<strong>${escapeHtml(latest.tournament)}</strong> · ${escapeHtml(latest.season)}`;
    } else {
      els.spot2Value.textContent = "—";
      els.spot2Sub.textContent = "No tournaments recorded";
    }
  } else {
    const byMajors = [...allRanked].sort((a, b) => b.major - a.major || b.total - a.total || a.name.localeCompare(b.name, "en"));
    const majorKing = byMajors[0];
    els.spot2Label.textContent = "Majors Leader";
    if (majorKing && majorKing.major > 0) {
      const tiedMajors = byMajors.filter((p) => p.major === majorKing.major);
      const showMajors = tiedMajors.length > 1 && tiedMajors.length <= 2 ? tiedMajors : [majorKing];
      els.spot2Value.innerHTML = renderSpotlightLeadersHtml(showMajors);
      els.spot2Sub.innerHTML = `<strong>${majorKing.major} ${majorKing.major === 1 ? "Major" : "Majors"}</strong> · ${majorKing.total} total`;
    } else {
      els.spot2Value.textContent = "—";
      els.spot2Sub.textContent = "No Majors recorded";
    }
  }

  const tierCounts = {
    major: scopedTournaments.filter((t) => t.level === "major").length,
    finals: scopedTournaments.filter((t) => t.level === "finals").length,
    p1: scopedTournaments.filter((t) => t.level === "p1").length,
    p2: scopedTournaments.filter((t) => t.level === "p2").length,
  };

  const yearsAvail = getAvailableTrophyYears(state.category);
  const spanLabel = yearsAvail.length > 1
    ? `Premier Padel ${yearsAvail[yearsAvail.length - 1]}–${yearsAvail[0]}`
    : "Premier Padel";

  els.spot3Label.textContent = state.trophyYear === "all" ? spanLabel : `Season ${state.trophyYear}`;
  els.spot3Value.textContent = `${scopedTournaments.length} ${scopedTournaments.length === 1 ? "tournament" : "tournaments"}`;
  const scopeBreakdown = activeTiers.length === 1
    ? TIER_LABELS[activeTiers[0]]
    : formatTierBreakdownSummary(tierCounts, activeTiers);
  els.spot3Sub.innerHTML = `<strong>${allRanked.length} ${allRanked.length === 1 ? "champion" : "champions"}</strong> · ${escapeHtml(scopeBreakdown)}`;
}

/* ==========================================================================
   Country Ranking Aggregation & Contributors Drawer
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
        code, name: getCountryName(code), totalPoints: 0, playerCount: 0,
        top100Count: 0, rankedCount: 0, pointsDiff: 0, hasPointsDiff: false,
        bestPlayer: null, players: [],
      };
      map.set(code, entry);
    }

    entry.totalPoints += pts;
    entry.playerCount += 1;
    if (isTop100) entry.top100Count += 1;
    if (isRanked) entry.rankedCount += 1;

    entry.players.push({
      id: p.id, name: p.name || "", ranking: rank, points: pts,
      points_diff: hasDiff ? p.points_diff : null, isTop100, isRanked,
    });

    if (hasDiff) {
      entry.pointsDiff += p.points_diff;
      entry.hasPointsDiff = true;
    }

    if (!entry.bestPlayer || rank < entry.bestPlayer.ranking || (rank === entry.bestPlayer.ranking && pts > entry.bestPlayer.points)) {
      entry.bestPlayer = { name: p.name || "", ranking: rank, points: pts };
    }
  }

  for (const entry of map.values()) {
    entry.players.sort((a, b) => b.points - a.points || a.ranking - b.ranking || a.name.localeCompare(b.name, "en"));
  }

  let list = [...map.values()];
  if (sortBy === "top100") {
    list = list.filter((c) => c.top100Count > 0);
    list.sort((a, b) => b.top100Count - a.top100Count || b.totalPoints - a.totalPoints || a.name.localeCompare(b.name, "en"));
  } else if (sortBy === "ranked") {
    list = list.filter((c) => c.rankedCount > 0);
    list.sort((a, b) => b.rankedCount - a.rankedCount || b.totalPoints - a.totalPoints || a.name.localeCompare(b.name, "en"));
  } else {
    list.sort((a, b) => b.totalPoints - a.totalPoints || b.rankedCount - a.rankedCount || a.name.localeCompare(b.name, "en"));
  }

  const getMetric = (c) => sortBy === "top100" ? c.top100Count : sortBy === "ranked" ? c.rankedCount : c.totalPoints;
  const maxMetric = list.length > 0 ? getMetric(list[0]) : 0;
  const grandMetric = sortBy === "top100" ? grandTop100 : sortBy === "ranked" ? grandRanked : grandTotalPoints;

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

async function ensureCountryHistoryData(type, category) {
  const key = `${type}_${category}`;
  if (state.countryHistoryCache[key]) return;
  state.countryHistoryLoading = true;
  try {
    const resp = await fetch(`data/history_countries_${key}.json`);
    state.countryHistoryCache[key] = resp.ok ? await resp.json() : { dates: [], countries: {} };
  } catch {
    state.countryHistoryCache[key] = { dates: [], countries: {} };
  } finally {
    state.countryHistoryLoading = false;
  }
}

function renderCountryEvolutionChartSvg(series, dates, metric, sortMode, isRace, isWomen, countryCode) {
  if (!series || series.length === 0) {
    return '<div class="player-drawer-loading">No weekly snapshot history recorded yet for this country.</div>';
  }

  const W = 640;
  const H = 166;
  const padL = 56;
  const padR = 24;
  const padT = 22;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const vals = series.map((pt) => (metric === "rank" ? pt.rank : (metric === "share" ? pt.share : pt.val)));
  let minV = Math.min(...vals);
  let maxV = Math.max(...vals);

  if (metric === "rank") {
    if (minV === maxV) {
      const pad = Math.max(1, Math.round(minV * 0.15));
      minV = Math.max(1, minV - pad);
      maxV = Math.max(minV + 2, maxV + pad);
    } else {
      const span = maxV - minV;
      minV = Math.max(1, Math.floor(minV - span * 0.15));
      maxV = Math.max(minV + 2, Math.ceil(maxV + span * 0.15));
    }
    if ((maxV - minV) % 2 !== 0) maxV += 1;
  } else if (metric === "share") {
    if (minV === maxV) {
      const pad = Math.max(1.0, Math.round(minV * 0.12 * 10) / 10);
      minV = Math.max(0, Math.round((minV - pad) * 10) / 10);
      maxV = Math.min(100, Math.round((maxV + pad) * 10) / 10);
      if (maxV - minV < 1) maxV = Math.min(100, minV + 2);
    } else {
      const span = maxV - minV;
      minV = Math.max(0, Math.floor((minV - span * 0.15) * 10) / 10);
      maxV = Math.min(100, Math.ceil((maxV + span * 0.15) * 10) / 10);
    }
  } else {
    if (minV === maxV) {
      const pad = sortMode === "points" ? Math.max(50, Math.round(minV * 0.08)) : Math.max(1, Math.round(minV * 0.15));
      minV = Math.max(0, minV - pad);
      maxV = maxV + pad;
    } else {
      const span = maxV - minV;
      minV = Math.max(0, Math.floor(minV - span * 0.12));
      maxV = Math.ceil(maxV + span * 0.12);
    }
    if (sortMode !== "points") {
      if (maxV - minV < 2) maxV = minV + 2;
      if ((maxV - minV) % 2 !== 0) maxV += 1;
    }
  }

  const yRange = Math.max(0.1, maxV - minV);
  const firstDateIdx = series[0].dateIdx;
  const lastDateIdx = series[series.length - 1].dateIdx;
  const xSpan = lastDateIdx - firstDateIdx;

  const toX = (dateIdx) => {
    if (xSpan <= 0) return padL + plotW / 2;
    return padL + ((dateIdx - firstDateIdx) / xSpan) * plotW;
  };
  const toY = (v) => {
    if (metric === "rank") return padT + ((v - minV) / yRange) * plotH;
    return padT + plotH - ((v - minV) / yRange) * plotH;
  };

  const strokeColor = isRace ? "var(--lime)" : (isWomen ? "var(--women)" : "var(--accent)");
  const gradId = `c-evo-grad-${escapeHtml(countryCode)}-${metric}`;
  const unitSuffix = sortMode === "points" ? " pts" : " pl.";

  const coords = series.map((pt) => {
    const dStr = dates[pt.dateIdx] || "";
    const v = metric === "rank" ? pt.rank : (metric === "share" ? pt.share : pt.val);
    return { ...pt, x: toX(pt.dateIdx), y: toY(v), dStr, v };
  });

  const runs = [];
  let curRun = [];
  for (const c of coords) {
    if (curRun.length > 0 && c.dateIdx - curRun[curRun.length - 1].dateIdx > 1) {
      runs.push(curRun);
      curRun = [c];
    } else {
      curRun.push(c);
    }
  }
  if (curRun.length > 0) runs.push(curRun);

  const baselineY = (padT + plotH).toFixed(1);
  const areasHtml = runs
    .filter((r) => r.length >= 2)
    .map((r) => {
      const pathD = `M ${r[0].x.toFixed(1)},${baselineY} L ${r.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" L ")} L ${r[r.length - 1].x.toFixed(1)},${baselineY} Z`;
      return `<path d="${pathD}" fill="url(#${gradId})" />`;
    })
    .join("");

  const linesHtml = runs
    .filter((r) => r.length >= 2)
    .map((r) => {
      const ptsAttr = r.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
      return `<polyline fill="none" stroke="${strokeColor}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${ptsAttr}" />`;
    })
    .join("");

  const gapsHtml = [];
  for (let i = 1; i < runs.length; i++) {
    const prevPt = runs[i - 1][runs[i - 1].length - 1];
    const nextPt = runs[i][0];
    const missingWeeks = nextPt.dateIdx - prevPt.dateIdx - 1;
    const gapLabel = `Absent (${missingWeeks} ${missingWeeks === 1 ? "week" : "weeks"})`;
    gapsHtml.push(
      `<line class="chart-gap-line" x1="${prevPt.x.toFixed(1)}" y1="${prevPt.y.toFixed(1)}" x2="${nextPt.x.toFixed(1)}" y2="${nextPt.y.toFixed(1)}" stroke="${strokeColor}"><title>${escapeHtml(gapLabel)}</title></line>`
    );
  }

  const yTicks = [0, 0.5, 1].map((t) => {
    const y = padT + t * plotH;
    const rawVal = metric === "rank" ? (minV + t * yRange) : (maxV - t * yRange);
    let lbl = "";
    if (metric === "rank") lbl = `#${Math.max(1, Math.round(rawVal))}`;
    else if (metric === "share") lbl = `${rawVal.toFixed(1)}%`;
    else lbl = sortMode === "points" ? formatAxisPoints(rawVal) : String(Math.round(rawVal));
    return { y, lbl };
  });

  const gridHtml = yTicks
    .map(
      (tk) => `
      <line class="chart-grid-line" x1="${padL}" y1="${tk.y.toFixed(1)}" x2="${W - padR}" y2="${tk.y.toFixed(1)}" />
      <text class="chart-axis-text" x="${padL - 8}" y="${(tk.y + 4).toFixed(1)}" text-anchor="end">${escapeHtml(tk.lbl)}</text>
    `
    )
    .join("");

  const minLabelGapPx = 68;
  const xLabelIndices = [0];
  let lastLabelX = coords[0].x;
  for (let i = 1; i < coords.length - 1; i++) {
    if (coords[i].x - lastLabelX >= minLabelGapPx && coords[coords.length - 1].x - coords[i].x >= minLabelGapPx) {
      xLabelIndices.push(i);
      lastLabelX = coords[i].x;
    }
  }
  if (coords.length > 1) xLabelIndices.push(coords.length - 1);

  const xLabelsHtml = xLabelIndices
    .map((i) => {
      const c = coords[i];
      const anchor = i === 0 && coords.length > 1 ? "start" : (i === coords.length - 1 && coords.length > 1 ? "end" : "middle");
      return `<text class="chart-axis-text" x="${c.x.toFixed(1)}" y="${H - 8}" text-anchor="${anchor}">${escapeHtml(formatShortDateAxis(c.dStr))}</text>`;
    })
    .join("");

  const showDirectLabels = coords.length <= 8;
  const dotsHtml = coords
    .map((c, idx) => {
      const valText = metric === "rank"
        ? `#${c.rank}`
        : (metric === "share" ? `${c.share.toFixed(1)}%` : c.val.toLocaleString("en-US"));
      const tooltip = `${formatDisplayDate(c.dStr)} · #${c.rank} · ${c.val.toLocaleString("en-US")}${unitSuffix} · ${c.share.toFixed(1)}%`;
      const lblY = Math.max(14, c.y - 9);
      const anchor = idx === 0 && coords.length > 1 ? "start" : (idx === coords.length - 1 && coords.length > 1 ? "end" : "middle");
      return `
        <g>
          ${showDirectLabels ? `<text class="chart-point-label" x="${c.x.toFixed(1)}" y="${lblY.toFixed(1)}" text-anchor="${anchor}">${escapeHtml(valText)}</text>` : ""}
          <circle
            class="chart-dot"
            cx="${c.x.toFixed(1)}"
            cy="${c.y.toFixed(1)}"
            r="${coords.length <= 12 ? 4.5 : 3.2}"
            fill="${strokeColor}"
            stroke="var(--surface)"
            stroke-width="2"
            data-chart-tip="${escapeHtml(tooltip)}"
          ><title>${escapeHtml(tooltip)}</title></circle>
        </g>
      `;
    })
    .join("");

  return `
    <div class="player-chart-svg-wrap">
      <svg class="player-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Country weekly evolution chart">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${strokeColor}" stop-opacity="0.28" />
            <stop offset="100%" stop-color="${strokeColor}" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        ${gridHtml}
        ${areasHtml}
        ${gapsHtml.join("")}
        ${linesHtml}
        ${xLabelsHtml}
        ${dotsHtml}
      </svg>
    </div>
  `;
}

function renderCountryChartPanel(country) {
  const histKey = `${state.type}_${state.category}`;
  const histData = state.countryHistoryCache[histKey];

  if (!histData && state.countryHistoryLoading) {
    return `<div class="player-chart-box country-chart-box"><div class="player-drawer-loading">Loading country evolution...</div></div>`;
  }

  const dates = histData ? (histData.dates || []) : [];
  const rawRows = histData && histData.countries ? (histData.countries[country.code] || []) : [];
  const sortMode = state.countrySort;

  const series = [];
  for (const r of rawRows) {
    let val, rank, share10;
    if (sortMode === "top100") {
      val = r[4]; rank = r[5]; share10 = r[6];
    } else if (sortMode === "ranked") {
      val = r[7]; rank = r[8]; share10 = r[9];
    } else {
      val = r[1]; rank = r[2]; share10 = r[3];
    }
    if (!rank || rank <= 0) continue;
    series.push({ dateIdx: r[0], val: Number(val) || 0, rank: Number(rank), share: (Number(share10) || 0) / 10 });
  }

  const isRace = state.type === "race";
  const activeMetric = state.countryChartMetric || (isRace ? "points" : "rank");
  const primaryLabel = sortMode === "top100" ? "Top 100" : (sortMode === "ranked" ? "Ranked" : "Points");
  const unitSuffix = sortMode === "points" ? " pts" : " pl.";
  const criteriaTitle = sortMode === "top100" ? "Players in Top 100" : (sortMode === "ranked" ? "Ranked Players" : "Total Points");
  const chartTitle = `${country.name} · ${isRace ? "FIP Race" : "FIP Official"} Evolution`;

  const firstDate = series.length > 0 ? formatDisplayDate(dates[series[0].dateIdx]) : "";
  const lastDate = series.length > 0 ? formatDisplayDate(dates[series[series.length - 1].dateIdx]) : "";
  const peakRank = series.length > 0 ? Math.min(...series.map((p) => p.rank)) : null;
  const peakVal = series.length > 0 ? Math.max(...series.map((p) => p.val)) : null;
  const peakShare = series.length > 0 ? Math.max(...series.map((p) => p.share)) : null;

  const peakBadge = activeMetric === "rank"
    ? (peakRank !== null ? `Peak #${peakRank}` : "")
    : activeMetric === "share"
      ? (peakShare !== null ? `High ${peakShare.toFixed(1)}%` : "")
      : (peakVal !== null ? `High ${peakVal.toLocaleString("en-US")}${unitSuffix}` : "");

  const latestPt = series.length > 0 ? series[series.length - 1] : null;
  const defaultReadout = latestPt
    ? `${formatDisplayDate(dates[latestPt.dateIdx])} · #${latestPt.rank} · ${latestPt.val.toLocaleString("en-US")}${unitSuffix} · ${latestPt.share.toFixed(1)}%`
    : "";

  const ageNote = state.ageValue !== null ? " · All ages" : "";
  const spanText = series.length > 1
    ? `${criteriaTitle} · ${series.length} weekly snapshots (${firstDate} – ${lastDate})${ageNote}`
    : (series.length === 1 ? `${criteriaTitle} · 1 weekly snapshot (${lastDate})${ageNote}` : `${criteriaTitle} · updates every Tuesday`);

  return `
    <div class="player-chart-box country-chart-box">
      <div class="player-chart-header">
        <div class="player-chart-title-wrap">
          <div class="player-chart-title">
            <span>${escapeHtml(chartTitle)}</span>
            ${peakBadge ? `<span class="player-chart-peak">${escapeHtml(peakBadge)}</span>` : ""}
          </div>
          <span class="player-chart-sub">${escapeHtml(spanText)}</span>
        </div>
        <div class="player-chart-controls">
          <span class="player-chart-readout" data-chart-readout>${escapeHtml(defaultReadout)}</span>
          <div class="chart-metric-toggle" role="group" aria-label="Country chart metric">
            <button type="button" class="chart-metric-btn ${activeMetric === "points" ? "active" : ""}" data-country-chart-metric="points">${escapeHtml(primaryLabel)}</button>
            <button type="button" class="chart-metric-btn ${activeMetric === "rank" ? "active" : ""}" data-country-chart-metric="rank">Rank</button>
            <button type="button" class="chart-metric-btn ${activeMetric === "share" ? "active" : ""}" data-country-chart-metric="share">Share %</button>
          </div>
        </div>
      </div>
      ${renderCountryEvolutionChartSvg(series, dates, activeMetric, sortMode, isRace, state.category === "women", country.code)}
    </div>
  `;
}

async function toggleCountryChartView(code) {
  if (state.countryDrawerChart.has(code)) {
    state.countryDrawerChart.delete(code);
    render();
    return;
  }
  state.countryDrawerChart.add(code);
  render();
  await ensureCountryHistoryData(state.type, state.category);
  if (state.view === "countries" && state.expandedCountries.has(code) && state.countryDrawerChart.has(code)) {
    render();
  }
}

function renderContributorsDrawer(country) {
  const isChartMode = state.countryDrawerChart.has(country.code);
  const playersToShow =
    state.countrySort === "top100"
      ? country.players.filter((p) => p.isTop100)
      : country.players.filter((p) => p.isRanked);

  const showFilter = !isChartMode && playersToShow.length > 8;
  const topPlayerPts = playersToShow.length > 0 ? playersToShow[0].points : 0;
  const drawerTotalPts = playersToShow.reduce((acc, p) => acc + p.points, 0);

  const bodyHtml = isChartMode
    ? renderCountryChartPanel(country)
    : `
      <div class="contributors-list-card">
        ${
          showFilter
            ? `<div class="contributors-filter-bar">
                 <div class="contributors-search-wrap">
                   <svg class="input-icon small" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                     <circle cx="11" cy="11" r="7"></circle>
                     <path d="m20 20-3.5-3.5"></path>
                   </svg>
                   <input type="search" class="contributors-filter" placeholder="Filter in ${escapeHtml(country.name)}..." autocomplete="off" />
                 </div>
               </div>`
            : ""
        }
        <div class="contributors-list">
          ${playersToShow
            .map((p, idx) => {
              const pctOfCountry = drawerTotalPts > 0 ? (p.points / drawerTotalPts) * 100 : 0;
              const pctLabel = pctOfCountry >= 0.1 ? `${pctOfCountry.toFixed(1)}%` : (p.points > 0 ? "<0.1%" : "0%");
              const barWidth = topPlayerPts > 0 ? Math.max(p.points > 0 ? 3 : 0, Math.round((p.points / topPlayerPts) * 100)) : 0;
              const globalRankHtml = Number.isFinite(p.ranking)
                ? `<span class="contrib-global-rank" title="World ranking">#${escapeHtml(p.ranking)}</span>`
                : "";

              return `
                <div class="contributor-row" data-player-name="${escapeHtml(normalize(p.name))}">
                  <span class="contrib-pos">${idx + 1}</span>
                  <div class="contrib-name-wrap">
                    <span class="contrib-name">${escapeHtml(p.name)}</span>
                    ${globalRankHtml}
                  </div>
                  <div class="contrib-share" title="Contributes ${pctLabel} of shown points for ${escapeHtml(country.name)}">
                    <div class="contrib-share-track"><div class="contrib-share-fill" style="width:${barWidth}%"></div></div>
                    <span class="contrib-share-pct">${pctLabel}</span>
                  </div>
                  <div class="contrib-points">
                    <span class="contrib-points-val">${p.points.toLocaleString("en-US")}</span><span class="contrib-points-unit">pts</span>
                    ${formatPointsDiff(p.points_diff)}
                  </div>
                </div>
              `;
            })
            .join("")}
          <div class="contributors-empty hidden">No players found matching that name.</div>
        </div>
      </div>
    `;

  return `
    <tr class="country-detail-row" data-detail-for="${escapeHtml(country.code)}">
      <td colspan="${getVisibleColspan("countries")}">
        <div class="contributors-panel">
          <div class="contributors-header">
            <span class="contributors-subtitle">
              ${playersToShow.length.toLocaleString("en-US")} ${playersToShow.length === 1 ? "player" : "players"} · ${drawerTotalPts.toLocaleString("en-US")} pts
            </span>
            <div class="contributors-header-actions">
              <button
                type="button"
                class="country-chart-btn ${isChartMode ? "is-active" : ""}"
                data-country-chart-toggle="${escapeHtml(country.code)}"
                aria-pressed="${isChartMode}"
                aria-label="${isChartMode ? "Show players list" : "Show country evolution chart"}"
                title="${isChartMode ? "Back to players list" : "Show country evolution chart"}"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M3 3v18h18"></path>
                  <path d="m19 9-5 5-4-4-3 3"></path>
                </svg>
                <span class="hide-sm">${isChartMode ? "Players" : "Evolution"}</span>
              </button>
            </div>
          </div>
          <div class="contributors-body">
            ${bodyHtml}
          </div>
        </div>
      </td>
    </tr>
  `;
}

/* ==========================================================================
   Trophies Aggregation, Year Bar & Expandable Player Cabinet
   ========================================================================== */
function getAvailableTrophyYears(category) {
  if (!state.trophiesData) return [];
  const years = new Set();
  for (const t of state.trophiesData.tournaments) {
    if (t.category === category) years.add(String(t.season));
  }
  return [...years].sort((a, b) => Number(b) - Number(a));
}

function buildTrophyLeaderboard(tournaments) {
  const map = new Map();

  for (const t of tournaments) {
    const winners = t.winners || [];
    for (let i = 0; i < winners.length; i++) {
      const w = winners[i];
      const partner = winners[i === 0 ? 1 : 0];
      const pid = String(w.id);

      let entry = map.get(pid);
      if (!entry) {
        entry = {
          id: pid,
          name: w.name || "",
          nationality: (w.nationality || "").trim().toUpperCase(),
          is_retired: Boolean(w.is_retired),
          total: 0,
          major: 0,
          finals: 0,
          p1: 0,
          p2: 0,
          latestDate: "",
          titles: [],
        };
        map.set(pid, entry);
      }

      entry.total += 1;
      if (t.level === "major") entry.major += 1;
      else if (t.level === "finals") entry.finals += 1;
      else if (t.level === "p1") entry.p1 += 1;
      else if (t.level === "p2") entry.p2 += 1;

      if (t.end_date && t.end_date > entry.latestDate) entry.latestDate = t.end_date;

      entry.titles.push({
        key: t.key,
        season: t.season,
        tournament: t.tournament,
        level: t.level,
        end_date: t.end_date || "",
        partner: partner ? partner.name : "",
        runners_up: t.runners_up || [],
        score: t.score || "",
      });
    }
  }

  const list = [...map.values()];
  for (const entry of list) {
    entry.titles.sort((a, b) => b.end_date.localeCompare(a.end_date) || b.season - a.season || a.tournament.localeCompare(b.tournament, "en"));
  }

  list.sort((a, b) =>
    b.total - a.total ||
    b.major - a.major ||
    b.finals - a.finals ||
    b.p1 - a.p1 ||
    b.p2 - a.p2 ||
    b.latestDate.localeCompare(a.latestDate) ||
    a.name.localeCompare(b.name, "en")
  );

  let prevSig = "";
  let currentRank = 0;
  return list.map((item, idx) => {
    const sig = `${item.total}|${item.major}|${item.finals}|${item.p1}|${item.p2}`;
    if (sig !== prevSig) {
      currentRank = idx + 1;
      prevSig = sig;
    }
    return { ...item, rank: currentRank };
  });
}

function renderTrophyCabinetDrawer(player) {
  const showFilter = player.titles.length > 8;
  const rowsHtml = player.titles
    .map((t) => {
      const runnersFull = t.runners_up && t.runners_up.length ? `vs. ${t.runners_up.join(" / ")}` : "";
      const runnersCompact = t.runners_up && t.runners_up.length
        ? `vs. ${t.runners_up.map(formatCompactName).join(" / ")}`
        : "";
      const partnerFull = t.partner ? `With ${t.partner}` : "";
      const partnerCompact = t.partner ? `w/ ${formatCompactName(t.partner)}` : "";
      const searchBlob = normalize(`${t.tournament} ${t.season} ${t.level} ${t.partner} ${runnersFull}`);
      const fullTier = TIER_LABELS[t.level] || t.level;
      const shortTier = TIER_SHORT_LABELS[t.level] || fullTier;
      return `
        <div class="trophy-item-row" data-trophy-search="${escapeHtml(searchBlob)}">
          <span class="trophy-year-tag">${escapeHtml(t.season)}</span>
          <span class="tier-badge tier-${escapeHtml(t.level)}"><span class="hide-sm">${escapeHtml(fullTier)}</span><span class="show-sm">${escapeHtml(shortTier)}</span></span>
          <div class="trophy-event-col">
            <span class="trophy-event-name" title="${escapeHtml(t.tournament)}">${escapeHtml(t.tournament)}</span>
            ${runnersFull ? `<span class="trophy-event-sub hide-sm">${escapeHtml(runnersFull)}</span>` : ""}
          </div>
          <span class="trophy-partner-col hide-sm">${escapeHtml(partnerFull)}</span>
          <span class="trophy-score-col">${escapeHtml(t.score || "—")}</span>
          <div class="trophy-mobile-details show-sm">
            ${partnerCompact ? `<span class="trophy-mobile-partner" title="${escapeHtml(partnerFull)}">${escapeHtml(partnerCompact)}</span>` : ""}
            ${runnersCompact ? `<span class="trophy-mobile-vs" title="${escapeHtml(runnersFull)}">${escapeHtml(runnersCompact)}</span>` : ""}
          </div>
        </div>
      `;
    })
    .join("");

  return `
    <tr class="trophy-detail-row" data-detail-for="${escapeHtml(player.id)}">
      <td colspan="${getVisibleColspan("trophies")}">
        <div class="trophy-cabinet-panel">
          <div class="trophy-cabinet-header">
            <span class="trophy-cabinet-subtitle">
              ${player.total} ${player.total === 1 ? "title" : "titles"} · ${escapeHtml(
                (state.trophyTiers.size > 0 && state.trophyTiers.size < TIER_ORDER.length
                  ? TIER_ORDER.filter((t) => state.trophyTiers.has(t))
                  : TIER_ORDER
                ).map((t) => `${player[t]} ${TIER_LABELS[t]}`).join(" · ")
              )}
            </span>
            ${
              showFilter
                ? `<div class="contributors-search-wrap">
                     <svg class="input-icon small" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                       <circle cx="11" cy="11" r="7"></circle>
                       <path d="m20 20-3.5-3.5"></path>
                     </svg>
                     <input type="search" class="trophy-drawer-filter" placeholder="Filter tournament, year or partner..." autocomplete="off" />
                   </div>`
                : ""
            }
          </div>
          <div class="trophy-cabinet-list">
            ${rowsHtml}
            <div class="contributors-empty hidden">No trophies found matching that search.</div>
          </div>
        </div>
      </td>
    </tr>
  `;
}


/* ==========================================================================
   Earnings Aggregation, Spotlight, Drawer & View Rendering
   ========================================================================== */
function buildEarningsLeaderboard(data, category, yearFilter, activeTiersSet) {
  const tournaments = data.tournaments || [];
  const playersMeta = data.players || {};
  const entries = data.entries || [];
  const hasTierFilter = activeTiersSet.size > 0 && activeTiersSet.size < TIER_ORDER.length;

  const allowedTournamentIndices = new Set();
  const scopedTournaments = [];
  for (let i = 0; i < tournaments.length; i++) {
    const t = tournaments[i];
    if (t.c !== category) continue;
    if (yearFilter !== "all" && String(t.s) !== yearFilter) continue;
    if (hasTierFilter && !activeTiersSet.has(t.l)) continue;
    allowedTournamentIndices.add(i);
    scopedTournaments.push(t);
  }

  const map = new Map();
  let grandTotalEur = 0;
  let bestSingle = null;

  for (const row of entries) {
    const [tIdx, pidRaw, roundCode, amountEur, partnerName] = row;
    if (!allowedTournamentIndices.has(tIdx)) continue;
    const t = tournaments[tIdx];
    const pid = String(pidRaw);
    const meta = playersMeta[pid] || {};
    const amt = Number(amountEur) || 0;
    if (amt <= 0) continue;

    grandTotalEur += amt;

    let entry = map.get(pid);
    if (!entry) {
      entry = {
        id: pid,
        name: meta.n || `Player #${pid}`,
        nationality: (meta.nat || "").trim().toUpperCase(),
        is_retired: Boolean(meta.ret),
        total: 0,
        events: 0,
        avg: 0,
        bestRound: roundCode,
        bestRoundOrder: ROUND_ORDER[roundCode] || 0,
        bestAmount: 0,
        latestDate: "",
        items: [],
      };
      map.set(pid, entry);
    }

    entry.total += amt;
    entry.events += 1;
    if ((ROUND_ORDER[roundCode] || 0) > entry.bestRoundOrder) {
      entry.bestRoundOrder = ROUND_ORDER[roundCode] || 0;
      entry.bestRound = roundCode;
    }
    if (amt > entry.bestAmount) entry.bestAmount = amt;
    if (t.d && t.d > entry.latestDate) entry.latestDate = t.d;

    entry.items.push({
      season: t.s,
      tournament: t.n,
      level: t.l,
      end_date: t.d || "",
      round: roundCode,
      amount: amt,
      partner: partnerName || "",
    });

    if (!bestSingle || amt > bestSingle.amount) {
      bestSingle = {
        amount: amt,
        tournament: t.n,
        season: t.s,
        round: roundCode,
        players: [{ name: entry.name, nationality: entry.nationality }],
      };
    } else if (amt === bestSingle.amount && bestSingle.tournament === t.n && bestSingle.season === t.s) {
      if (bestSingle.players.length < 2 && !bestSingle.players.some((p) => p.name === entry.name)) {
        bestSingle.players.push({ name: entry.name, nationality: entry.nationality });
      }
    }
  }

  const list = [...map.values()];
  for (const item of list) {
    item.avg = item.events > 0 ? Math.round(item.total / item.events) : 0;
    item.items.sort((a, b) => b.end_date.localeCompare(a.end_date) || b.amount - a.amount || a.tournament.localeCompare(b.tournament, "en"));
  }

  list.sort((a, b) =>
    b.total - a.total ||
    b.bestRoundOrder - a.bestRoundOrder ||
    b.events - a.events ||
    a.name.localeCompare(b.name, "en")
  );

  let prevTotal = -1;
  let currentRank = 0;
  const ranked = list.map((item, idx) => {
    if (item.total !== prevTotal) {
      currentRank = idx + 1;
      prevTotal = item.total;
    }
    return { ...item, rank: currentRank };
  });

  return { ranked, scopedTournaments, grandTotalEur, bestSingle };
}

function renderEarningsSpotlight(allRanked, scopedTournaments, grandTotalEur, bestSingle) {
  const leader = allRanked[0];
  els.spot1Label.textContent = "Top Earner";
  if (leader) {
    const tied = allRanked.filter((p) => p.total === leader.total);
    const showList = tied.length > 1 && tied.length <= 2 ? tied : [leader];
    els.spot1Value.innerHTML = renderSpotlightLeadersHtml(showList);
    els.spot1Sub.innerHTML = `<strong>${escapeHtml(formatEur(leader.total))}</strong> · ${leader.events} ${leader.events === 1 ? "event" : "events"} (${escapeHtml(formatEurCompact(leader.avg))}/ev.)`;
  } else {
    els.spot1Value.textContent = "—";
    els.spot1Sub.textContent = "No earnings recorded for this filter";
  }

  els.spot2Label.textContent = "Top Single Payout";
  if (bestSingle) {
    els.spot2Value.innerHTML = `<span>${escapeHtml(formatEur(bestSingle.amount))}</span>`;
    const winnersNames = bestSingle.players.map((p) => formatCompactName(p.name)).join(" · ");
    els.spot2Sub.innerHTML = `<strong>${escapeHtml(bestSingle.tournament)} ${escapeHtml(bestSingle.season)}</strong> · ${escapeHtml(winnersNames)}`;
  } else {
    els.spot2Value.textContent = "—";
    els.spot2Sub.textContent = "No data";
  }

  const yearsAvail = getAvailableEventYears(state.category);
  const spanLabel = yearsAvail.length > 1
    ? `Prize Pool ${yearsAvail[yearsAvail.length - 1]}–${yearsAvail[0]}`
    : "Premier Padel Prize Pool";

  els.spot3Label.textContent = state.trophyYear === "all" ? spanLabel : `Season ${state.trophyYear} Pool`;
  els.spot3Value.textContent = formatEur(grandTotalEur);
  els.spot3Sub.innerHTML = `<strong>${scopedTournaments.length} ${scopedTournaments.length === 1 ? "tournament" : "tournaments"}</strong> · ${allRanked.length.toLocaleString("en-US")} players`;
}

function renderEarningsDrawer(player) {
  const showFilter = player.items.length > 8;
  const rowsHtml = player.items
    .map((item) => {
      const fullTier = TIER_LABELS[item.level] || item.level;
      const shortTier = TIER_SHORT_LABELS[item.level] || fullTier;
      const partnerFull = item.partner ? `With ${item.partner}` : "";
      const partnerCompact = item.partner ? `w/ ${formatCompactName(item.partner)}` : "";
      const roundFull = ROUND_LABELS[item.round] || item.round;
      const searchBlob = normalize(`${item.tournament} ${item.season} ${item.level} ${item.partner} ${roundFull}`);
      return `
        <div class="earnings-item-row" data-earnings-search="${escapeHtml(searchBlob)}">
          <span class="trophy-year-tag">${escapeHtml(item.season)}</span>
          <span class="tier-badge tier-${escapeHtml(item.level)}"><span class="hide-sm">${escapeHtml(fullTier)}</span><span class="show-sm">${escapeHtml(shortTier)}</span></span>
          <div class="trophy-event-col">
            <span class="trophy-event-name" title="${escapeHtml(item.tournament)}">${escapeHtml(item.tournament)}</span>
          </div>
          <span class="trophy-partner-col hide-sm">${escapeHtml(partnerFull)}</span>
          <span class="hide-sm" style="text-align:center">${formatRoundBadge(item.round)}</span>
          <span class="earnings-amount-col">${escapeHtml(formatEur(item.amount))}</span>
          <div class="trophy-mobile-details show-sm">
            ${partnerCompact ? `<span class="trophy-mobile-partner" title="${escapeHtml(partnerFull)}">${escapeHtml(partnerCompact)}</span>` : "<span></span>"}
            <span class="trophy-mobile-vs">${escapeHtml(roundFull)}</span>
          </div>
        </div>
      `;
    })
    .join("");

  return `
    <tr class="earnings-detail-row" data-detail-for="${escapeHtml(player.id)}">
      <td colspan="${getVisibleColspan("earnings")}">
        <div class="trophy-cabinet-panel">
          <div class="trophy-cabinet-header">
            <span class="trophy-cabinet-subtitle">
              ${escapeHtml(formatEur(player.total))} across ${player.events} ${player.events === 1 ? "tournament" : "tournaments"} · Avg ${escapeHtml(formatEur(player.avg))}/event
            </span>
            ${
              showFilter
                ? `<div class="contributors-search-wrap">
                     <svg class="input-icon small" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                       <circle cx="11" cy="11" r="7"></circle>
                       <path d="m20 20-3.5-3.5"></path>
                     </svg>
                     <input type="search" class="earnings-drawer-filter trophy-drawer-filter" placeholder="Filter tournament, year or round..." autocomplete="off" />
                   </div>`
                : ""
            }
          </div>
          <div class="trophy-cabinet-list">
            ${rowsHtml}
            <div class="contributors-empty hidden">No tournaments found matching that search.</div>
          </div>
        </div>
      </td>
    </tr>
  `;
}

function renderEarningsView() {
  const data = state.earningsData;
  if (!data) return;

  renderYearOptions();
  renderTierOptions();

  els.thead.innerHTML = `
    <tr>
      <th class="col-rank" ${ariaSortAttr("ranking")}>${sortHeaderHtml("ranking", '<span class="hide-sm">Pos.</span><span class="show-sm">#</span>')}</th>
      <th class="col-name">Player</th>
      <th class="col-events" ${ariaSortAttr("events")}>${sortHeaderHtml("events", "Events")}</th>
      <th class="col-avg-eur" ${ariaSortAttr("avg")}>${sortHeaderHtml("avg", "Avg / Event")}</th>
      <th class="col-best-round">Best</th>
      <th class="col-earnings-total" ${ariaSortAttr("total")}>${sortHeaderHtml("total", '<span class="hide-sm">Total Earnings</span><span class="show-sm">Earnings</span>')}</th>
    </tr>
  `;

  const { ranked: allRanked, scopedTournaments, grandTotalEur, bestSingle } = buildEarningsLeaderboard(
    data,
    state.category,
    state.trophyYear,
    state.trophyTiers
  );
  buildCountriesList(allRanked);

  const q = normalize(state.search.trim());
  let filtered = allRanked.filter((p) => {
    if (state.country && p.nationality !== state.country) return false;
    if (q) {
      const nameMatch = normalize(p.name).includes(q);
      const tournamentMatch = p.items.some((it) => normalize(`${it.tournament} ${it.season}`).includes(q));
      if (!nameMatch && !tournamentMatch) return false;
    }
    return true;
  });

  if (state.sortBy && state.sortDir) {
    filtered = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (state.sortBy === "ranking") cmp = compareNullableNumber(a.rank, b.rank, state.sortDir);
      else if (state.sortBy === "events") cmp = compareNullableNumber(a.events, b.events, state.sortDir);
      else if (state.sortBy === "avg") cmp = compareNullableNumber(a.avg, b.avg, state.sortDir);
      else if (state.sortBy === "total") cmp = compareNullableNumber(a.total, b.total, state.sortDir);
      return cmp !== 0 ? cmp : (a.rank - b.rank);
    });
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (state.page > totalPages) state.page = totalPages;

  const start = (state.page - 1) * PAGE_SIZE;
  const slice = filtered.slice(start, start + PAGE_SIZE);

  updateHeading(data.updated_at);
  els.metaInfo.textContent = `Updated ${formatDisplayDate(data.updated_at)} · Premier Padel prize money (EUR)`;
  renderEarningsSpotlight(allRanked, scopedTournaments, grandTotalEur, bestSingle);
  renderActiveChips();

  if (slice.length === 0) {
    renderEmptyRow("earnings", "No players match the selected earnings filters.");
  } else {
    els.tbody.innerHTML = slice
      .map((p) => {
        const isExpanded = state.expandedEarningsPlayers.has(p.id);
        const bestShort = ROUND_SHORT_LABELS[p.bestRound] || p.bestRound;
        const mobileSub = `${p.events} ev. · ${formatEurCompact(p.avg)}/ev. · Best: ${bestShort}`;

        const rowHtml = `
      <tr class="earnings-row ${isExpanded ? "is-expanded" : ""}" data-earnings-player-id="${escapeHtml(p.id)}" tabindex="0" aria-expanded="${isExpanded}">
        <td class="col-rank">${formatRankBadge(p.rank)}</td>
        <td>
          <div class="trophy-player-cell">
            <svg class="expand-chevron" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z" clip-rule="evenodd" />
            </svg>
            <div class="trophy-player-stack">
              <div class="trophy-player-line">
                ${p.nationality ? flagImgHtml(p.nationality, "flag-sm") : ""}
                <span class="player-name">${escapeHtml(p.name)}</span>
                ${p.is_retired ? '<span class="retired-tag">Retired</span>' : ""}
              </div>
              <span class="mobile-meta">${escapeHtml(mobileSub)}</span>
            </div>
          </div>
        </td>
        <td class="col-events"><span class="players-pill">${p.events}</span></td>
        <td class="col-avg-eur">${escapeHtml(formatEur(p.avg))}</td>
        <td class="col-best-round">${formatRoundBadge(p.bestRound, true)}</td>
        <td class="col-earnings-total">
          <span class="earnings-total-val">${escapeHtml(formatEur(p.total))}</span>
        </td>
      </tr>
    `;

        return isExpanded ? rowHtml + renderEarningsDrawer(p) : rowHtml;
      })
      .join("");
  }

  renderPagination(totalPages);
  syncUrlFromState();
}

function toggleEarningsPlayerExpand(pid) {
  if (state.expandedEarningsPlayers.has(pid)) state.expandedEarningsPlayers.delete(pid);
  else state.expandedEarningsPlayers.add(pid);
  render();
}

/* ==========================================================================
   Matches (W-L) Aggregation, Spotlight, Drawer & View Rendering
   ========================================================================== */
function formatWinPct(pct) {
  const n = Number(pct);
  if (!Number.isFinite(n)) return "0.0%";
  return `${n.toFixed(1)}%`;
}

function buildMatchesLeaderboard(data, category, yearFilter, activeTiersSet) {
  const tournaments = data.tournaments || [];
  const playersMeta = data.players || {};
  const entries = data.entries || [];
  const hasTierFilter = activeTiersSet.size > 0 && activeTiersSet.size < TIER_ORDER.length;

  const allowedTournamentIndices = new Set();
  const scopedTournaments = [];
  for (let i = 0; i < tournaments.length; i++) {
    const t = tournaments[i];
    if (t.c !== category) continue;
    if (yearFilter !== "all" && String(t.s) !== yearFilter) continue;
    if (hasTierFilter && !activeTiersSet.has(t.l)) continue;
    allowedTournamentIndices.add(i);
    scopedTournaments.push(t);
  }

  const map = new Map();
  let totalPlayerWins = 0;

  for (const row of entries) {
    const [tIdx, pidRaw, wRaw, lRaw, woWRaw, woLRaw, roundCode, partnerName] = row;
    if (!allowedTournamentIndices.has(tIdx)) continue;
    const t = tournaments[tIdx];
    const w = Number(wRaw) || 0;
    const l = Number(lRaw) || 0;
    if (w === 0 && l === 0) continue;

    const woW = Number(woWRaw) || 0;
    const woL = Number(woLRaw) || 0;
    const pid = String(pidRaw);
    const meta = playersMeta[pid] || {};
    totalPlayerWins += w;

    let entry = map.get(pid);
    if (!entry) {
      entry = {
        id: pid,
        name: meta.n || `Player #${pid}`,
        nationality: (meta.nat || "").trim().toUpperCase(),
        is_retired: Boolean(meta.ret),
        wins: 0,
        losses: 0,
        played: 0,
        winPct: 0,
        woWins: 0,
        woLosses: 0,
        events: 0,
        items: [],
      };
      map.set(pid, entry);
    }

    entry.wins += w;
    entry.losses += l;
    entry.played += w + l;
    entry.woWins += woW;
    entry.woLosses += woL;
    entry.events += 1;
    entry.items.push({
      season: t.s,
      tournament: t.n,
      level: t.l,
      end_date: t.d || "",
      wins: w,
      losses: l,
      woWins: woW,
      woLosses: woL,
      round: roundCode || "",
      partner: partnerName || "",
    });
  }

  const list = [...map.values()];
  for (const item of list) {
    item.winPct = item.played > 0 ? (item.wins / item.played) * 100 : 0;
    item.items.sort((a, b) => b.end_date.localeCompare(a.end_date) || b.wins - a.wins || a.tournament.localeCompare(b.tournament, "en"));
  }

  list.sort((a, b) =>
    b.wins - a.wins ||
    b.winPct - a.winPct ||
    a.losses - b.losses ||
    a.name.localeCompare(b.name, "en")
  );

  let prevSig = "";
  let currentRank = 0;
  const ranked = list.map((item, idx) => {
    const sig = `${item.wins}|${item.losses}`;
    if (sig !== prevSig) {
      currentRank = idx + 1;
      prevSig = sig;
    }
    return { ...item, rank: currentRank };
  });

  // Cada partido de parejas aporta 2 victorias individuales -> dividir entre 2
  const totalMatches = Math.round(totalPlayerWins / 2);
  return { ranked, scopedTournaments, totalMatches };
}

function renderMatchesSpotlight(allRanked, scopedTournaments, totalMatches) {
  const leader = allRanked[0];
  els.spot1Label.textContent = "Most Wins";
  if (leader) {
    const tied = allRanked.filter((p) => p.wins === leader.wins && p.losses === leader.losses);
    const showList = tied.length > 1 && tied.length <= 2 ? tied : [leader];
    els.spot1Value.innerHTML = renderSpotlightLeadersHtml(showList);
    els.spot1Sub.innerHTML = `<strong>${leader.wins}W – ${leader.losses}L</strong> · ${escapeHtml(formatWinPct(leader.winPct))} (${leader.played} played)`;
  } else {
    els.spot1Value.textContent = "—";
    els.spot1Sub.textContent = "No matches recorded for this filter";
  }

  const hasTierFilter = state.trophyTiers.size > 0 && state.trophyTiers.size < TIER_ORDER.length;
  let minThreshold = (state.trophyYear === "all" && !hasTierFilter) ? 15 : 6;
  let eligible = allRanked.filter((p) => p.played >= minThreshold);
  if (eligible.length === 0) {
    minThreshold = 3;
    eligible = allRanked.filter((p) => p.played >= minThreshold);
  }
  if (eligible.length === 0) {
    minThreshold = 1;
    eligible = allRanked;
  }

  const byPct = [...eligible].sort((a, b) => b.winPct - a.winPct || b.wins - a.wins || a.name.localeCompare(b.name, "en"));
  const pctLeader = byPct[0];
  els.spot2Label.textContent = "Best Win Rate";
  if (pctLeader) {
    const tiedPct = byPct.filter((p) => Math.abs(p.winPct - pctLeader.winPct) < 0.05 && p.wins === pctLeader.wins);
    const showPct = tiedPct.length > 1 && tiedPct.length <= 2 ? tiedPct : [pctLeader];
    els.spot2Value.innerHTML = renderSpotlightLeadersHtml(showPct);
    const minNote = minThreshold > 1 ? ` · min. ${minThreshold}` : "";
    els.spot2Sub.innerHTML = `<strong>${escapeHtml(formatWinPct(pctLeader.winPct))}</strong> · ${pctLeader.wins}W–${pctLeader.losses}L${minNote}`;
  } else {
    els.spot2Value.textContent = "—";
    els.spot2Sub.textContent = "No data";
  }

  const yearsAvail = getAvailableEventYears(state.category);
  const spanLabel = yearsAvail.length > 1
    ? `Main Draw ${yearsAvail[yearsAvail.length - 1]}–${yearsAvail[0]}`
    : "Premier Padel Main Draw";

  els.spot3Label.textContent = state.trophyYear === "all" ? spanLabel : `Season ${state.trophyYear}`;
  els.spot3Value.textContent = `${totalMatches.toLocaleString("en-US")} ${totalMatches === 1 ? "match" : "matches"}`;
  els.spot3Sub.innerHTML = `<strong>${scopedTournaments.length} ${scopedTournaments.length === 1 ? "tournament" : "tournaments"}</strong> · ${allRanked.length.toLocaleString("en-US")} players`;
}

function renderMatchesDrawer(player) {
  const showFilter = player.items.length > 8;
  const woTotal = (player.woWins || 0) + (player.woLosses || 0);
  const woNote = woTotal > 0 ? ` · ${woTotal} W.O. excl.` : "";
  const rowsHtml = player.items
    .map((item) => {
      const fullTier = TIER_LABELS[item.level] || item.level;
      const shortTier = TIER_SHORT_LABELS[item.level] || fullTier;
      const partnerFull = item.partner ? `With ${item.partner}` : "";
      const partnerCompact = item.partner ? `w/ ${formatCompactName(item.partner)}` : "";
      const roundFull = ROUND_LABELS[item.round] || item.round;
      const searchBlob = normalize(`${item.tournament} ${item.season} ${item.level} ${item.partner} ${roundFull}`);
      return `
        <div class="matches-item-row" data-matches-search="${escapeHtml(searchBlob)}">
          <span class="trophy-year-tag">${escapeHtml(item.season)}</span>
          <span class="tier-badge tier-${escapeHtml(item.level)}"><span class="hide-sm">${escapeHtml(fullTier)}</span><span class="show-sm">${escapeHtml(shortTier)}</span></span>
          <div class="trophy-event-col">
            <span class="trophy-event-name" title="${escapeHtml(item.tournament)}">${escapeHtml(item.tournament)}</span>
          </div>
          <span class="trophy-partner-col hide-sm">${escapeHtml(partnerFull)}</span>
          <span class="hide-sm" style="text-align:center">${formatRoundBadge(item.round)}</span>
          <span class="match-wl-col"><span class="wl-w">${item.wins}W</span><span class="wl-sep">-</span><span class="wl-l">${item.losses}L</span></span>
          <div class="trophy-mobile-details show-sm">
            ${partnerCompact ? `<span class="trophy-mobile-partner" title="${escapeHtml(partnerFull)}">${escapeHtml(partnerCompact)}</span>` : "<span></span>"}
            <span class="trophy-mobile-vs">${escapeHtml(roundFull)}</span>
          </div>
        </div>
      `;
    })
    .join("");

  return `
    <tr class="matches-detail-row" data-detail-for="${escapeHtml(player.id)}">
      <td colspan="${getVisibleColspan("matches")}">
        <div class="trophy-cabinet-panel">
          <div class="trophy-cabinet-header">
            <span class="trophy-cabinet-subtitle">
              ${player.wins}W – ${player.losses}L (${escapeHtml(formatWinPct(player.winPct))}) across ${player.events} ${player.events === 1 ? "tournament" : "tournaments"}${escapeHtml(woNote)}
            </span>
            ${
              showFilter
                ? `<div class="contributors-search-wrap">
                     <svg class="input-icon small" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
                       <circle cx="11" cy="11" r="7"></circle>
                       <path d="m20 20-3.5-3.5"></path>
                     </svg>
                     <input type="search" class="matches-drawer-filter trophy-drawer-filter" placeholder="Filter tournament, year or partner..." autocomplete="off" />
                   </div>`
                : ""
            }
          </div>
          <div class="trophy-cabinet-list">
            ${rowsHtml}
            <div class="contributors-empty hidden">No tournaments found matching that search.</div>
          </div>
        </div>
      </td>
    </tr>
  `;
}

function renderMatchesView() {
  const data = state.matchesData;
  if (!data) return;

  renderYearOptions();
  renderTierOptions();

  els.thead.innerHTML = `
    <tr>
      <th class="col-rank" ${ariaSortAttr("ranking")}>${sortHeaderHtml("ranking", '<span class="hide-sm">Pos.</span><span class="show-sm">#</span>')}</th>
      <th class="col-name">Player</th>
      <th class="col-played" ${ariaSortAttr("played")}>${sortHeaderHtml("played", "Played")}</th>
      <th class="col-wins" ${ariaSortAttr("wins")}>${sortHeaderHtml("wins", "Wins")}</th>
      <th class="col-losses" ${ariaSortAttr("losses")}>${sortHeaderHtml("losses", "Losses")}</th>
      <th class="col-winpct" ${ariaSortAttr("winpct")}>${sortHeaderHtml("winpct", "Win %")}</th>
    </tr>
  `;

  const { ranked: allRanked, scopedTournaments, totalMatches } = buildMatchesLeaderboard(
    data,
    state.category,
    state.trophyYear,
    state.trophyTiers
  );
  buildCountriesList(allRanked);

  const q = normalize(state.search.trim());
  let filtered = allRanked.filter((p) => {
    if (state.country && p.nationality !== state.country) return false;
    if (q) {
      const nameMatch = normalize(p.name).includes(q);
      const tournamentMatch = p.items.some((it) => normalize(`${it.tournament} ${it.season}`).includes(q));
      if (!nameMatch && !tournamentMatch) return false;
    }
    return true;
  });

  if (state.sortBy && state.sortDir) {
    filtered = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (state.sortBy === "ranking") cmp = compareNullableNumber(a.rank, b.rank, state.sortDir);
      else if (state.sortBy === "played") cmp = compareNullableNumber(a.played, b.played, state.sortDir);
      else if (state.sortBy === "wins") cmp = compareNullableNumber(a.wins, b.wins, state.sortDir);
      else if (state.sortBy === "losses") cmp = compareNullableNumber(a.losses, b.losses, state.sortDir);
      else if (state.sortBy === "winpct") cmp = compareNullableNumber(a.winPct, b.winPct, state.sortDir);
      return cmp !== 0 ? cmp : (a.rank - b.rank);
    });
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (state.page > totalPages) state.page = totalPages;

  const start = (state.page - 1) * PAGE_SIZE;
  const slice = filtered.slice(start, start + PAGE_SIZE);

  updateHeading(data.updated_at);
  els.metaInfo.textContent = `Updated ${formatDisplayDate(data.updated_at)} · Main Draw W-L (W.O. excluded)`;
  renderMatchesSpotlight(allRanked, scopedTournaments, totalMatches);
  renderActiveChips();

  if (slice.length === 0) {
    renderEmptyRow("matches", "No players match the selected filters.");
  } else {
    els.tbody.innerHTML = slice
      .map((p) => {
        const isExpanded = state.expandedMatchesPlayers.has(p.id);
        const pctCls = p.winPct >= 70 ? "is-high" : (p.winPct >= 50 ? "is-mid" : "");
        const mobileSub = `${p.played} played · ${p.losses} L · ${p.events} ev.`;

        const rowHtml = `
      <tr class="matches-row ${isExpanded ? "is-expanded" : ""}" data-matches-player-id="${escapeHtml(p.id)}" tabindex="0" aria-expanded="${isExpanded}">
        <td class="col-rank">${formatRankBadge(p.rank)}</td>
        <td>
          <div class="trophy-player-cell">
            <svg class="expand-chevron" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z" clip-rule="evenodd" />
            </svg>
            <div class="trophy-player-stack">
              <div class="trophy-player-line">
                ${p.nationality ? flagImgHtml(p.nationality, "flag-sm") : ""}
                <span class="player-name">${escapeHtml(p.name)}</span>
                ${p.is_retired ? '<span class="retired-tag">Retired</span>' : ""}
              </div>
              <span class="mobile-meta">${escapeHtml(mobileSub)}</span>
            </div>
          </div>
        </td>
        <td class="col-played"><span class="players-pill">${p.played}</span></td>
        <td class="col-wins">
          <span class="match-wins-val">${p.wins}</span>
          <span class="mobile-winpct show-sm">${escapeHtml(formatWinPct(p.winPct))}</span>
        </td>
        <td class="col-losses"><span class="match-losses-val">${p.losses}</span></td>
        <td class="col-winpct"><span class="winpct-pill ${pctCls}">${escapeHtml(formatWinPct(p.winPct))}</span></td>
      </tr>
    `;

        return isExpanded ? rowHtml + renderMatchesDrawer(p) : rowHtml;
      })
      .join("");
  }

  renderPagination(totalPages);
  syncUrlFromState();
}

function toggleMatchesPlayerExpand(pid) {
  if (state.expandedMatchesPlayers.has(pid)) state.expandedMatchesPlayers.delete(pid);
  else state.expandedMatchesPlayers.add(pid);
  render();
}

/* ==========================================================================
   Players Ranking Expandable Drawer (Profile, Premier Padel Stats & SVG Chart)
   ========================================================================== */
function formatSideLabel(side) {
  const s = String(side || "").trim().toLowerCase();
  if (s === "drive" || s === "right") return "Drive";
  if (s === "backhand" || s === "reves" || s === "left") return "Backhand";
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
}

function buildPlayerStatsIndexForCategory(category) {
  const index = new Map();
  const ensure = (pid) => {
    const key = String(pid);
    let rec = index.get(key);
    if (!rec) {
      rec = {
        titles: 0,
        major: 0,
        finals: 0,
        p1: 0,
        p2: 0,
        careerEur: 0,
        seasonEur: 0,
        latestSeason: 0,
        wins: 0,
        losses: 0,
        seasonWins: 0,
        seasonLosses: 0,
        recentEvents: [],
        bySeason: new Map(),
      };
      index.set(key, rec);
    }
    return rec;
  };
  const ensureSeason = (rec, season) => {
    const yr = Number(season) || 0;
    let s = rec.bySeason.get(yr);
    if (!s) {
      s = {
        titles: 0,
        major: 0,
        finals: 0,
        p1: 0,
        p2: 0,
        eur: 0,
        earnEvents: 0,
        wins: 0,
        losses: 0,
        recentEvents: [],
      };
      rec.bySeason.set(yr, s);
    }
    return s;
  };

  if (state.trophiesData && Array.isArray(state.trophiesData.tournaments)) {
    for (const t of state.trophiesData.tournaments) {
      if (t.category !== category) continue;
      for (const w of t.winners || []) {
        const rec = ensure(w.id);
        const sRec = ensureSeason(rec, t.season);
        rec.titles += 1;
        sRec.titles += 1;
        if (t.level === "major") { rec.major += 1; sRec.major += 1; }
        else if (t.level === "finals") { rec.finals += 1; sRec.finals += 1; }
        else if (t.level === "p1") { rec.p1 += 1; sRec.p1 += 1; }
        else if (t.level === "p2") { rec.p2 += 1; sRec.p2 += 1; }
      }
    }
  }

  let latestEarnSeason = 0;
  if (state.earningsData && Array.isArray(state.earningsData.tournaments)) {
    const tList = state.earningsData.tournaments;
    for (const t of tList) {
      if (t.c === category && t.s > latestEarnSeason) latestEarnSeason = t.s;
    }
    for (const row of state.earningsData.entries || []) {
      const [tIdx, pid, roundCode, amt] = row;
      const t = tList[tIdx];
      if (!t || t.c !== category) continue;
      const rec = ensure(pid);
      const sRec = ensureSeason(rec, t.s);
      const eur = Number(amt) || 0;
      rec.careerEur += eur;
      sRec.eur += eur;
      sRec.earnEvents += 1;
      if (t.s === latestEarnSeason) rec.seasonEur += eur;
      rec.latestSeason = latestEarnSeason;
    }
  }

  let latestMatchSeason = 0;
  if (state.matchesData && Array.isArray(state.matchesData.tournaments)) {
    const tList = state.matchesData.tournaments;
    for (const t of tList) {
      if (t.c === category && t.s > latestMatchSeason) latestMatchSeason = t.s;
    }
    for (const row of state.matchesData.entries || []) {
      const [tIdx, pid, w, l, , , roundCode, partner] = row;
      const t = tList[tIdx];
      if (!t || t.c !== category) continue;
      const rec = ensure(pid);
      const sRec = ensureSeason(rec, t.s);
      const wn = Number(w) || 0;
      const ln = Number(l) || 0;
      rec.wins += wn;
      rec.losses += ln;
      sRec.wins += wn;
      sRec.losses += ln;
      if (t.s === latestMatchSeason) {
        rec.seasonWins += wn;
        rec.seasonLosses += ln;
      }
      if (!rec.latestSeason) rec.latestSeason = latestMatchSeason;
      const evObj = {
        season: t.s,
        tournament: t.n,
        level: t.l,
        date: t.d || "",
        round: roundCode || "",
        wins: wn,
        losses: ln,
        partner: partner || "",
      };
      rec.recentEvents.push(evObj);
      sRec.recentEvents.push(evObj);
    }
  }

  for (const rec of index.values()) {
    rec.recentEvents.sort((a, b) => b.date.localeCompare(a.date) || b.season - a.season);
    for (const sRec of rec.bySeason.values()) {
      sRec.recentEvents.sort((a, b) => b.date.localeCompare(a.date));
    }
  }

  state.playerStatsIndex[category] = index;
  return index;
}

async function ensurePlayerDrawerData(type, category) {
  const histKey = `${type}_${category}`;
  const otherType = type === "official" ? "race" : "official";
  const otherKey = `${otherType}_${category}`;

  const tasks = [];
  if (!state.historyCache[histKey]) {
    tasks.push(
      fetch(`data/history_${histKey}.json`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { state.historyCache[histKey] = d || { dates: [], players: {} }; })
        .catch(() => { state.historyCache[histKey] = { dates: [], players: {} }; })
    );
  }
  if (!state.cache[otherKey]) {
    tasks.push(
      fetch(`data/ranking_${otherKey}.json`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d) state.cache[otherKey] = d; })
        .catch(() => {})
    );
  }
  if (!state.trophiesData) {
    tasks.push(
      fetch("data/trophies.json")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d) { state.trophiesData = d; state.playerStatsIndex = { men: null, women: null }; } })
        .catch(() => {})
    );
  }
  if (!state.earningsData) {
    tasks.push(
      fetch("data/earnings.json")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d) { state.earningsData = d; state.playerStatsIndex = { men: null, women: null }; } })
        .catch(() => {})
    );
  }
  if (!state.matchesData) {
    tasks.push(
      fetch("data/matches.json")
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (d) { state.matchesData = d; state.playerStatsIndex = { men: null, women: null }; } })
        .catch(() => {})
    );
  }

  if (tasks.length > 0) {
    state.playerDrawerLoading = true;
    await Promise.all(tasks);
    state.playerDrawerLoading = false;
  }

  if (!state.playerStatsIndex[category]) {
    buildPlayerStatsIndexForCategory(category);
  }
}

function formatAxisPoints(val) {
  const n = Math.round(Number(val) || 0);
  if (Math.abs(n) >= 10000) return `${(n / 1000).toFixed(1)}k`;
  if (Math.abs(n) >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(n);
}

function formatShortDateAxis(dateStr) {
  const m = String(dateStr || "").match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return dateStr || "";
  return `${m[3]}/${m[2]}`;
}

function renderEvolutionChartSvg(series, dates, metric, isRace, isWomen, playerId) {
  if (!series || series.length === 0) {
    return '<div class="player-drawer-loading">No weekly snapshot history recorded yet.</div>';
  }

  const W = 640;
  const H = 166;
  const padL = 52;
  const padR = 24;
  const padT = 22;
  const padB = 30;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const vals = series.map((pt) => (metric === "rank" ? pt[1] : pt[2]));
  let minV = Math.min(...vals);
  let maxV = Math.max(...vals);

  if (metric === "rank") {
    if (minV === maxV) {
      const pad = Math.max(1, Math.round(minV * 0.15));
      minV = Math.max(1, minV - pad);
      maxV = Math.max(minV + 2, maxV + pad);
    } else {
      const span = maxV - minV;
      minV = Math.max(1, Math.floor(minV - span * 0.15));
      maxV = Math.max(minV + 2, Math.ceil(maxV + span * 0.15));
    }
    if ((maxV - minV) % 2 !== 0) maxV += 1;
  } else {
    if (minV === maxV) {
      const pad = Math.max(50, Math.round(minV * 0.08));
      minV = Math.max(0, minV - pad);
      maxV = maxV + pad;
    } else {
      const span = maxV - minV;
      minV = Math.max(0, Math.floor(minV - span * 0.12));
      maxV = Math.ceil(maxV + span * 0.12);
    }
  }

  const yRange = Math.max(1, maxV - minV);
  const firstDateIdx = series[0][0];
  const lastDateIdx = series[series.length - 1][0];
  const xSpan = lastDateIdx - firstDateIdx;

  const toX = (dateIdx) => {
    if (xSpan <= 0) return padL + plotW / 2;
    return padL + ((dateIdx - firstDateIdx) / xSpan) * plotW;
  };
  const toY = (v) => {
    if (metric === "rank") {
      // Invertido: #1 arriba (padT), números mayores abajo (padT + plotH)
      return padT + ((v - minV) / yRange) * plotH;
    }
    return padT + plotH - ((v - minV) / yRange) * plotH;
  };

  const strokeColor = isRace ? "var(--lime)" : (isWomen ? "var(--women)" : "var(--accent)");
  const gradId = `evo-grad-${escapeHtml(playerId)}-${metric}`;

  const coords = series.map((pt) => {
    const dateIdx = pt[0];
    const dStr = dates[dateIdx] || "";
    const rank = pt[1];
    const pts = pt[2];
    const v = metric === "rank" ? rank : pts;
    return { dateIdx, x: toX(dateIdx), y: toY(v), dStr, rank, pts, v };
  });

  // Separar en tramos contiguos para respetar huecos reales (ej. semanas fuera del Top 100 Race)
  const runs = [];
  let curRun = [];
  for (const c of coords) {
    if (curRun.length > 0 && c.dateIdx - curRun[curRun.length - 1].dateIdx > 1) {
      runs.push(curRun);
      curRun = [c];
    } else {
      curRun.push(c);
    }
  }
  if (curRun.length > 0) runs.push(curRun);

  const baselineY = (padT + plotH).toFixed(1);
  const areasHtml = runs
    .filter((r) => r.length >= 2)
    .map((r) => {
      const pathD = `M ${r[0].x.toFixed(1)},${baselineY} L ${r.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" L ")} L ${r[r.length - 1].x.toFixed(1)},${baselineY} Z`;
      return `<path d="${pathD}" fill="url(#${gradId})" />`;
    })
    .join("");

  const linesHtml = runs
    .filter((r) => r.length >= 2)
    .map((r) => {
      const ptsAttr = r.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
      return `<polyline fill="none" stroke="${strokeColor}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" points="${ptsAttr}" />`;
    })
    .join("");

  const gapsHtml = [];
  for (let i = 1; i < runs.length; i++) {
    const prevPt = runs[i - 1][runs[i - 1].length - 1];
    const nextPt = runs[i][0];
    const missingWeeks = nextPt.dateIdx - prevPt.dateIdx - 1;
    const gapLabel = isRace
      ? `Outside Top 100 (${missingWeeks} ${missingWeeks === 1 ? "week" : "weeks"})`
      : `Unranked / absent (${missingWeeks} ${missingWeeks === 1 ? "week" : "weeks"})`;
    gapsHtml.push(
      `<line class="chart-gap-line" x1="${prevPt.x.toFixed(1)}" y1="${prevPt.y.toFixed(1)}" x2="${nextPt.x.toFixed(1)}" y2="${nextPt.y.toFixed(1)}" stroke="${strokeColor}"><title>${escapeHtml(gapLabel)}</title></line>`
    );
  }

  // 3 líneas guía en eje Y (arriba, centro, abajo)
  const yTicks = [0, 0.5, 1].map((t) => {
    const y = padT + t * plotH;
    const rawVal = metric === "rank" ? (minV + t * yRange) : (maxV - t * yRange);
    const lbl = metric === "rank" ? `#${Math.max(1, Math.round(rawVal))}` : formatAxisPoints(rawVal);
    return { y, lbl };
  });

  const gridHtml = yTicks
    .map(
      (tk) => `
      <line class="chart-grid-line" x1="${padL}" y1="${tk.y.toFixed(1)}" x2="${W - padR}" y2="${tk.y.toFixed(1)}" />
      <text class="chart-axis-text" x="${padL - 8}" y="${(tk.y + 4).toFixed(1)}" text-anchor="end">${escapeHtml(tk.lbl)}</text>
    `
    )
    .join("");

  // Etiquetas de fechas en eje X con separación mínima en píxeles para evitar solapamientos con huecos
  const minLabelGapPx = 68;
  const xLabelIndices = [0];
  let lastLabelX = coords[0].x;
  for (let i = 1; i < coords.length - 1; i++) {
    if (coords[i].x - lastLabelX >= minLabelGapPx && coords[coords.length - 1].x - coords[i].x >= minLabelGapPx) {
      xLabelIndices.push(i);
      lastLabelX = coords[i].x;
    }
  }
  if (coords.length > 1) xLabelIndices.push(coords.length - 1);

  const xLabelsHtml = xLabelIndices
    .map((i) => {
      const c = coords[i];
      const anchor = i === 0 && coords.length > 1 ? "start" : (i === coords.length - 1 && coords.length > 1 ? "end" : "middle");
      return `<text class="chart-axis-text" x="${c.x.toFixed(1)}" y="${H - 8}" text-anchor="${anchor}">${escapeHtml(formatShortDateAxis(c.dStr))}</text>`;
    })
    .join("");

  const showDirectLabels = coords.length <= 8;
  const dotsHtml = coords
    .map((c, idx) => {
      const valText = metric === "rank" ? `#${c.rank}` : c.pts.toLocaleString("en-US");
      const tooltip = `${formatDisplayDate(c.dStr)} · #${c.rank} · ${c.pts.toLocaleString("en-US")} pts`;
      const lblY = Math.max(14, c.y - 9);
      const anchor = idx === 0 && coords.length > 1 ? "start" : (idx === coords.length - 1 && coords.length > 1 ? "end" : "middle");
      return `
        <g>
          ${showDirectLabels ? `<text class="chart-point-label" x="${c.x.toFixed(1)}" y="${lblY.toFixed(1)}" text-anchor="${anchor}">${escapeHtml(valText)}</text>` : ""}
          <circle
            class="chart-dot"
            cx="${c.x.toFixed(1)}"
            cy="${c.y.toFixed(1)}"
            r="${coords.length <= 12 ? 4.5 : 3.2}"
            fill="${strokeColor}"
            stroke="var(--surface)"
            stroke-width="2"
            data-chart-tip="${escapeHtml(tooltip)}"
          ><title>${escapeHtml(tooltip)}</title></circle>
        </g>
      `;
    })
    .join("");

  return `
    <div class="player-chart-svg-wrap">
      <svg class="player-chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Weekly evolution chart">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${strokeColor}" stop-opacity="0.28" />
            <stop offset="100%" stop-color="${strokeColor}" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        ${gridHtml}
        ${areasHtml}
        ${gapsHtml.join("")}
        ${linesHtml}
        ${xLabelsHtml}
        ${dotsHtml}
      </svg>
    </div>
  `;
}

function formatBirthdateDisplay(dateStr) {
  const m = String(dateStr || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return dateStr || "";
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function renderPlayerDrawer(player, dataset, natRank, gapText) {
  const pidStr = String(player.id);
  const code = (player.nationality || "").trim().toUpperCase();
  const countryFull = code ? getCountryName(code) : "";
  const sideLabel = formatSideLabel(player.side);
  const bdateLabel = player.birthdate ? formatBirthdateDisplay(player.birthdate) : "";

  const otherType = state.type === "official" ? "race" : "official";
  const otherDataset = state.cache[`${otherType}_${state.category}`];
  const otherEntry = otherDataset
    ? otherDataset.players.find((x) => String(x.id) === pidStr)
    : null;

  const statsIndex = state.playerStatsIndex[state.category];
  const pStats = statsIndex ? statsIndex.get(pidStr) : null;

  const histKey = `${state.type}_${state.category}`;
  const histData = state.historyCache[histKey];
  const dates = histData ? (histData.dates || []) : [];
  const rawSeries = histData && histData.players ? (histData.players[pidStr] || []) : [];

  const activeMetric = state.playerChartMetric || (state.type === "race" ? "points" : "rank");

  const profilePills = [];
  if (code) {
    profilePills.push(
      `<span class="player-meta-pill">${flagImgHtml(code, "flag-sm")}<strong>#${natRank}</strong> ${escapeHtml(countryFull)}</span>`
    );
  }
  if (sideLabel) {
    profilePills.push(`<span class="player-meta-pill">Side: <strong>${escapeHtml(sideLabel)}</strong></span>`);
  }
  if (bdateLabel) {
    const ageNum = Number(player.age);
    const agePart = Number.isFinite(ageNum) && ageNum > 0 ? ` (${ageNum} yrs)` : "";
    profilePills.push(`<span class="player-meta-pill">Born <strong>${escapeHtml(bdateLabel)}</strong>${escapeHtml(agePart)}</span>`);
  }

  const rightPills = [];
  if (otherEntry) {
    const otherLabel = otherType === "race" ? "FIP Race" : "FIP Official";
    const cls = otherType === "race" ? "is-race" : "is-cross";
    rightPills.push(
      `<span class="player-meta-pill ${cls}">${otherLabel}: <strong>#${escapeHtml(otherEntry.ranking)}</strong> · ${Number(otherEntry.points).toLocaleString("en-US")} pts</span>`
    );
  }
  if (gapText) {
    rightPills.push(`<span class="player-meta-pill is-gap">${escapeHtml(gapText)}</span>`);
  }

  let kpiHtml = "";
  const isRaceView = state.type === "race";
  const raceYear = Number(String(dataset.updated_at || "").slice(0, 4)) || new Date().getFullYear();

  const renderFormChips = (eventsList) =>
    eventsList.slice(0, 5).map((ev) => {
      const shortTier = TIER_SHORT_LABELS[ev.level] || ev.level.toUpperCase();
      const rShort = ROUND_SHORT_LABELS[ev.round] || ev.round;
      const cls = ev.round === "W" ? "is-win" : (ev.round === "F" ? "is-final" : (ev.round === "SF" ? "is-sf" : ""));
      const tip = `${ev.season} ${ev.tournament} · ${ROUND_LABELS[ev.round] || ev.round} (${ev.wins}W-${ev.losses}L)${ev.partner ? ` w/ ${ev.partner}` : ""}`;
      return `<span class="form-chip ${cls}" title="${escapeHtml(tip)}">${escapeHtml(shortTier)}·${escapeHtml(rShort)}</span>`;
    }).join("");

  if (isRaceView) {
    const s = pStats ? pStats.bySeason.get(raceYear) : null;
    if (s && (s.titles > 0 || s.eur > 0 || (s.wins + s.losses) > 0)) {
      const seasonPlayed = s.wins + s.losses;
      const winPct = seasonPlayed > 0 ? `${((s.wins / seasonPlayed) * 100).toFixed(1)}%` : "—";
      const tierSub = s.titles > 0
        ? [
            s.major ? `${s.major}MJ` : "",
            s.finals ? `${s.finals}FN` : "",
            s.p1 ? `${s.p1}P1` : "",
            s.p2 ? `${s.p2}P2` : "",
          ].filter(Boolean).join(" · ")
        : `Season ${raceYear}`;
      const earnSub = s.earnEvents > 0
        ? `${s.earnEvents} ${s.earnEvents === 1 ? "event" : "events"} · ${formatEurCompact(Math.round(s.eur / s.earnEvents))}/ev.`
        : `Season ${raceYear}`;
      const formHtml = renderFormChips(s.recentEvents);

      kpiHtml = `
        <div class="player-kpi-grid">
          <div class="player-kpi-card">
            <span class="player-kpi-label">${raceYear} PP Titles</span>
            <span class="player-kpi-value">${s.titles}</span>
            <span class="player-kpi-sub">${escapeHtml(tierSub)}</span>
          </div>
          <div class="player-kpi-card">
            <span class="player-kpi-label">${raceYear} PP Earnings</span>
            <span class="player-kpi-value is-money">${escapeHtml(formatEur(s.eur))}</span>
            <span class="player-kpi-sub">${escapeHtml(earnSub)}</span>
          </div>
          <div class="player-kpi-card">
            <span class="player-kpi-label">${raceYear} Main Draw W–L</span>
            <span class="player-kpi-value">${s.wins}W – ${s.losses}L</span>
            <span class="player-kpi-sub">${escapeHtml(winPct)}${seasonPlayed > 0 ? ` · ${seasonPlayed} played` : ""}</span>
          </div>
          <div class="player-kpi-card">
            <span class="player-kpi-label">${raceYear} Recent Form</span>
            <div class="player-form-chips">${formHtml || '<span class="player-kpi-sub">—</span>'}</div>
          </div>
        </div>
      `;
    }
  } else if (pStats && (pStats.titles > 0 || pStats.careerEur > 0 || (pStats.wins + pStats.losses) > 0)) {
    const totalPlayed = pStats.wins + pStats.losses;
    const winPct = totalPlayed > 0 ? `${((pStats.wins / totalPlayed) * 100).toFixed(1)}%` : "—";
    const yr = pStats.latestSeason || "";
    const tierSub = pStats.titles > 0
      ? [
          pStats.major ? `${pStats.major}MJ` : "",
          pStats.finals ? `${pStats.finals}FN` : "",
          pStats.p1 ? `${pStats.p1}P1` : "",
          pStats.p2 ? `${pStats.p2}P2` : "",
        ].filter(Boolean).join(" · ")
      : "Premier Padel career";

    const formHtml = renderFormChips(pStats.recentEvents);

    kpiHtml = `
      <div class="player-kpi-grid">
        <div class="player-kpi-card">
          <span class="player-kpi-label">Career PP Titles</span>
          <span class="player-kpi-value">${pStats.titles}</span>
          <span class="player-kpi-sub">${escapeHtml(tierSub)}</span>
        </div>
        <div class="player-kpi-card">
          <span class="player-kpi-label">Career PP Earnings</span>
          <span class="player-kpi-value is-money">${escapeHtml(formatEur(pStats.careerEur))}</span>
          <span class="player-kpi-sub">${yr ? `${yr}: ${escapeHtml(formatEur(pStats.seasonEur))}` : "Main Draw EUR"}</span>
        </div>
        <div class="player-kpi-card">
          <span class="player-kpi-label">Career Main Draw W–L</span>
          <span class="player-kpi-value">${pStats.wins}W – ${pStats.losses}L</span>
          <span class="player-kpi-sub">${escapeHtml(winPct)}${yr && (pStats.seasonWins + pStats.seasonLosses) > 0 ? ` · ${yr}: ${pStats.seasonWins}-${pStats.seasonLosses}` : ""}</span>
        </div>
        <div class="player-kpi-card">
          <span class="player-kpi-label">Recent Form</span>
          <div class="player-form-chips">${formHtml || '<span class="player-kpi-sub">—</span>'}</div>
        </div>
      </div>
    `;
  }

  let chartSectionHtml = "";
  if (!histData && state.playerDrawerLoading) {
    chartSectionHtml = `<div class="player-chart-box"><div class="player-drawer-loading">Loading weekly evolution...</div></div>`;
  } else {
    const isRace = state.type === "race";
    const chartTitle = isRace ? "FIP Race Weekly Evolution" : "FIP Official Weekly Evolution";
    const firstDate = rawSeries.length > 0 ? formatDisplayDate(dates[rawSeries[0][0]]) : "";
    const lastDate = rawSeries.length > 0 ? formatDisplayDate(dates[rawSeries[rawSeries.length - 1][0]]) : "";
    const peakRank = rawSeries.length > 0 ? Math.min(...rawSeries.map((pt) => pt[1])) : null;
    const peakPts = rawSeries.length > 0 ? Math.max(...rawSeries.map((pt) => pt[2])) : null;
    const peakBadge = activeMetric === "rank"
      ? (peakRank !== null ? `Peak #${peakRank}` : "")
      : (peakPts !== null ? `High ${peakPts.toLocaleString("en-US")} pts` : "");
    const latestPt = rawSeries.length > 0 ? rawSeries[rawSeries.length - 1] : null;
    const defaultReadout = latestPt
      ? `${formatDisplayDate(dates[latestPt[0]])} · #${latestPt[1]} · ${latestPt[2].toLocaleString("en-US")} pts`
      : "";
    const firstIdx = rawSeries.length > 0 ? rawSeries[0][0] : 0;
    const lastIdx = rawSeries.length > 0 ? rawSeries[rawSeries.length - 1][0] : 0;
    const missingInSpan = rawSeries.length > 1 ? (lastIdx - firstIdx + 1 - rawSeries.length) : 0;
    let spanText = "Updates every Tuesday";
    if (rawSeries.length > 1) {
      const rangePart = isRace && firstIdx > 0
        ? `Top 100 since ${firstDate}`
        : `${firstDate} – ${lastDate}`;
      const gapPart = missingInSpan > 0
        ? ` · ${missingInSpan} ${missingInSpan === 1 ? "wk" : "wks"} ${isRace ? "outside Top 100" : "unranked"}`
        : "";
      spanText = `${rawSeries.length} weekly snapshots · ${rangePart}${gapPart}`;
    } else if (rawSeries.length === 1) {
      spanText = isRace && firstIdx > 0
        ? `Entered Top 100 on ${lastDate} · updates every Tuesday`
        : `1 weekly snapshot (${lastDate}) · updates every Tuesday`;
    }

    chartSectionHtml = `
      <div class="player-chart-box">
        <div class="player-chart-header">
          <div class="player-chart-title-wrap">
            <div class="player-chart-title">
              <span>${chartTitle}</span>
              ${peakBadge ? `<span class="player-chart-peak">${escapeHtml(peakBadge)}</span>` : ""}
            </div>
            <span class="player-chart-sub">${escapeHtml(spanText)}</span>
          </div>
          <div class="player-chart-controls">
            <span class="player-chart-readout" data-chart-readout>${escapeHtml(defaultReadout)}</span>
            <div class="chart-metric-toggle" role="group" aria-label="Chart metric">
              <button type="button" class="chart-metric-btn ${activeMetric === "points" ? "active" : ""}" data-chart-metric="points">Points</button>
              <button type="button" class="chart-metric-btn ${activeMetric === "rank" ? "active" : ""}" data-chart-metric="rank">Rank</button>
            </div>
          </div>
        </div>
        ${renderEvolutionChartSvg(rawSeries, dates, activeMetric, isRace, state.category === "women", pidStr)}
      </div>
    `;
  }

  return `
    <tr class="player-detail-row" data-detail-for="${escapeHtml(pidStr)}">
      <td colspan="${getVisibleColspan("players")}">
        <div class="player-drawer-panel">
          <div class="player-drawer-meta-bar">
            <div class="player-profile-pills">${profilePills.join("")}</div>
            <div class="player-profile-pills">${rightPills.join("")}</div>
          </div>
          ${kpiHtml}
          ${chartSectionHtml}
        </div>
      </td>
    </tr>
  `;
}

async function togglePlayerExpand(pid) {
  const key = String(pid);
  if (state.expandedPlayers.has(key)) {
    state.expandedPlayers.delete(key);
    render();
    return;
  }
  state.expandedPlayers.add(key);
  render();
  await ensurePlayerDrawerData(state.type, state.category);
  if (state.view === "players" && state.expandedPlayers.has(key)) {
    render();
  }
}

/* ==========================================================================
   Skeleton Loader
   ========================================================================== */
function renderSkeletonRows(cols) {
  const rows = [];
  for (let i = 0; i < 8; i++) {
    rows.push(`
      <tr class="skeleton-row" aria-hidden="true">
        <td class="col-rank"><span class="skel" style="width:32px;height:26px"></span></td>
        <td colspan="${Math.max(1, cols - 2)}"><span class="skel" style="width:${52 + (i % 4) * 10}%"></span></td>
        <td class="col-points"><span class="skel" style="width:52px"></span></td>
      </tr>
    `);
  }
  els.tbody.innerHTML = rows.join("");
}

/* ==========================================================================
   Data Loading
   ========================================================================== */
async function loadCurrentData() {
  if (isMatchesActive()) {
    if (!state.matchesData) {
      let skeletonTimer = setTimeout(() => renderSkeletonRows(getVisibleColspan("matches")), 250);
      try {
        const resp = await fetch("data/matches.json");
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        state.matchesData = await resp.json();
      } catch {
        clearTimeout(skeletonTimer);
        els.metaInfo.textContent = "Matches data not generated yet";
        els.tbody.innerHTML = `<tr><td colspan="${getVisibleColspan("matches")}" class="status-cell">
          Could not read <code>data/matches.json</code>. Run <code>python scripts/sync_earnings.py</code> first.
        </td></tr>`;
        return;
      } finally {
        clearTimeout(skeletonTimer);
      }
    }
    render();
    return;
  }

  if (isEarningsActive()) {
    if (!state.earningsData) {
      let skeletonTimer = setTimeout(() => renderSkeletonRows(getVisibleColspan("earnings")), 250);
      try {
        const resp = await fetch("data/earnings.json");
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        state.earningsData = await resp.json();
      } catch {
        clearTimeout(skeletonTimer);
        els.metaInfo.textContent = "Earnings data not generated yet";
        els.tbody.innerHTML = `<tr><td colspan="${getVisibleColspan("earnings")}" class="status-cell">
          Could not read <code>data/earnings.json</code>. Run <code>python scripts/sync_earnings.py</code> (or launch the GitHub Actions workflow) first.
        </td></tr>`;
        return;
      } finally {
        clearTimeout(skeletonTimer);
      }
    }
    render();
    return;
  }

  if (isTrophiesActive()) {
    if (!state.trophiesData) {
      let skeletonTimer = setTimeout(() => renderSkeletonRows(getVisibleColspan("trophies")), 250);
      try {
        const resp = await fetch("data/trophies.json");
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        state.trophiesData = await resp.json();
      } catch {
        clearTimeout(skeletonTimer);
        els.metaInfo.textContent = "Error loading trophies";
        els.tbody.innerHTML = `<tr><td colspan="${getVisibleColspan("trophies")}" class="status-cell">
          Could not read <code>data/trophies.json</code>. Run <code>python scripts/build_premier_seed.py</code> first.
        </td></tr>`;
        return;
      } finally {
        clearTimeout(skeletonTimer);
      }
    }
    render();
    return;
  }

  const key = `${state.type}_${state.category}`;
  if (!state.cache[key]) {
    let skeletonTimer = setTimeout(() => renderSkeletonRows(getVisibleColspan()), 250);
    try {
      const resp = await fetch(`data/ranking_${key}.json`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      state.cache[key] = await resp.json();
    } catch {
      clearTimeout(skeletonTimer);
      els.metaInfo.textContent = "Error loading data";
      els.tbody.innerHTML = `<tr><td colspan="${getVisibleColspan()}" class="status-cell">
        Could not read <code>data/ranking_${key}.json</code>.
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

  document.querySelectorAll(".seg-btn[data-stats-mode]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.statsMode === state.statsMode);
  });

  document.querySelectorAll(".seg-btn[data-category]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.category === state.category);
  });

  document.querySelectorAll(".criteria-pill[data-country-sort]").forEach((btn) => {
    const active = btn.dataset.countrySort === state.countrySort;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-checked", String(active));
  });

  if (state.view === "countries") {
    closeCountryDropdown();
    closeYearDropdown();
    closeTierDropdown();
    els.rankingTypeSegmented.classList.remove("hidden");
    els.statsModeSegmented.classList.add("hidden");
    els.switchersGroup.classList.remove("is-single", "has-stats-modes");
    els.filtersSecondaryInner.classList.remove("has-three-pickers");
    els.countryFilterField.classList.add("hidden");
    els.ageFilterField.classList.remove("hidden");
    els.yearFilterField.classList.add("hidden");
    els.tierFilterField.classList.add("hidden");
    els.criteriaBar.classList.remove("hidden");
    els.search.placeholder = "Search countries...";
  } else if (isPremierEventView()) {
    closeAgeDropdown();
    els.rankingTypeSegmented.classList.add("hidden");
    els.statsModeSegmented.classList.remove("hidden");
    els.switchersGroup.classList.remove("is-single");
    els.switchersGroup.classList.add("has-stats-modes");
    els.filtersSecondaryInner.classList.add("has-three-pickers");
    els.countryFilterField.classList.remove("hidden");
    els.ageFilterField.classList.add("hidden");
    els.yearFilterField.classList.remove("hidden");
    els.tierFilterField.classList.remove("hidden");
    els.criteriaBar.classList.add("hidden");
    els.search.placeholder = isMatchesActive() || isEarningsActive()
      ? "Search player or tournament..."
      : "Search champion or tournament...";
  } else {
    closeYearDropdown();
    closeTierDropdown();
    els.rankingTypeSegmented.classList.remove("hidden");
    els.statsModeSegmented.classList.add("hidden");
    els.switchersGroup.classList.remove("is-single", "has-stats-modes");
    els.filtersSecondaryInner.classList.remove("has-three-pickers");
    els.countryFilterField.classList.remove("hidden");
    els.ageFilterField.classList.remove("hidden");
    els.yearFilterField.classList.add("hidden");
    els.tierFilterField.classList.add("hidden");
    els.criteriaBar.classList.add("hidden");
    els.search.placeholder = "Search players...";
  }

  updateAgeTrigger();
  updateCountryTrigger();
  updateYearTrigger();
  updateTierTrigger();
}

function updateHeading(updatedDate) {
  const catLabel = state.category === "women" ? "Women" : "Men";
  if (isMatchesActive()) {
    const yearSuffix = state.trophyYear === "all" ? "" : ` (${state.trophyYear})`;
    els.pageHeading.innerHTML = `Premier Padel Matches · ${catLabel}${escapeHtml(yearSuffix)}`;
  } else if (isEarningsActive()) {
    const yearSuffix = state.trophyYear === "all" ? "" : ` (${state.trophyYear})`;
    els.pageHeading.innerHTML = `Premier Padel Earnings · ${catLabel}${escapeHtml(yearSuffix)}`;
  } else if (isTrophiesActive()) {
    const yearSuffix = state.trophyYear === "all" ? "" : ` (${state.trophyYear})`;
    els.pageHeading.innerHTML = `Premier Padel Trophies · ${catLabel}${escapeHtml(yearSuffix)}`;
  } else {
    const typeLabel = state.type === "race" ? "FIP Race" : "FIP Official";
    if (state.view === "countries") {
      els.pageHeading.innerHTML = `<span class="hide-sm">Countries Ranking · </span><span class="show-sm">Countries · </span>${typeLabel} · ${catLabel}`;
    } else {
      els.pageHeading.innerHTML = `${typeLabel} Ranking · ${catLabel}`;
    }
  }
  els.metaDate.textContent = formatDisplayDate(updatedDate);
}

function renderEmptyRow(view, message) {
  const hasFilters = Boolean(
    state.search.trim() ||
    ((state.view === "players" || isPremierEventView()) && state.country) ||
    (!isPremierEventView() && state.ageValue !== null) ||
    (isPremierEventView() && (state.trophyYear !== "all" || state.trophyTiers.size > 0))
  );

  els.tbody.innerHTML = `
    <tr>
      <td colspan="${getVisibleColspan(view)}" class="status-cell">
        <div class="empty-state">
          <span>${escapeHtml(message)}</span>
          ${hasFilters ? '<button type="button" class="empty-reset-btn" data-empty-reset>Reset filters</button>' : ""}
        </div>
      </td>
    </tr>
  `;
}

function renderPlayersView(dataset) {
  els.thead.innerHTML = `
    <tr>
      <th class="col-rank" ${ariaSortAttr("ranking")}>${sortHeaderHtml("ranking", '<span class="hide-sm">Rank</span><span class="show-sm">#</span>')}</th>
      <th class="col-name">Name</th>
      <th class="col-country">Nationality</th>
      <th class="col-age" ${ariaSortAttr("age")}>${sortHeaderHtml("age", "Age")}</th>
      <th class="col-diff" ${ariaSortAttr("diff")}>${sortHeaderHtml("diff", "Change")}</th>
      <th class="col-points" ${ariaSortAttr("points")}>${sortHeaderHtml("points", "Points")}</th>
    </tr>
  `;

  const q = normalize(state.search.trim());
  let filtered = dataset.players.filter((p) => {
    if (!matchesAgeFilter(p)) return false;
    if (q && !normalize(p.name).includes(q)) return false;
    if (state.country && (p.nationality || "").trim().toUpperCase() !== state.country) return false;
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

  updateHeading(dataset.updated_at);
  els.metaInfo.textContent = `Updated ${formatDisplayDate(dataset.updated_at)}`;
  renderPlayersSpotlight(dataset.players, filtered);
  renderActiveChips();

  if (slice.length === 0) {
    renderEmptyRow("players", "No players match the selected filters.");
  } else {
    // Calcular ranking nacional (dentro de la categoría/tipo actual) y distancias de puntos
    const natRankMap = new Map();
    const natCounter = new Map();
    for (const pl of dataset.players) {
      const c = (pl.nationality || "").trim().toUpperCase();
      if (!c) continue;
      const next = (natCounter.get(c) || 0) + 1;
      natCounter.set(c, next);
      natRankMap.set(String(pl.id), next);
    }

    const rankToMinPts = new Map();
    const sortedDistinctRanks = [];
    for (const pl of dataset.players) {
      const rk = Number(pl.ranking);
      const pts = Number(pl.points) || 0;
      if (!rankToMinPts.has(rk)) {
        rankToMinPts.set(rk, pts);
        sortedDistinctRanks.push(rk);
      }
    }
    sortedDistinctRanks.sort((a, b) => a - b);

    const getGapText = (pl) => {
      const rk = Number(pl.ranking);
      const pts = Number(pl.points) || 0;
      const idx = sortedDistinctRanks.indexOf(rk);
      if (idx === 0 && sortedDistinctRanks.length > 1) {
        const secondPts = rankToMinPts.get(sortedDistinctRanks[1]) || 0;
        const lead = pts - secondPts;
        return lead > 0 ? `Leader (+${lead.toLocaleString("en-US")} pts)` : "Co-leader";
      }
      if (idx > 0) {
        const prevRank = sortedDistinctRanks[idx - 1];
        const prevPts = rankToMinPts.get(prevRank) || 0;
        const diff = prevPts - pts;
        if (diff > 0) return `-${diff.toLocaleString("en-US")} pts to #${prevRank}`;
      }
      return "";
    };

    const hasPrevSnapshot = Boolean(dataset.previous_snapshot);

    els.tbody.innerHTML = slice
      .map((p) => {
        const pidStr = String(p.id);
        const isExpanded = state.expandedPlayers.has(pidStr);
        const code = (p.nationality || "").trim().toUpperCase();
        const ageNum = Number(p.age);
        const ageMeta = Number.isFinite(ageNum) && ageNum > 0 ? ` · ${ageNum} yrs` : "";
        const rowHtml = `
      <tr class="player-row ${isExpanded ? "is-expanded" : ""}" data-player-id="${escapeHtml(pidStr)}" tabindex="0" aria-expanded="${isExpanded}">
        <td class="col-rank">
          <div class="rank-cell-stack">
            ${formatRankBadge(p.ranking)}
            ${formatMobileRankDiff(p.ranking_diff, hasPrevSnapshot)}
          </div>
        </td>
        <td>
          <div class="player-name-cell">
            <svg class="expand-chevron" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z" clip-rule="evenodd" />
            </svg>
            <div class="player-stack">
              <span class="player-name">${escapeHtml(p.name)}</span>
              <span class="mobile-meta">
                ${code ? `${flagImgHtml(code, "flag-sm")}<span>${escapeHtml(code)}</span>` : "—"}<span>${escapeHtml(ageMeta)}</span>
              </span>
            </div>
          </div>
        </td>
        <td class="col-country">${renderNationality(p.nationality)}</td>
        <td class="col-age">${formatAge(p.age)}</td>
        <td class="col-diff">${formatRankDiff(p.ranking_diff, hasPrevSnapshot)}</td>
        <td class="col-points">
          <span class="points-main">${Number(p.points).toLocaleString("en-US")}</span>
          ${formatPointsDiff(p.points_diff)}
        </td>
      </tr>
    `;
        return isExpanded
          ? rowHtml + renderPlayerDrawer(p, dataset, natRankMap.get(pidStr) || 1, getGapText(p))
          : rowHtml;
      })
      .join("");
  }

  renderPagination(totalPages);
  syncUrlFromState();
}

function renderCountriesView(dataset) {
  const metricHeader = state.countrySort === "top100" ? "Top 100" : state.countrySort === "ranked" ? "Ranked" : "Points";
  const metricHeaderDesktop = state.countrySort === "top100" ? "In Top 100" : state.countrySort === "ranked" ? "Ranked Players" : "Total Points";
  const secondaryHeader = state.countrySort === "points" ? "Players" : "Total Points";

  els.thead.innerHTML = `
    <tr>
      <th class="col-rank" ${ariaSortAttr("ranking")}>${sortHeaderHtml("ranking", '<span class="hide-sm">Rank</span><span class="show-sm">#</span>')}</th>
      <th>Country</th>
      <th class="col-players-count" ${ariaSortAttr("secondary")}>${sortHeaderHtml("secondary", secondaryHeader)}</th>
      <th class="col-leader">Top Player</th>
      <th class="col-points col-points-country" ${ariaSortAttr("metric")}>${sortHeaderHtml("metric", `<span class="hide-sm">${metricHeaderDesktop}</span><span class="show-sm">${metricHeader}</span>`)}</th>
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

  updateHeading(dataset.updated_at);
  els.metaInfo.textContent = `Updated ${formatDisplayDate(dataset.updated_at)}`;
  renderCountriesSpotlight(filtered, ageFilteredPlayers);
  renderActiveChips();

  if (slice.length === 0) {
    renderEmptyRow("countries", "No countries match those filters.");
  } else {
    els.tbody.innerHTML = slice
      .map((c) => {
        const isExpanded = state.expandedCountries.has(c.code);
        const shareText = c.sharePct >= 0.1 ? `${c.sharePct.toFixed(1)}%` : "<0.1%";
        const barWidth = Math.max(2, Math.round(c.barPct));
        const leaderHtml = c.bestPlayer
          ? `<div class="leader-cell"><span class="leader-rank">#${escapeHtml(c.bestPlayer.ranking)}</span><span>${escapeHtml(c.bestPlayer.name)}</span></div>`
          : '<span class="diff-flat">—</span>';

        const mobileCountText =
          state.countrySort === "points"
            ? `${c.rankedCount.toLocaleString("en-US")} pl.`
            : `${c.totalPoints.toLocaleString("en-US")} pts`;

        const mobileCountryName = getMobileCountryName(c.code, c.name);
        const mobileLeaderHtml = c.bestPlayer
          ? `<div class="mobile-country-leader show-sm">
               <span class="mobile-leader-rank">#${escapeHtml(c.bestPlayer.ranking)}</span>
               <span class="mobile-leader-name" title="${escapeHtml(c.bestPlayer.name)}">${escapeHtml(formatMobileLeaderName(c.bestPlayer.name))}</span>
             </div>`
          : '<div class="mobile-country-leader show-sm"><span class="mobile-leader-name">—</span></div>';

        const secondaryCellHtml = `<span class="players-pill">${c.secondaryVal.toLocaleString("en-US")}</span>`;
        const mainMetricValue = c.metricVal.toLocaleString("en-US");
        const diffHtml = state.countrySort === "points" && c.hasPointsDiff ? formatPointsDiff(c.pointsDiff, true) : "";

        const countryRowHtml = `
      <tr class="country-row ${isExpanded ? "is-expanded" : ""}" data-country-code="${escapeHtml(c.code)}" tabindex="0" aria-expanded="${isExpanded}">
        <td class="col-rank">${formatRankBadge(c.rank)}</td>
        <td>
          <div class="country-main-cell">
            <svg class="expand-chevron" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z" clip-rule="evenodd" />
            </svg>
            ${flagImgHtml(c.code, "flag-lg hide-sm")}
            <div class="country-main-stack">
              <div class="country-main-text">
                ${flagImgHtml(c.code, "flag-sm show-sm")}
                <span class="country-main-name" title="${escapeHtml(c.name)}"><span class="hide-sm">${escapeHtml(c.name)}</span><span class="show-sm">${escapeHtml(mobileCountryName)}</span></span>
                <span class="country-code-tag">${escapeHtml(c.code)}</span>
                <span class="mobile-country-count show-sm">· ${escapeHtml(mobileCountText)}</span>
              </div>
              ${mobileLeaderHtml}
            </div>
          </div>
        </td>
        <td class="col-players-count">${secondaryCellHtml}</td>
        <td class="col-leader">${leaderHtml}</td>
        <td class="col-points col-points-country">
          <div class="points-bar-wrap">
            <div class="points-main-row">
              ${diffHtml}
              <span class="points-main">${mainMetricValue}</span>
            </div>
            <div class="points-share-row" title="${shareText} of total">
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

function renderTrophiesView() {
  const data = state.trophiesData;
  if (!data) return;

  renderYearOptions();
  renderTierOptions();

  els.thead.innerHTML = `
    <tr>
      <th class="col-rank" ${ariaSortAttr("ranking")}>${sortHeaderHtml("ranking", '<span class="hide-sm">Pos.</span><span class="show-sm">#</span>')}</th>
      <th class="col-name">Player</th>
      <th class="col-tier" ${ariaSortAttr("major")}>${sortHeaderHtml("major", "Major")}</th>
      <th class="col-tier" ${ariaSortAttr("finals")}>${sortHeaderHtml("finals", "Finals")}</th>
      <th class="col-tier" ${ariaSortAttr("p1")}>${sortHeaderHtml("p1", "P1")}</th>
      <th class="col-tier" ${ariaSortAttr("p2")}>${sortHeaderHtml("p2", "P2")}</th>
      <th class="col-trophy-total" ${ariaSortAttr("total")}>${sortHeaderHtml("total", "Total")}</th>
    </tr>
  `;

  const hasTierFilter = state.trophyTiers.size > 0 && state.trophyTiers.size < TIER_ORDER.length;
  const scopedTournaments = data.tournaments.filter((t) => {
    if (t.category !== state.category) return false;
    if (state.trophyYear !== "all" && String(t.season) !== state.trophyYear) return false;
    if (hasTierFilter && !state.trophyTiers.has(t.level)) return false;
    return true;
  });

  const allRanked = buildTrophyLeaderboard(scopedTournaments);
  buildCountriesList(allRanked);

  const q = normalize(state.search.trim());
  let filtered = allRanked.filter((p) => {
    if (state.country && p.nationality !== state.country) return false;
    if (q) {
      const nameMatch = normalize(p.name).includes(q);
      const tournamentMatch = p.titles.some((t) => normalize(`${t.tournament} ${t.season}`).includes(q));
      if (!nameMatch && !tournamentMatch) return false;
    }
    return true;
  });

  if (state.sortBy && state.sortDir) {
    filtered = [...filtered].sort((a, b) => {
      let cmp = 0;
      if (state.sortBy === "ranking") cmp = compareNullableNumber(a.rank, b.rank, state.sortDir);
      else if (state.sortBy === "major") cmp = compareNullableNumber(a.major, b.major, state.sortDir);
      else if (state.sortBy === "finals") cmp = compareNullableNumber(a.finals, b.finals, state.sortDir);
      else if (state.sortBy === "p1") cmp = compareNullableNumber(a.p1, b.p1, state.sortDir);
      else if (state.sortBy === "p2") cmp = compareNullableNumber(a.p2, b.p2, state.sortDir);
      else if (state.sortBy === "total") cmp = compareNullableNumber(a.total, b.total, state.sortDir);
      return cmp !== 0 ? cmp : (a.rank - b.rank);
    });
  }

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (state.page > totalPages) state.page = totalPages;

  const start = (state.page - 1) * PAGE_SIZE;
  const slice = filtered.slice(start, start + PAGE_SIZE);

  updateHeading(data.updated_at);
  els.metaInfo.textContent = `Updated ${formatDisplayDate(data.updated_at)}`;
  renderTrophiesSpotlight(allRanked, scopedTournaments);
  renderActiveChips();

  if (slice.length === 0) {
    renderEmptyRow("trophies", "No champions match the selected filters.");
  } else {
    els.tbody.innerHTML = slice
      .map((p) => {
        const isExpanded = state.expandedTrophyPlayers.has(p.id);
        const mobileChips = [
          p.major > 0 ? `<span class="mobile-tier-chip tier-major">${p.major} MJ</span>` : "",
          p.finals > 0 ? `<span class="mobile-tier-chip tier-finals">${p.finals} FN</span>` : "",
          p.p1 > 0 ? `<span class="mobile-tier-chip tier-p1">${p.p1} P1</span>` : "",
          p.p2 > 0 ? `<span class="mobile-tier-chip tier-p2">${p.p2} P2</span>` : "",
        ].filter(Boolean).join("");

        const rowHtml = `
      <tr class="trophy-row ${isExpanded ? "is-expanded" : ""}" data-trophy-player-id="${escapeHtml(p.id)}" tabindex="0" aria-expanded="${isExpanded}">
        <td class="col-rank">${formatRankBadge(p.rank)}</td>
        <td>
          <div class="trophy-player-cell">
            <svg class="expand-chevron" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
              <path fill-rule="evenodd" d="M5.23 7.21a.75.75 0 0 1 1.06.02L10 11.168l3.71-3.938a.75.75 0 1 1 1.08 1.04l-4.25 4.5a.75.75 0 0 1-1.08 0l-4.25-4.5a.75.75 0 0 1 .02-1.06Z" clip-rule="evenodd" />
            </svg>
            <div class="trophy-player-stack">
              <div class="trophy-player-line">
                ${p.nationality ? flagImgHtml(p.nationality, "flag-sm") : ""}
                <span class="player-name">${escapeHtml(p.name)}</span>
                ${p.is_retired ? '<span class="retired-tag">Retired</span>' : ""}
              </div>
              <div class="mobile-tier-chips">${mobileChips}</div>
            </div>
          </div>
        </td>
        <td class="col-tier">${formatTierCount(p.major, "major")}</td>
        <td class="col-tier">${formatTierCount(p.finals, "finals")}</td>
        <td class="col-tier">${formatTierCount(p.p1, "p1")}</td>
        <td class="col-tier">${formatTierCount(p.p2, "p2")}</td>
        <td class="col-trophy-total">
          <span class="trophy-total-pill">${p.total}</span>
        </td>
      </tr>
    `;

        return isExpanded ? rowHtml + renderTrophyCabinetDrawer(p) : rowHtml;
      })
      .join("");
  }

  renderPagination(totalPages);
  syncUrlFromState();
}

function toggleCountryExpand(code) {
  if (state.expandedCountries.has(code)) {
    state.expandedCountries.delete(code);
    state.countryDrawerChart.delete(code);
  } else {
    state.expandedCountries.add(code);
  }
  render();
}

function toggleTrophyPlayerExpand(pid) {
  if (state.expandedTrophyPlayers.has(pid)) state.expandedTrophyPlayers.delete(pid);
  else state.expandedTrophyPlayers.add(pid);
  render();
}

function render() {
  if (isMatchesActive()) {
    renderMatchesView();
    return;
  }
  if (isEarningsActive()) {
    renderEarningsView();
    return;
  }
  if (isTrophiesActive()) {
    renderTrophiesView();
    return;
  }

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

els.spotlightGrid.addEventListener("scroll", syncSpotlightDots, { passive: true });
els.spotlightDots.addEventListener("click", (e) => {
  const dot = e.target.closest(".spotlight-dot");
  if (!dot) return;
  const idx = Number(dot.dataset.spotIdx);
  const cards = els.spotlightGrid.querySelectorAll(".spotlight-card");
  if (cards[idx]) cards[idx].scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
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
    state.expandedPlayers.clear();
    state.expandedCountries.clear();
    state.countryDrawerChart.clear();
    state.expandedTrophyPlayers.clear();
    state.expandedEarningsPlayers.clear();
    state.expandedMatchesPlayers.clear();
    syncAllControlsFromState();
    loadCurrentData();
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
    state.countryDrawerChart.clear();
    syncAllControlsFromState();
    render();
  });
});

document.querySelectorAll(".seg-btn[data-type]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (btn.dataset.type === state.type) return;
    state.type = btn.dataset.type;
    state.playerChartMetric = null;
    state.countryChartMetric = null;
    state.page = 1;
    state.expandedPlayers.clear();
    state.expandedCountries.clear();
    state.countryDrawerChart.clear();
    syncAllControlsFromState();
    loadCurrentData();
  });
});

document.querySelectorAll(".seg-btn[data-stats-mode]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const nextMode = btn.dataset.statsMode;
    if (nextMode === state.statsMode) return;
    state.statsMode = nextMode;
    state.sortBy = null;
    state.sortDir = null;
    state.page = 1;
    state.expandedTrophyPlayers.clear();
    state.expandedEarningsPlayers.clear();
    state.expandedMatchesPlayers.clear();
    syncAllControlsFromState();
    loadCurrentData();
  });
});

document.querySelectorAll(".seg-btn[data-category]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (btn.dataset.category === state.category) return;
    state.category = btn.dataset.category;
    state.page = 1;
    state.expandedPlayers.clear();
    state.expandedCountries.clear();
    state.countryDrawerChart.clear();
    state.expandedTrophyPlayers.clear();
    state.expandedEarningsPlayers.clear();
    state.expandedMatchesPlayers.clear();
    syncAllControlsFromState();
    loadCurrentData();
  });
});

els.search.addEventListener("input", (e) => {
  state.search = e.target.value;
  state.page = 1;
  render();
});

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
  } else if (chipKey === "year") {
    selectTrophyYear("all");
  } else if (chipKey === "tier") {
    clearTrophyTiers();
  }
});

els.thead.addEventListener("click", (e) => {
  const btn = e.target.closest(".sort-btn[data-sort-col]");
  if (!btn) return;
  toggleColumnSort(btn.dataset.sortCol);
});

els.tbody.addEventListener("click", (e) => {
  if (e.target.closest("[data-empty-reset]")) {
    resetAllFilters();
    return;
  }
  const metricBtn = e.target.closest(".chart-metric-btn[data-chart-metric]");
  if (metricBtn) {
    e.stopPropagation();
    const nextMetric = metricBtn.dataset.chartMetric;
    if (nextMetric === "points" || nextMetric === "rank") {
      state.playerChartMetric = nextMetric;
      render();
    }
    return;
  }
  const countryChartToggle = e.target.closest("[data-country-chart-toggle]");
  if (countryChartToggle) {
    e.stopPropagation();
    const code = countryChartToggle.dataset.countryChartToggle;
    if (code) toggleCountryChartView(code);
    return;
  }
  const countryMetricBtn = e.target.closest(".chart-metric-btn[data-country-chart-metric]");
  if (countryMetricBtn) {
    e.stopPropagation();
    const nextMetric = countryMetricBtn.dataset.countryChartMetric;
    if (nextMetric === "points" || nextMetric === "rank" || nextMetric === "share") {
      state.countryChartMetric = nextMetric;
      render();
    }
    return;
  }
  if (state.view === "players") {
    const row = e.target.closest("tr.player-row");
    if (row && row.dataset.playerId) togglePlayerExpand(row.dataset.playerId);
    return;
  }
  if (state.view === "countries") {
    const row = e.target.closest("tr.country-row");
    if (row && row.dataset.countryCode) toggleCountryExpand(row.dataset.countryCode);
    return;
  }
  if (isTrophiesActive()) {
    const row = e.target.closest("tr.trophy-row");
    if (row && row.dataset.trophyPlayerId) toggleTrophyPlayerExpand(row.dataset.trophyPlayerId);
    return;
  }
  if (isEarningsActive()) {
    const row = e.target.closest("tr.earnings-row");
    if (row && row.dataset.earningsPlayerId) toggleEarningsPlayerExpand(row.dataset.earningsPlayerId);
    return;
  }
  if (isMatchesActive()) {
    const row = e.target.closest("tr.matches-row");
    if (row && row.dataset.matchesPlayerId) toggleMatchesPlayerExpand(row.dataset.matchesPlayerId);
  }
});

els.tbody.addEventListener("mouseover", (e) => {
  const dot = e.target.closest(".chart-dot[data-chart-tip]");
  if (!dot) return;
  const box = dot.closest(".player-chart-box");
  const readout = box ? box.querySelector("[data-chart-readout]") : null;
  if (readout) readout.textContent = dot.dataset.chartTip;
});

els.tbody.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  if (state.view === "players") {
    const row = e.target.closest("tr.player-row");
    if (!row || !row.dataset.playerId) return;
    e.preventDefault();
    togglePlayerExpand(row.dataset.playerId);
  } else if (state.view === "countries") {
    const row = e.target.closest("tr.country-row");
    if (!row || !row.dataset.countryCode) return;
    e.preventDefault();
    toggleCountryExpand(row.dataset.countryCode);
  } else if (isTrophiesActive()) {
    const row = e.target.closest("tr.trophy-row");
    if (!row || !row.dataset.trophyPlayerId) return;
    e.preventDefault();
    toggleTrophyPlayerExpand(row.dataset.trophyPlayerId);
  } else if (isEarningsActive()) {
    const row = e.target.closest("tr.earnings-row");
    if (!row || !row.dataset.earningsPlayerId) return;
    e.preventDefault();
    toggleEarningsPlayerExpand(row.dataset.earningsPlayerId);
  } else if (isMatchesActive()) {
    const row = e.target.closest("tr.matches-row");
    if (!row || !row.dataset.matchesPlayerId) return;
    e.preventDefault();
    toggleMatchesPlayerExpand(row.dataset.matchesPlayerId);
  }
});

els.tbody.addEventListener("input", (e) => {
  if (e.target.matches(".contributors-filter")) {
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
    return;
  }

  if (e.target.matches(".matches-drawer-filter")) {
    const panel = e.target.closest(".trophy-cabinet-panel");
    if (!panel) return;
    const q = normalize(e.target.value.trim());
    const rows = panel.querySelectorAll(".matches-item-row");
    let visibleCount = 0;
    rows.forEach((row) => {
      const match = !q || (row.dataset.matchesSearch || "").includes(q);
      row.classList.toggle("hidden", !match);
      if (match) visibleCount++;
    });
    const emptyEl = panel.querySelector(".contributors-empty");
    if (emptyEl) emptyEl.classList.toggle("hidden", visibleCount > 0);
    return;
  }

  if (e.target.matches(".earnings-drawer-filter")) {
    const panel = e.target.closest(".trophy-cabinet-panel");
    if (!panel) return;
    const q = normalize(e.target.value.trim());
    const rows = panel.querySelectorAll(".earnings-item-row");
    let visibleCount = 0;
    rows.forEach((row) => {
      const match = !q || (row.dataset.earningsSearch || "").includes(q);
      row.classList.toggle("hidden", !match);
      if (match) visibleCount++;
    });
    const emptyEl = panel.querySelector(".contributors-empty");
    if (emptyEl) emptyEl.classList.toggle("hidden", visibleCount > 0);
    return;
  }

  if (e.target.matches(".trophy-drawer-filter")) {
    const panel = e.target.closest(".trophy-cabinet-panel");
    if (!panel) return;
    const q = normalize(e.target.value.trim());
    const rows = panel.querySelectorAll(".trophy-item-row");
    let visibleCount = 0;
    rows.forEach((row) => {
      const match = !q || (row.dataset.trophySearch || "").includes(q);
      row.classList.toggle("hidden", !match);
      if (match) visibleCount++;
    });
    const emptyEl = panel.querySelector(".contributors-empty");
    if (emptyEl) emptyEl.classList.toggle("hidden", visibleCount > 0);
  }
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

/* Year & Trophy Type Picker Events */
els.yearTrigger.addEventListener("click", () => {
  if (state.yearOpen) closeYearDropdown();
  else openYearDropdown();
});
els.yearClear.addEventListener("click", () => selectTrophyYear("all"));
els.yearOptions.addEventListener("click", (e) => {
  const li = e.target.closest(".country-option[data-year-val]");
  if (li) selectTrophyYear(li.dataset.yearVal || "all");
});

els.tierTrigger.addEventListener("click", () => {
  if (state.tierOpen) closeTierDropdown();
  else openTierDropdown();
});
els.tierClear.addEventListener("click", clearTrophyTiers);
els.tierOptions.addEventListener("click", (e) => {
  e.stopPropagation();
  const li = e.target.closest(".country-option[data-tier-val]");
  if (li) toggleTrophyTier(li.dataset.tierVal || "all");
});
els.tierResetBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  clearTrophyTiers();
});
els.tierCloseBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  closeTierDropdown();
});

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (state.yearOpen) {
    closeYearDropdown();
    els.yearTrigger.focus();
  } else if (state.tierOpen) {
    closeTierDropdown();
    els.tierTrigger.focus();
  }
});

function isEventInside(container, event) {
  if (!container) return false;
  if (typeof event.composedPath === "function" && event.composedPath().includes(container)) {
    return true;
  }
  return container.contains(event.target);
}

/* Global Outside Click & Breakpoint Sync */
document.addEventListener("click", (e) => {
  if (state.countryOpen && !isEventInside(els.countryPicker, e)) closeCountryDropdown();
  if (state.ageOpen && !isEventInside(els.agePicker, e)) closeAgeDropdown();
  if (state.yearOpen && !isEventInside(els.yearPicker, e)) closeYearDropdown();
  if (state.tierOpen && !isEventInside(els.tierPicker, e)) closeTierDropdown();
});

const handleViewportChange = () => {
  const ready =
    isMatchesActive()
      ? state.matchesData
      : isEarningsActive()
        ? state.earningsData
        : isTrophiesActive()
          ? state.trophiesData
          : state.cache[`${state.type}_${state.category}`];
  if (ready) render();
};
if (mobileMediaQuery.addEventListener) mobileMediaQuery.addEventListener("change", handleViewportChange);
else if (mobileMediaQuery.addListener) mobileMediaQuery.addListener(handleViewportChange);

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
readStateFromUrl();
syncAllControlsFromState();
loadCurrentData();
