const PAGE_SIZE = 50;

const state = {
  type: "official",
  category: "men",
  search: "",
  country: "",
  side: "",
  page: 1,
  cache: {},
};

const els = {
  meta: document.getElementById("meta-info"),
  tbody: document.getElementById("ranking-body"),
  search: document.getElementById("search-input"),
  country: document.getElementById("country-filter"),
  side: document.getElementById("side-filter"),
  prev: document.getElementById("prev-page"),
  next: document.getElementById("next-page"),
  pageInfo: document.getElementById("page-info"),
};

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

function countryFlag(code) {
  if (!code || code.length !== 2) return "";
  return code
    .toUpperCase()
    .replace(/./g, (c) => String.fromCodePoint(127397 + c.charCodeAt(0)));
}

function formatSide(side) {
  if (side === "drive") return "Drive";
  if (side === "reves") return "Revés";
  if (side === "both") return "Ambos";
  return "—";
}

function formatRankDiff(diff) {
  if (diff === null || diff === undefined) return '<span class="diff-flat">—</span>';
  if (diff > 0) return `<span class="diff-up">▲ ${diff}</span>`;
  if (diff < 0) return `<span class="diff-down">▼ ${Math.abs(diff)}</span>`;
  return '<span class="diff-flat">=</span>';
}

function formatPointsDiff(diff) {
  if (diff === null || diff === undefined || diff === 0) return "";
  const cls = diff > 0 ? "diff-up" : "diff-down";
  const sign = diff > 0 ? "+" : "";
  return `<span class="pts-diff ${cls}">${sign}${diff.toLocaleString("es-ES")}</span>`;
}

async function loadDataset() {
  const key = `${state.type}_${state.category}`;
  if (!state.cache[key]) {
    els.tbody.innerHTML = '<tr><td colspan="6" class="status-cell">Cargando ranking...</td></tr>';
    try {
      const resp = await fetch(`data/ranking_${key}.json`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      state.cache[key] = await resp.json();
    } catch (err) {
      els.meta.textContent = "Sin datos cargados todavía";
      els.tbody.innerHTML = `<tr><td colspan="6" class="status-cell">
        No se encontró <code>data/ranking_${key}.json</code>.<br/>
        Ejecuta primero <code>python scripts/sync_rankings.py --test</code> y abre la web con
        <code>python -m http.server -d docs 8000</code>.
      </td></tr>`;
      return;
    }
  }

  populateCountries(state.cache[key].players);
  render();
}

function populateCountries(players) {
  const countries = [...new Set(players.map((p) => p.nationality).filter(Boolean))].sort();
  const prevValue = state.country;

  els.country.innerHTML = '<option value="">Todos los países</option>' +
    countries.map((c) => `<option value="${escapeHtml(c)}">${countryFlag(c)} ${escapeHtml(c)}</option>`).join("");

  if (countries.includes(prevValue)) {
    els.country.value = prevValue;
  } else {
    state.country = "";
    els.country.value = "";
  }
}

function render() {
  const key = `${state.type}_${state.category}`;
  const dataset = state.cache[key];
  if (!dataset) return;

  const q = normalize(state.search);
  const filtered = dataset.players.filter((p) => {
    if (q && !normalize(p.name).includes(q)) return false;
    if (state.country && p.nationality !== state.country) return false;
    if (state.side && p.side !== state.side) return false;
    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (state.page > totalPages) state.page = totalPages;

  const start = (state.page - 1) * PAGE_SIZE;
  const slice = filtered.slice(start, start + PAGE_SIZE);

  els.meta.textContent = `Actualizado: ${dataset.updated_at} · ${filtered.length} jugadores`;

  if (slice.length === 0) {
    els.tbody.innerHTML = '<tr><td colspan="6" class="status-cell">No hay jugadores con esos filtros.</td></tr>';
  } else {
    els.tbody.innerHTML = slice.map((p) => `
      <tr>
        <td class="col-rank">${p.ranking}</td>
        <td class="col-diff">${formatRankDiff(p.ranking_diff)}</td>
        <td>
          <div class="player-cell">
            <span class="avatar">${escapeHtml(initials(p.name))}</span>
            <span>${escapeHtml(p.name)}</span>
          </div>
        </td>
        <td>${p.nationality ? `${countryFlag(p.nationality)} ${escapeHtml(p.nationality)}` : "—"}</td>
        <td>${formatSide(p.side)}</td>
        <td class="col-points">
          ${Number(p.points).toLocaleString("es-ES")}
          ${formatPointsDiff(p.points_diff)}
        </td>
      </tr>
    `).join("");
  }

  els.prev.disabled = state.page <= 1;
  els.next.disabled = state.page >= totalPages;
  els.pageInfo.textContent = `Página ${state.page} de ${totalPages}`;
}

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

els.country.addEventListener("change", (e) => {
  state.country = e.target.value;
  state.page = 1;
  render();
});

els.side.addEventListener("change", (e) => {
  state.side = e.target.value;
  state.page = 1;
  render();
});

els.prev.addEventListener("click", () => {
  if (state.page > 1) { state.page--; render(); window.scrollTo(0, 0); }
});

els.next.addEventListener("click", () => {
  state.page++; render(); window.scrollTo(0, 0);
});

loadDataset();
