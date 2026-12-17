const PAGE_SIZE = 50;

const state = {
  type: "official",
  category: "men",
  search: "",
  country: "",
  page: 1,
  cache: {},
  countriesList: [],
  countryQuery: "",
  countryOpen: false,
  highlightedIndex: 0,
};

const els = {
  meta: document.getElementById("meta-info"),
  tbody: document.getElementById("ranking-body"),
  search: document.getElementById("search-input"),
  countryPicker: document.getElementById("country-picker"),
  countryTrigger: document.getElementById("country-trigger"),
  countryTriggerLabel: document.getElementById("country-trigger-label"),
  countryClear: document.getElementById("country-clear"),
  countryDropdown: document.getElementById("country-dropdown"),
  countrySearch: document.getElementById("country-search"),
  countryOptions: document.getElementById("country-options"),
  prev: document.getElementById("prev-page"),
  next: document.getElementById("next-page"),
  pageInfo: document.getElementById("page-info"),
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

function flagImgHtml(code) {
  const clean = String(code || "").trim();
  if (clean.length !== 2) return "";
  const lower = clean.toLowerCase();
  const upper = clean.toUpperCase();
  return `<img class="flag-img" src="https://flagcdn.com/w20/${encodeURIComponent(lower)}.png" srcset="https://flagcdn.com/w40/${encodeURIComponent(lower)}.png 2x" alt="Bandera ${escapeHtml(upper)}" loading="lazy" onerror="this.style.display='none'" />`;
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

/* Searchable Country Selector */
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

/* Data loading & Table rendering */
async function loadDataset() {
  const key = `${state.type}_${state.category}`;
  if (!state.cache[key]) {
    els.tbody.innerHTML = '<tr><td colspan="5" class="status-cell">Cargando ranking...</td></tr>';
    try {
      const resp = await fetch(`data/ranking_${key}.json`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      state.cache[key] = await resp.json();
    } catch {
      els.meta.textContent = "Error al cargar los datos";
      els.tbody.innerHTML = `<tr><td colspan="5" class="status-cell">
        No se pudo leer <code>data/ranking_${key}.json</code>.
      </td></tr>`;
      return;
    }
  }

  buildCountriesList(state.cache[key].players);
  render();
}

function render() {
  const key = `${state.type}_${state.category}`;
  const dataset = state.cache[key];
  if (!dataset) return;

  const q = normalize(state.search);
  const filtered = dataset.players.filter((p) => {
    if (q && !normalize(p.name).includes(q)) return false;
    if (state.country && (p.nationality || "").trim().toUpperCase() !== state.country) return false;
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (state.page > totalPages) state.page = totalPages;

  const start = (state.page - 1) * PAGE_SIZE;
  const slice = filtered.slice(start, start + PAGE_SIZE);

  els.meta.textContent = `Actualizado: ${dataset.updated_at} · ${filtered.length.toLocaleString("es-ES")} jugadores`;

  if (slice.length === 0) {
    els.tbody.innerHTML = '<tr><td colspan="5" class="status-cell">No hay jugadores que coincidan con los filtros.</td></tr>';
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

  els.prev.disabled = state.page <= 1;
  els.next.disabled = state.page >= totalPages;
  els.pageInfo.textContent = `Página ${state.page} de ${totalPages}`;
}

/* Events */
document.querySelectorAll(".seg-btn[data-type]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".seg-btn[data-type]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.type = btn.dataset.type;
    state.page = 1;
    loadDataset();
  });
});

document.querySelectorAll(".seg-btn[data-category]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".seg-btn[data-category]").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    state.category = btn.dataset.category;
    state.page = 1;
    loadDataset();
  });
});

els.search.addEventListener("input", (e) => {
  state.search = e.target.value;
  state.page = 1;
  render();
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
});

els.prev.addEventListener("click", () => {
  if (state.page > 1) {
    state.page--;
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
});

els.next.addEventListener("click", () => {
  state.page++;
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
});

loadDataset();

