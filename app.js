/**
 * NutriRación Pro - Controlador de interfaz e interactividad
 */

(function () {
  const { NUTRIENTS, SPECIES_PROFILES, DEFAULT_INGREDIENTS } = window.NUTRI_DATA;
  const { evaluateRation, optimizeRation, pearsonSquare } = window.NUTRI_SOLVER;

  const STORAGE_INGS = 'nutriracion_ingredients_v1';
  const STORAGE_SAVED = 'nutriracion_saved_v1';
  const STORAGE_PREFS = 'nutriracion_prefs_v1';

  const PALETTE = [
    '#1f5c3f', '#d97706', '#2563eb', '#0d9488', '#7c3aed',
    '#dc2626', '#65a30d', '#0284c7', '#c026d3', '#475569'
  ];

  // Estado principal de la aplicación
  const state = {
    speciesId: SPECIES_PROFILES[0].id,
    basis: SPECIES_PROFILES[0].defaultBasis,
    currency: '$',
    numAnimals: 40,
    intakePerAnimal: SPECIES_PROFILES[0].intakeKgMs,
    batchKg: 1000,
    days: 1,
    ingredients: [],
    requirements: {},
    pctMap: {}, // { ingredientId: pct }
    savedRations: [],
    lastSolverInfo: null,
    dbSearch: '',
    dbCategory: 'all'
  };

  // Utilidades
  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function safeStorageGet(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function safeStorageSet(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // Ignorar si el navegador restringe almacenamiento en file://
    }
  }

  function getProfile() {
    return SPECIES_PROFILES.find(p => p.id === state.speciesId) || SPECIES_PROFILES[0];
  }

  function fmt(num, dec = 2) {
    const v = Number(num);
    if (!Number.isFinite(v)) return '0';
    return v.toLocaleString('es-MX', {
      minimumFractionDigits: dec,
      maximumFractionDigits: dec
    });
  }

  // Inicialización de datos
  function initData() {
    const storedIngs = safeStorageGet(STORAGE_INGS, null);
    state.ingredients = Array.isArray(storedIngs) && storedIngs.length > 0
      ? storedIngs
      : deepClone(DEFAULT_INGREDIENTS);

    const storedSaved = safeStorageGet(STORAGE_SAVED, []);
    state.savedRations = Array.isArray(storedSaved) ? storedSaved : [];

    const prefs = safeStorageGet(STORAGE_PREFS, null);
    if (prefs && prefs.currency) state.currency = prefs.currency;

    applySpeciesProfile(state.speciesId, true);
  }

  function applySpeciesProfile(speciesId, loadPresetMix) {
    state.speciesId = speciesId;
    const profile = getProfile();
    state.basis = profile.defaultBasis;
    state.intakePerAnimal = profile.intakeKgMs;
    state.requirements = deepClone(profile.requirements);
    state.lastSolverInfo = null;

    // Para monogástricos, desactivar ingredientes exclusivos de rumiantes (urea, silaje, henos)
    // pero mantenerlos editables por si el usuario los necesita.
    state.ingredients.forEach(ing => {
      if (profile.group === 'monogastric' && ing.ruminantOnly) {
        ing.active = false;
      } else if (profile.presetMix && profile.presetMix[ing.id] > 0) {
        ing.active = true;
      }
    });

    if (loadPresetMix) {
      state.pctMap = {};
      for (const ing of state.ingredients) {
        state.pctMap[ing.id] = profile.presetMix && profile.presetMix[ing.id] ? profile.presetMix[ing.id] : 0;
      }
    }

    // Ajustar defaults razonables de animales según especie
    if (profile.id.startsWith('aves_')) {
      if (state.numAnimals < 100) state.numAnimals = 1000;
    } else if (profile.id.startsWith('porcino_')) {
      if (state.numAnimals > 500 || state.numAnimals === 40) state.numAnimals = 80;
    } else if (profile.id.startsWith('ovino_')) {
      state.numAnimals = 60;
    } else {
      if (state.numAnimals > 300) state.numAnimals = 40;
    }

    syncInputsFromState();
    renderAll();
  }

  function syncInputsFromState() {
    document.getElementById('speciesSelect').value = state.speciesId;
    document.getElementById('currencySelect').value = state.currency;
    document.getElementById('numAnimalsInput').value = state.numAnimals;
    document.getElementById('intakeInput').value = state.intakePerAnimal;
    document.getElementById('batchKgInput').value = state.batchKg;
    document.getElementById('daysInput').value = state.days;

    document.getElementById('btnBasisBs').classList.toggle('active', state.basis === 'bs');
    document.getElementById('btnBasisTc').classList.toggle('active', state.basis === 'tc');
  }

  // Poblar selector de especies
  function populateSpeciesSelect() {
    const sel = document.getElementById('speciesSelect');
    const groups = {};
    for (const p of SPECIES_PROFILES) {
      if (!groups[p.species]) groups[p.species] = [];
      groups[p.species].push(p);
    }
    sel.innerHTML = Object.entries(groups).map(([species, items]) => `
      <optgroup label="${esc(species)}">
        ${items.map(i => `<option value="${esc(i.id)}">${esc(i.stage)}</option>`).join('')}
      </optgroup>
    `).join('');
  }

  // Cálculos compartidos y renderizado
  function getCurrentEvaluation() {
    return evaluateRation(state.ingredients, state.pctMap, state.basis);
  }

  function renderHeaderContext() {
    const profile = getProfile();
    const isBs = state.basis === 'bs';
    document.getElementById('speciesGroupBadge').textContent =
      profile.group === 'ruminant' ? 'Rumiante' : 'Monogástrico';
    document.getElementById('stageTitleDisplay').textContent = `${profile.species} — ${profile.stage}`;
    document.getElementById('stageNotesDisplay').textContent = profile.notes;

    document.getElementById('intakeBasisLabel').textContent = isBs ? 'kg MS' : 'kg TC';
    document.getElementById('colBasisTag').textContent = isBs ? 'BS' : 'TC';
    document.getElementById('colAltBasisTag').textContent = isBs ? 'TC' : 'BS';
    document.getElementById('sumBasisLabel').textContent = isBs ? 'Base Seca' : 'Tal Cual';
    document.getElementById('nutBasisLabel').textContent = isBs ? 'Base Seca (MS)' : 'Tal Cual (Como Ofrecido)';
    document.getElementById('savedCount').textContent = state.savedRations.length;

    // Print header
    document.getElementById('printMetaLine').textContent =
      `${profile.species} — ${profile.stage} | Base: ${isBs ? 'Base Seca' : 'Tal Cual'} | ${state.numAnimals} animales`;
    document.getElementById('printDate').textContent =
      new Date().toLocaleDateString('es-MX', { year: 'numeric', month: 'short', day: 'numeric' });
  }

  function renderBanners() {
    const profile = getProfile();
    const safetyEl = document.getElementById('safetyBanner');
    const warnings = [];

    // Chequeo de urea / rumiante en monogástricos
    if (profile.group === 'monogastric') {
      const rumUsed = state.ingredients.filter(
        i => i.ruminantOnly && (i.active || (state.pctMap[i.id] || 0) > 0)
      );
      if (rumUsed.length > 0) {
        const hasUrea = rumUsed.some(i => i.id === 'urea' && (state.pctMap[i.id] || 0) > 0);
        warnings.push(
          `<strong>Alerta de especie:</strong> Estás formulando para un monogástrico (${esc(profile.species)}) con ingredientes propios de rumiantes activos/incluidos (${rumUsed.map(i => esc(i.name)).join(', ')}). ${hasUrea ? '¡La urea es tóxica para aves y cerdos!' : ''}`
        );
      }
    }

    // Chequeo de límite máximo de urea en rumiantes
    const ureaPct = state.pctMap['urea'] || 0;
    if (profile.group === 'ruminant' && ureaPct > 1.2) {
      warnings.push(
        `<strong>Precaución con Urea (${ureaPct.toFixed(2)}%):</strong> En rumiantes no se recomienda superar 1.0% - 1.2% de la dieta total en base seca (riesgo de toxicidad por amoníaco si falta adaptación o energía fermentable).`
      );
    }

    if (warnings.length > 0) {
      safetyEl.innerHTML = warnings.map(w => `<div>${w}</div>`).join('');
      safetyEl.classList.remove('hidden');
    } else {
      safetyEl.classList.add('hidden');
    }

    // Banner del optimizador
    const solverEl = document.getElementById('solverBanner');
    const info = state.lastSolverInfo;
    if (!info) {
      solverEl.classList.add('hidden');
      return;
    }

    solverEl.classList.remove('hidden', 'banner-ok', 'banner-warn', 'banner-err');
    if (info.error) {
      solverEl.classList.add('banner-err');
      solverEl.innerHTML = `<strong>No se pudo optimizar:</strong> ${esc(info.error)}`;
    } else if (info.feasible) {
      solverEl.classList.add('banner-ok');
      solverEl.innerHTML =
        `<strong>✦ Óptimo de mínimo costo encontrado:</strong> Se cumplen todas las metas nutricionales y límites de ingredientes con el menor costo posible (${esc(state.currency)}${fmt(info.costPerTonTc, 2)} / Ton Tal Cual).`;
    } else if (info.relaxed) {
      solverEl.classList.add('banner-warn');
      const items = info.diagnostics.map(d =>
        `<li><strong>${esc(d.label)}:</strong> meta ${d.type === 'min' ? '≥' : '≤'} ${fmt(d.target, 2)} ${esc(d.unit)}, máximo acercamiento alcanzado: <strong>${fmt(d.achieved, 2)} ${esc(d.unit)}</strong></li>`
      ).join('');
      solverEl.innerHTML = `
        <strong>Solución de máxima aproximación (con restricciones en conflicto):</strong>
        <span>Con los ingredientes activos y límites Mín/Máx actuales no es matemáticamente posible cumplir el 100% de las metas a la vez. Se calculó la mezcla más cercana:</span>
        <ul>${items}</ul>
      `;
    }
  }

  function renderMixTable(evalRes) {
    const tbody = document.getElementById('mixTableBody');
    const isBs = state.basis === 'bs';

    tbody.innerHTML = state.ingredients.map(ing => {
      const row = evalRes.rows.find(r => r.id === ing.id) || {
        pctInput: 0, pctBs: 0, pctTc: 0
      };
      const pct = state.pctMap[ing.id] || 0;
      const altPct = isBs ? row.pctTc : row.pctBs;
      const kgBatch = (row.pctTc / 100) * state.batchKg;
      const catClass = ing.category.startsWith('Mineral') ? 'cat-Mineral' : `cat-${ing.category}`;

      return `
        <tr data-ing-id="${esc(ing.id)}" class="${ing.active ? '' : 'row-inactive'}">
          <td class="col-check">
            <input type="checkbox" class="chk-active" ${ing.active ? 'checked' : ''} title="Incluir en optimización" />
          </td>
          <td class="ing-name-cell">
            <span class="ing-name">${esc(ing.name)}</span>
            <span class="cat-badge ${catClass}">${esc(ing.category)}</span>
          </td>
          <td class="num">
            <input type="number" class="inline-num inp-price" step="0.005" min="0" value="${ing.pricePerKgTc}" />
          </td>
          <td class="num mono">${fmt(ing.ms, 1)}%</td>
          <td class="num">
            <input type="number" class="inline-num inline-num-sm inp-min" step="0.5" min="0" max="100" value="${ing.minPct}" />
          </td>
          <td class="num">
            <input type="number" class="inline-num inline-num-sm inp-max" step="0.5" min="0" max="100" value="${ing.maxPct}" />
          </td>
          <td>
            <div class="pct-control">
              <input type="range" class="pct-slider" min="0" max="100" step="0.1" value="${pct}" />
              <input type="number" class="inline-num inp-pct" step="0.1" min="0" max="100" value="${Number(pct).toFixed(2)}" />
            </div>
          </td>
          <td class="num mono cell-alt-pct">${fmt(altPct, 2)}%</td>
          <td class="num mono cell-kg-batch">${fmt(kgBatch, 1)} kg</td>
        </tr>
      `;
    }).join('');

    updateMixSumDisplay(evalRes);
  }

  function updateMixRowCellsOnly(evalRes) {
    const isBs = state.basis === 'bs';
    const tbody = document.getElementById('mixTableBody');
    const trs = tbody.querySelectorAll('tr[data-ing-id]');
    trs.forEach(tr => {
      const id = tr.getAttribute('data-ing-id');
      const row = evalRes.rows.find(r => r.id === id);
      if (!row) return;
      const altPct = isBs ? row.pctTc : row.pctBs;
      const kgBatch = (row.pctTc / 100) * state.batchKg;
      tr.querySelector('.cell-alt-pct').textContent = `${fmt(altPct, 2)}%`;
      tr.querySelector('.cell-kg-batch').textContent = `${fmt(kgBatch, 1)} kg`;
    });
    updateMixSumDisplay(evalRes);
  }

  function updateMixSumDisplay(evalRes) {
    const sum = evalRes.totalPctInput;
    document.getElementById('totalPctDisplay').textContent = `${fmt(sum, 2)}%`;
    const badge = document.getElementById('sumBadge');
    badge.classList.remove('ok', 'low', 'high');
    if (Math.abs(sum - 100) <= 0.15) {
      badge.classList.add('ok');
      badge.textContent = 'Exacto 100%';
    } else if (sum < 100) {
      badge.classList.add('low');
      badge.textContent = `Falta ${fmt(100 - sum, 2)}%`;
    } else {
      badge.classList.add('high');
      badge.textContent = `Excede ${fmt(sum - 100, 2)}%`;
    }
  }

  function renderAnalytics(evalRes) {
    const cur = state.currency;
    const isBs = state.basis === 'bs';
    const msFrac = evalRes.rationMsPct > 0 ? evalRes.rationMsPct / 100 : 1;

    // Consumo por animal en BS y en TC
    const intakeTc = isBs ? (state.intakePerAnimal / msFrac) : state.intakePerAnimal;
    const costAnimalDay = intakeTc * evalRes.costPerKgTc;

    document.getElementById('kpiCostTc').textContent = `${cur}${fmt(evalRes.costPerKgTc, 3)}`;
    document.getElementById('kpiCostTon').textContent = `${cur}${fmt(evalRes.costPerTonTc, 2)} / Ton TC`;
    document.getElementById('kpiCostBs').textContent = `${cur}${fmt(evalRes.costPerKgBs, 3)}`;
    document.getElementById('kpiMsPct').textContent = `MS Dieta: ${fmt(evalRes.rationMsPct, 1)}%`;
    document.getElementById('kpiCostAnimal').textContent = `${cur}${fmt(costAnimalDay, 2)}`;
    document.getElementById('kpiIntakeTc').textContent = `${fmt(intakeTc, 2)} kg TC / día`;

    const caP = evalRes.caPRatio;
    const caPEl = document.getElementById('kpiCaP');
    const caPNote = document.getElementById('kpiCaPNote');
    if (caP === null) {
      caPEl.textContent = '—';
      caPNote.textContent = 'Sin fósforo suficiente';
    } else {
      caPEl.textContent = `${fmt(caP, 2)} : 1`;
      const profile = getProfile();
      if (profile.id.startsWith('aves_ponedora')) {
        caPNote.textContent = caP >= 5.0 ? 'Adecuada para postura' : 'Baja para gallina ponedora';
      } else {
        caPNote.textContent = (caP >= 1.3 && caP <= 3.0) ? 'Rango óptimo (1.3 - 3.0 : 1)' : 'Revisar relación Ca:P';
      }
    }

    renderNutrientTable(evalRes);
    renderDonutChart(evalRes);
  }

  function renderNutrientTable(evalRes) {
    const tbody = document.getElementById('nutrientTableBody');
    const activeNuts = evalRes.nutrientsActive;

    tbody.innerHTML = NUTRIENTS.map(nm => {
      const req = state.requirements[nm.key] || { min: 0, max: nm.maxDefault };
      const val = activeNuts[nm.key] || 0;
      const minV = Number(req.min) || 0;
      const maxV = Number(req.max);
      const hasMax = Number.isFinite(maxV) && maxV < nm.maxDefault - 1e-6;

      let status = 'ok';
      let statusLabel = 'Óptimo';
      if (minV > 0 && val < minV - 0.01) {
        status = 'low';
        statusLabel = 'Déficit';
      } else if (hasMax && val > maxV + 0.01) {
        status = 'high';
        statusLabel = 'Exceso';
      }

      // Barra visual proporcional
      const refMax = hasMax ? maxV * 1.15 : Math.max(minV * 1.4, val * 1.2, 1);
      const barPct = Math.min(100, Math.max(0, (val / refMax) * 100));
      const fillClass = status === 'ok' ? 'fill-ok' : (status === 'low' ? 'fill-low' : 'fill-high');

      return `
        <tr data-nut-key="${esc(nm.key)}">
          <td>
            <strong>${esc(nm.label)}</strong>
            <span class="muted"> (${esc(nm.unit)})</span>
          </td>
          <td class="num">
            <input type="number" class="inline-num inline-num-sm inp-req-min" step="${nm.decimals === 2 ? '0.05' : '0.5'}" min="0" value="${req.min ?? 0}" />
          </td>
          <td class="num">
            <div class="nut-val-wrap">
              <strong class="mono">${fmt(val, nm.decimals)}</strong>
              <div class="nut-bar"><div class="nut-bar-fill ${fillClass}" style="width:${barPct.toFixed(1)}%"></div></div>
            </div>
          </td>
          <td class="num">
            <input type="number" class="inline-num inline-num-sm inp-req-max" step="${nm.decimals === 2 ? '0.05' : '0.5'}" min="0" value="${req.max ?? nm.maxDefault}" />
          </td>
          <td><span class="status-pill ${status}">${statusLabel}</span></td>
        </tr>
      `;
    }).join('');
  }

  function renderDonutChart(evalRes) {
    const svgBox = document.getElementById('donutChartContainer');
    const legendBox = document.getElementById('donutLegend');

    const activeRows = evalRes.rows
      .filter(r => r.pctInput > 0.01)
      .sort((a, b) => b.pctInput - a.pctInput);

    if (activeRows.length === 0 || evalRes.totalPctInput <= 0) {
      svgBox.innerHTML = `<svg viewBox="0 0 180 180"><circle cx="90" cy="90" r="64" fill="none" stroke="#e5e9e2" stroke-width="24"/></svg>`;
      legendBox.innerHTML = `<p class="muted">Agrega porcentajes de ingredientes para ver la composición.</p>`;
      return;
    }

    const total = evalRes.totalPctInput;
    const totalCostTc = activeRows.reduce((s, r) => s + r.costContributionPerKgTc, 0);
    const radius = 64;
    const circumference = 2 * Math.PI * radius;
    let offset = 0;

    const slices = activeRows.slice(0, 7);
    if (activeRows.length > 7) {
      const rest = activeRows.slice(7);
      slices.push({
        name: `Otros (${rest.length})`,
        pctInput: rest.reduce((s, r) => s + r.pctInput, 0),
        costContributionPerKgTc: rest.reduce((s, r) => s + r.costContributionPerKgTc, 0)
      });
    }

    const circles = slices.map((s, idx) => {
      const frac = s.pctInput / total;
      const dash = frac * circumference;
      const color = PALETTE[idx % PALETTE.length];
      const el = `<circle cx="90" cy="90" r="${radius}" fill="none" stroke="${color}" stroke-width="24"
        stroke-dasharray="${dash.toFixed(2)} ${(circumference - dash).toFixed(2)}"
        stroke-dashoffset="${(-offset).toFixed(2)}"
        transform="rotate(-90 90 90)" />`;
      offset += dash;
      return el;
    }).join('');

    svgBox.innerHTML = `
      <svg viewBox="0 0 180 180" width="170" height="170">
        ${circles}
        <text x="90" y="85" text-anchor="middle" font-size="11" fill="#5c685f" font-weight="600">Mezcla</text>
        <text x="90" y="103" text-anchor="middle" font-size="16" fill="#1c241e" font-weight="700">${fmt(total, 1)}%</text>
      </svg>
    `;

    legendBox.innerHTML = slices.map((s, idx) => {
      const color = PALETTE[idx % PALETTE.length];
      const pct = (s.pctInput / total) * 100;
      const costShare = totalCostTc > 0 ? (s.costContributionPerKgTc / totalCostTc) * 100 : 0;
      return `
        <div class="legend-item">
          <div class="legend-left">
            <span class="legend-dot" style="background:${color}"></span>
            <span class="legend-name" title="${esc(s.name)}">${esc(s.name)}</span>
          </div>
          <span class="mono"><strong>${fmt(pct, 1)}%</strong> <span class="muted">(${fmt(costShare, 0)}% $)</span></span>
        </div>
      `;
    }).join('');
  }

  function renderMixSheet(evalRes) {
    const isBs = state.basis === 'bs';
    const msFrac = evalRes.rationMsPct > 0 ? evalRes.rationMsPct / 100 : 1;
    const intakeTcPerAnimal = isBs ? (state.intakePerAnimal / msFrac) : state.intakePerAnimal;
    const totalHerdDailyTc = intakeTcPerAnimal * state.numAnimals;
    const totalPeriodTc = totalHerdDailyTc * state.days;

    document.getElementById('msBatchTitle').textContent = fmt(state.batchKg, 0);
    document.getElementById('msDaysTitle').textContent = state.days;

    document.getElementById('mixsheetSummary').innerHTML = `
      <div class="summary-box">
        <span>Total Hato / Día (Tal Cual)</span>
        <strong class="mono">${fmt(totalHerdDailyTc, 1)} kg</strong>
      </div>
      <div class="summary-box">
        <span>Total Período (${state.days} d)</span>
        <strong class="mono">${fmt(totalPeriodTc, 1)} kg</strong>
      </div>
      <div class="summary-box">
        <span>Baches de ${fmt(state.batchKg, 0)} kg necesarios</span>
        <strong class="mono">${fmt(totalPeriodTc / Math.max(1, state.batchKg), 2)}</strong>
      </div>
      <div class="summary-box">
        <span>Costo por Bache (${fmt(state.batchKg, 0)} kg TC)</span>
        <strong class="mono">${esc(state.currency)}${fmt(evalRes.costPerKgTc * state.batchKg, 2)}</strong>
      </div>
    `;

    const usedRows = evalRes.rows.filter(r => r.pctTc > 0.005);
    const body = document.getElementById('mixsheetBody');
    const foot = document.getElementById('mixsheetFoot');

    if (usedRows.length === 0) {
      body.innerHTML = `<tr><td colspan="10" style="text-align:center;padding:20px;">No hay ingredientes con porcentaje mayor a 0%.</td></tr>`;
      foot.innerHTML = '';
      return;
    }

    let accumBatch = 0;
    let sumBatchCost = 0;
    let sumAnimalKg = 0;
    let sumPeriodKg = 0;

    body.innerHTML = usedRows.map((r, idx) => {
      const fracTc = r.pctTc / 100;
      const kgAnimal = intakeTcPerAnimal * fracTc;
      const kgBatch = state.batchKg * fracTc;
      accumBatch += kgBatch;
      const kgPeriod = totalPeriodTc * fracTc;
      const batchCost = kgBatch * r.pricePerKgTc;

      sumBatchCost += batchCost;
      sumAnimalKg += kgAnimal;
      sumPeriodKg += kgPeriod;

      return `
        <tr>
          <td class="mono">${idx + 1}</td>
          <td><strong>${esc(r.name)}</strong></td>
          <td>${esc(r.category)}</td>
          <td class="num mono">${fmt(r.pctBs, 2)}%</td>
          <td class="num mono"><strong>${fmt(r.pctTc, 2)}%</strong></td>
          <td class="num mono">${fmt(kgAnimal, 3)}</td>
          <td class="num mono"><strong>${fmt(kgBatch, 2)}</strong></td>
          <td class="num mono">${fmt(accumBatch, 2)}</td>
          <td class="num mono">${fmt(kgPeriod, 1)}</td>
          <td class="num mono">${esc(state.currency)}${fmt(batchCost, 2)}</td>
        </tr>
      `;
    }).join('');

    foot.innerHTML = `
      <tr>
        <td colspan="3">TOTAL MEZCLA</td>
        <td class="num mono">100.00%</td>
        <td class="num mono">100.00%</td>
        <td class="num mono">${fmt(sumAnimalKg, 3)} kg</td>
        <td class="num mono">${fmt(accumBatch, 2)} kg</td>
        <td class="num mono">—</td>
        <td class="num mono">${fmt(sumPeriodKg, 1)} kg</td>
        <td class="num mono">${esc(state.currency)}${fmt(sumBatchCost, 2)}</td>
      </tr>
    `;
  }

  function renderDbTable() {
    const tbody = document.getElementById('dbTableBody');
    const q = state.dbSearch.trim().toLowerCase();
    const cat = state.dbCategory;

    const filtered = state.ingredients.filter(ing => {
      const matchQ = !q || ing.name.toLowerCase().includes(q);
      const matchC = cat === 'all' || ing.category === cat;
      return matchQ && matchC;
    });

    tbody.innerHTML = filtered.map(ing => {
      const n = ing.nutrients;
      return `
        <tr data-db-id="${esc(ing.id)}">
          <td class="col-check"><input type="checkbox" class="db-active" ${ing.active ? 'checked' : ''} /></td>
          <td><strong>${esc(ing.name)}</strong></td>
          <td>${esc(ing.category)}</td>
          <td class="num"><input type="number" class="inline-num db-price" step="0.005" min="0" value="${ing.pricePerKgTc}" /></td>
          <td class="num"><input type="number" class="inline-num inline-num-sm db-ms" step="0.5" min="1" max="100" value="${ing.ms}" /></td>
          <td class="num"><input type="number" class="inline-num inline-num-sm db-nut" data-key="pc" step="0.1" value="${n.pc}" /></td>
          <td class="num"><input type="number" class="inline-num inline-num-sm db-nut" data-key="em" step="0.01" value="${n.em}" /></td>
          <td class="num"><input type="number" class="inline-num inline-num-sm db-nut" data-key="tnd" step="0.5" value="${n.tnd}" /></td>
          <td class="num"><input type="number" class="inline-num inline-num-sm db-nut" data-key="fdn" step="0.5" value="${n.fdn}" /></td>
          <td class="num"><input type="number" class="inline-num inline-num-sm db-nut" data-key="fc" step="0.5" value="${n.fc}" /></td>
          <td class="num"><input type="number" class="inline-num inline-num-sm db-nut" data-key="ee" step="0.1" value="${n.ee}" /></td>
          <td class="num"><input type="number" class="inline-num inline-num-sm db-nut" data-key="ca" step="0.01" value="${n.ca}" /></td>
          <td class="num"><input type="number" class="inline-num inline-num-sm db-nut" data-key="p" step="0.01" value="${n.p}" /></td>
          <td class="num"><input type="number" class="inline-num inline-num-sm db-nut" data-key="lis" step="0.01" value="${n.lis}" /></td>
          <td class="no-print">
            <button type="button" class="btn btn-sm btn-danger-ghost btn-del-ing" title="Eliminar ingrediente">Eliminar</button>
          </td>
        </tr>
      `;
    }).join('');
  }

  // Cuadrado de Pearson
  function populatePearsonSelectors() {
    const selA = document.getElementById('pearsonIngA');
    const selB = document.getElementById('pearsonIngB');
    const opts = state.ingredients
      .map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`)
      .join('');
    const prevA = selA.value || 'maiz_molido';
    const prevB = selB.value || 'harina_soya_48';
    selA.innerHTML = opts;
    selB.innerHTML = opts;
    if (state.ingredients.some(i => i.id === prevA)) selA.value = prevA;
    if (state.ingredients.some(i => i.id === prevB)) selB.value = prevB;
    syncPearsonInputsFromIngs();
  }

  function syncPearsonInputsFromIngs() {
    const nutKey = document.getElementById('pearsonNutrient').value;
    const ingA = state.ingredients.find(i => i.id === document.getElementById('pearsonIngA').value);
    const ingB = state.ingredients.find(i => i.id === document.getElementById('pearsonIngB').value);
    if (ingA) document.getElementById('pearsonValA').value = ingA.nutrients[nutKey] ?? 0;
    if (ingB) document.getElementById('pearsonValB').value = ingB.nutrients[nutKey] ?? 0;
    updatePearsonCalculation();
  }

  function updatePearsonCalculation() {
    const valA = Number(document.getElementById('pearsonValA').value) || 0;
    const valB = Number(document.getElementById('pearsonValB').value) || 0;
    const target = Number(document.getElementById('pearsonTarget').value) || 0;
    const totalKg = Math.max(1, Number(document.getElementById('pearsonTotalKg').value) || 1000);

    const ingA = state.ingredients.find(i => i.id === document.getElementById('pearsonIngA').value);
    const ingB = state.ingredients.find(i => i.id === document.getElementById('pearsonIngB').value);
    const nameA = ingA ? ingA.name : 'Ingrediente A';
    const nameB = ingB ? ingB.name : 'Ingrediente B';

    const errBox = document.getElementById('pearsonError');
    const resBox = document.getElementById('pearsonResultBox');
    const svgBox = document.getElementById('pearsonSvgContainer');

    const res = pearsonSquare(valA, valB, target);
    if (!res.ok) {
      errBox.textContent = res.error;
      errBox.classList.remove('hidden');
      resBox.innerHTML = '<em>Ajusta los valores para que el objetivo quede entre ambos ingredientes.</em>';
      svgBox.innerHTML = '';
      return;
    }

    errBox.classList.add('hidden');
    const kgA = (res.pctA / 100) * totalKg;
    const kgB = (res.pctB / 100) * totalKg;

    resBox.innerHTML = `
      <div><strong>Resultado de la Mezcla (${fmt(totalKg, 0)} kg en Base Seca):</strong></div>
      <ul style="margin:6px 0 0 18px;padding:0;">
        <li><strong>${esc(nameA)}:</strong> ${fmt(res.pctA, 2)}% (${fmt(kgA, 1)} kg)</li>
        <li><strong>${esc(nameB)}:</strong> ${fmt(res.pctB, 2)}% (${fmt(kgB, 1)} kg)</li>
      </ul>
    `;

    svgBox.innerHTML = `
      <svg viewBox="0 0 380 230" width="100%" style="max-width:380px;">
        <rect x="115" y="45" width="150" height="130" rx="8" fill="#f9faf7" stroke="#c8d0c1" stroke-width="1.5"/>
        <line x1="115" y1="45" x2="265" y2="175" stroke="#1f5c3f" stroke-width="2" stroke-dasharray="4 3"/>
        <line x1="115" y1="175" x2="265" y2="45" stroke="#c97a16" stroke-width="2" stroke-dasharray="4 3"/>

        <circle cx="190" cy="110" r="24" fill="#1f5c3f"/>
        <text x="190" y="106" text-anchor="middle" fill="#fff" font-size="10" font-weight="600">Meta</text>
        <text x="190" y="120" text-anchor="middle" fill="#fff" font-size="13" font-weight="700">${fmt(target, 2)}</text>

        <text x="105" y="42" text-anchor="end" fill="#1c241e" font-size="11" font-weight="700">${esc(nameA.slice(0, 16))}</text>
        <text x="105" y="57" text-anchor="end" fill="#1f5c3f" font-size="13" font-weight="700">${fmt(valA, 2)}</text>

        <text x="105" y="172" text-anchor="end" fill="#1c241e" font-size="11" font-weight="700">${esc(nameB.slice(0, 16))}</text>
        <text x="105" y="187" text-anchor="end" fill="#c97a16" font-size="13" font-weight="700">${fmt(valB, 2)}</text>

        <text x="275" y="44" text-anchor="start" fill="#1f5c3f" font-size="12" font-weight="700">${fmt(res.partsA, 2)} partes</text>
        <text x="275" y="60" text-anchor="start" fill="#1c241e" font-size="12" font-weight="700">= ${fmt(res.pctA, 1)}%</text>

        <text x="275" y="174" text-anchor="start" fill="#c97a16" font-size="12" font-weight="700">${fmt(res.partsB, 2)} partes</text>
        <text x="275" y="190" text-anchor="start" fill="#1c241e" font-size="12" font-weight="700">= ${fmt(res.pctB, 1)}%</text>
      </svg>
    `;
  }

  function renderAll() {
    const evalRes = getCurrentEvaluation();
    renderHeaderContext();
    renderBanners();
    renderMixTable(evalRes);
    renderAnalytics(evalRes);
    renderMixSheet(evalRes);
    renderDbTable();
    populatePearsonSelectors();
  }

  function refreshEvaluationsOnly() {
    const evalRes = getCurrentEvaluation();
    updateMixRowCellsOnly(evalRes);
    renderBanners();
    renderAnalytics(evalRes);
    renderMixSheet(evalRes);
  }

  // Acciones principales
  function runOptimization() {
    const res = optimizeRation({
      ingredients: state.ingredients,
      requirements: state.requirements,
      basis: state.basis,
      nutrientsMeta: NUTRIENTS
    });

    if (!res.ok) {
      state.lastSolverInfo = { error: res.error };
      renderBanners();
      return;
    }

    // Aplicar mezcla optimizada
    for (const ing of state.ingredients) {
      state.pctMap[ing.id] = res.pctMap[ing.id] || 0;
    }

    const evalRes = getCurrentEvaluation();
    state.lastSolverInfo = {
      feasible: res.feasible,
      relaxed: res.relaxed,
      diagnostics: res.diagnostics,
      costPerTonTc: evalRes.costPerTonTc
    };

    renderAll();
  }

  function normalizeMix() {
    const total = Object.values(state.pctMap).reduce((s, v) => s + (Number(v) || 0), 0);
    if (total <= 0) return;
    for (const key of Object.keys(state.pctMap)) {
      state.pctMap[key] = Number((((state.pctMap[key] || 0) / total) * 100).toFixed(2));
    }
    state.lastSolverInfo = null;
    renderAll();
  }

  function exportCsv() {
    const evalRes = getCurrentEvaluation();
    const profile = getProfile();
    const isBs = state.basis === 'bs';
    const msFrac = evalRes.rationMsPct > 0 ? evalRes.rationMsPct / 100 : 1;
    const intakeTc = isBs ? (state.intakePerAnimal / msFrac) : state.intakePerAnimal;

    const lines = [
      ['NutriRacion Pro - Reporte de Formulacion'],
      ['Especie y Etapa', `${profile.species} - ${profile.stage}`],
      ['Base de Calculo', isBs ? 'Base Seca (MS)' : 'Tal Cual (TC)'],
      ['Costo por kg Tal Cual', evalRes.costPerKgTc.toFixed(4)],
      ['Costo por Tonelada TC', evalRes.costPerTonTc.toFixed(2)],
      ['Materia Seca Dieta (%)', evalRes.rationMsPct.toFixed(2)],
      [],
      ['Ingrediente', 'Categoria', 'Precio/kg TC', 'MS %', '% Base Seca', '% Tal Cual', 'kg/Animal/Dia TC', `kg/Bache (${state.batchKg} kg)`]
    ];

    evalRes.rows.filter(r => r.pctTc > 0).forEach(r => {
      lines.push([
        r.name,
        r.category,
        r.pricePerKgTc.toFixed(3),
        r.ms.toFixed(1),
        r.pctBs.toFixed(2),
        r.pctTc.toFixed(2),
        (intakeTc * r.pctTc / 100).toFixed(3),
        (state.batchKg * r.pctTc / 100).toFixed(2)
      ]);
    });

    lines.push([]);
    lines.push(['Nutriente', 'Unidad', 'Minimo', 'Aporte', 'Maximo']);
    NUTRIENTS.forEach(nm => {
      const req = state.requirements[nm.key] || {};
      lines.push([
        nm.label,
        nm.unit,
        req.min ?? 0,
        (evalRes.nutrientsActive[nm.key] || 0).toFixed(nm.decimals),
        req.max ?? nm.maxDefault
      ]);
    });

    const csvText = '\uFEFF' + lines.map(row =>
      row.map(cell => `"${String(cell ?? '').replace(/"/g, '""')}"`).join(',')
    ).join('\r\n');

    const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `racion_${profile.id}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  function renderSavedModal() {
    const container = document.getElementById('savedListContainer');
    if (state.savedRations.length === 0) {
      container.innerHTML = `<p class="muted">No hay fórmulas guardadas todavía. Usa el botón "Guardar Fórmula" en el formulador.</p>`;
      return;
    }

    container.innerHTML = state.savedRations.map((item, idx) => `
      <div class="saved-item">
        <div>
          <strong>${esc(item.name)}</strong>
          <div class="muted">${esc(item.speciesLabel)} · Base: ${item.basis === 'bs' ? 'Base Seca' : 'Tal Cual'} · ${esc(item.date)}</div>
        </div>
        <div class="saved-item-actions">
          <button type="button" class="btn btn-sm btn-primary btn-load-saved" data-idx="${idx}">Cargar</button>
          <button type="button" class="btn btn-sm btn-danger-ghost btn-del-saved" data-idx="${idx}">Eliminar</button>
        </div>
      </div>
    `).join('');
  }

  // Enlazar eventos DOM
  function bindEvents() {
    // Tabs
    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-tab');
        document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${target}`));
      });
    });

    // Selector especie
    document.getElementById('speciesSelect').addEventListener('change', e => {
      applySpeciesProfile(e.target.value, true);
    });

    // Base BS / TC
    document.getElementById('btnBasisBs').addEventListener('click', () => {
      if (state.basis === 'bs') return;
      const evalRes = getCurrentEvaluation();
      evalRes.rows.forEach(r => { state.pctMap[r.id] = Number(r.pctBs.toFixed(2)); });
      state.basis = 'bs';
      state.lastSolverInfo = null;
      syncInputsFromState();
      renderAll();
    });

    document.getElementById('btnBasisTc').addEventListener('click', () => {
      if (state.basis === 'tc') return;
      const evalRes = getCurrentEvaluation();
      evalRes.rows.forEach(r => { state.pctMap[r.id] = Number(r.pctTc.toFixed(2)); });
      state.basis = 'tc';
      state.lastSolverInfo = null;
      syncInputsFromState();
      renderAll();
    });

    // Moneda
    document.getElementById('currencySelect').addEventListener('change', e => {
      state.currency = e.target.value;
      safeStorageSet(STORAGE_PREFS, { currency: state.currency });
      renderAll();
    });

    // Parámetros del hato
    document.getElementById('numAnimalsInput').addEventListener('input', e => {
      state.numAnimals = Math.max(1, Number(e.target.value) || 1);
      renderMixSheet(getCurrentEvaluation());
    });
    document.getElementById('intakeInput').addEventListener('input', e => {
      state.intakePerAnimal = Math.max(0.01, Number(e.target.value) || 0.01);
      refreshEvaluationsOnly();
    });
    document.getElementById('batchKgInput').addEventListener('input', e => {
      state.batchKg = Math.max(1, Number(e.target.value) || 1);
      refreshEvaluationsOnly();
    });
    document.getElementById('daysInput').addEventListener('input', e => {
      state.days = Math.max(1, Number(e.target.value) || 1);
      renderMixSheet(getCurrentEvaluation());
    });

    // Botones principales
    document.getElementById('btnOptimizeTop').addEventListener('click', runOptimization);
    document.getElementById('btnOptimizeMain').addEventListener('click', runOptimization);
    document.getElementById('btnNormalize').addEventListener('click', normalizeMix);
    document.getElementById('btnLoadPreset').addEventListener('click', () => applySpeciesProfile(state.speciesId, true));
    document.getElementById('btnClearMix').addEventListener('click', () => {
      for (const k of Object.keys(state.pctMap)) state.pctMap[k] = 0;
      state.lastSolverInfo = null;
      renderAll();
    });
    document.getElementById('btnResetReqs').addEventListener('click', () => {
      state.requirements = deepClone(getProfile().requirements);
      state.lastSolverInfo = null;
      renderAll();
    });

    document.getElementById('btnExportCsv').addEventListener('click', exportCsv);
    document.getElementById('btnPrint').addEventListener('click', () => window.print());
    document.getElementById('btnMixPrint').addEventListener('click', () => window.print());

    // Eventos delegados en tabla de mezcla (sin perder el foco al escribir o arrastrar)
    const mixBody = document.getElementById('mixTableBody');
    mixBody.addEventListener('change', e => {
      const tr = e.target.closest('tr[data-ing-id]');
      if (!tr) return;
      const id = tr.getAttribute('data-ing-id');
      const ing = state.ingredients.find(i => i.id === id);
      if (!ing) return;

      if (e.target.classList.contains('chk-active')) {
        ing.active = e.target.checked;
        tr.classList.toggle('row-inactive', !ing.active);
        if (!ing.active) {
          state.pctMap[id] = 0;
          tr.querySelector('.pct-slider').value = 0;
          tr.querySelector('.inp-pct').value = '0.00';
        }
        safeStorageSet(STORAGE_INGS, state.ingredients);
        refreshEvaluationsOnly();
      }
    });

    mixBody.addEventListener('input', e => {
      const tr = e.target.closest('tr[data-ing-id]');
      if (!tr) return;
      const id = tr.getAttribute('data-ing-id');
      const ing = state.ingredients.find(i => i.id === id);
      if (!ing) return;

      if (e.target.classList.contains('inp-price')) {
        ing.pricePerKgTc = Math.max(0, Number(e.target.value) || 0);
        safeStorageSet(STORAGE_INGS, state.ingredients);
        refreshEvaluationsOnly();
      } else if (e.target.classList.contains('inp-min')) {
        ing.minPct = Math.max(0, Math.min(100, Number(e.target.value) || 0));
        safeStorageSet(STORAGE_INGS, state.ingredients);
      } else if (e.target.classList.contains('inp-max')) {
        ing.maxPct = Math.max(0, Math.min(100, Number(e.target.value) || 0));
        safeStorageSet(STORAGE_INGS, state.ingredients);
      } else if (e.target.classList.contains('pct-slider')) {
        const v = Math.max(0, Math.min(100, Number(e.target.value) || 0));
        state.pctMap[id] = v;
        if (v > 0 && !ing.active) {
          ing.active = true;
          tr.classList.remove('row-inactive');
          tr.querySelector('.chk-active').checked = true;
        }
        tr.querySelector('.inp-pct').value = v.toFixed(2);
        state.lastSolverInfo = null;
        refreshEvaluationsOnly();
      } else if (e.target.classList.contains('inp-pct')) {
        const v = Math.max(0, Math.min(100, Number(e.target.value) || 0));
        state.pctMap[id] = v;
        if (v > 0 && !ing.active) {
          ing.active = true;
          tr.classList.remove('row-inactive');
          tr.querySelector('.chk-active').checked = true;
        }
        tr.querySelector('.pct-slider').value = v;
        state.lastSolverInfo = null;
        refreshEvaluationsOnly();
      }
    });

    // Edición inline de requerimientos nutricionales
    document.getElementById('nutrientTableBody').addEventListener('input', e => {
      const tr = e.target.closest('tr[data-nut-key]');
      if (!tr) return;
      const key = tr.getAttribute('data-nut-key');
      if (!state.requirements[key]) state.requirements[key] = { min: 0, max: 100 };

      if (e.target.classList.contains('inp-req-min')) {
        state.requirements[key].min = Math.max(0, Number(e.target.value) || 0);
      } else if (e.target.classList.contains('inp-req-max')) {
        state.requirements[key].max = Math.max(0, Number(e.target.value) || 0);
      }

      // Actualizar solo píldora de estado y barra de esa fila sin destruir el foco
      const evalRes = getCurrentEvaluation();
      const nm = NUTRIENTS.find(n => n.key === key);
      const val = evalRes.nutrientsActive[key] || 0;
      const req = state.requirements[key];
      const hasMax = Number(req.max) < nm.maxDefault - 1e-6;
      let status = 'ok', label = 'Óptimo';
      if (Number(req.min) > 0 && val < Number(req.min) - 0.01) {
        status = 'low'; label = 'Déficit';
      } else if (hasMax && val > Number(req.max) + 0.01) {
        status = 'high'; label = 'Exceso';
      }
      const pill = tr.querySelector('.status-pill');
      pill.className = `status-pill ${status}`;
      pill.textContent = label;
    });

    // Banco de Ingredientes
    document.getElementById('dbSearchInput').addEventListener('input', e => {
      state.dbSearch = e.target.value;
      renderDbTable();
    });
    document.getElementById('dbCategoryFilter').addEventListener('change', e => {
      state.dbCategory = e.target.value;
      renderDbTable();
    });

    document.getElementById('dbTableBody').addEventListener('input', e => {
      const tr = e.target.closest('tr[data-db-id]');
      if (!tr) return;
      const id = tr.getAttribute('data-db-id');
      const ing = state.ingredients.find(i => i.id === id);
      if (!ing) return;

      if (e.target.classList.contains('db-price')) {
        ing.pricePerKgTc = Math.max(0, Number(e.target.value) || 0);
      } else if (e.target.classList.contains('db-ms')) {
        ing.ms = Math.max(1, Math.min(100, Number(e.target.value) || 88));
      } else if (e.target.classList.contains('db-nut')) {
        const key = e.target.getAttribute('data-key');
        ing.nutrients[key] = Math.max(0, Number(e.target.value) || 0);
      }
      safeStorageSet(STORAGE_INGS, state.ingredients);
      const evalRes = getCurrentEvaluation();
      renderMixTable(evalRes);
      renderAnalytics(evalRes);
      renderMixSheet(evalRes);
    });

    document.getElementById('dbTableBody').addEventListener('change', e => {
      const tr = e.target.closest('tr[data-db-id]');
      if (!tr) return;
      const id = tr.getAttribute('data-db-id');
      const ing = state.ingredients.find(i => i.id === id);
      if (!ing) return;
      if (e.target.classList.contains('db-active')) {
        ing.active = e.target.checked;
        safeStorageSet(STORAGE_INGS, state.ingredients);
        renderAll();
      }
    });

    document.getElementById('dbTableBody').addEventListener('click', e => {
      if (!e.target.classList.contains('btn-del-ing')) return;
      const tr = e.target.closest('tr[data-db-id]');
      if (!tr) return;
      const id = tr.getAttribute('data-db-id');
      state.ingredients = state.ingredients.filter(i => i.id !== id);
      delete state.pctMap[id];
      safeStorageSet(STORAGE_INGS, state.ingredients);
      renderAll();
    });

    document.getElementById('btnResetDb').addEventListener('click', () => {
      state.ingredients = deepClone(DEFAULT_INGREDIENTS);
      safeStorageSet(STORAGE_INGS, state.ingredients);
      applySpeciesProfile(state.speciesId, true);
    });

    // Modal Nuevo Ingrediente
    document.getElementById('btnAddIngredient').addEventListener('click', () => {
      document.getElementById('modalAddIng').classList.remove('hidden');
    });

    document.getElementById('formAddIngredient').addEventListener('submit', e => {
      e.preventDefault();
      const name = document.getElementById('newIngName').value.trim();
      if (!name) return;
      const id = 'custom_' + Date.now();
      const newIng = {
        id,
        name,
        category: document.getElementById('newIngCat').value,
        ruminantOnly: document.getElementById('newIngRuminantOnly').checked,
        pricePerKgTc: Math.max(0, Number(document.getElementById('newIngPrice').value) || 0),
        ms: Math.max(1, Math.min(100, Number(document.getElementById('newIngMs').value) || 88)),
        minPct: 0,
        maxPct: Math.max(0, Math.min(100, Number(document.getElementById('newIngMax').value) || 50)),
        active: true,
        nutrients: {
          pc: Number(document.getElementById('newIngPc').value) || 0,
          em: Number(document.getElementById('newIngEm').value) || 0,
          tnd: Number(document.getElementById('newIngTnd').value) || 0,
          fdn: Number(document.getElementById('newIngFdn').value) || 0,
          fc: Number(document.getElementById('newIngFc').value) || 0,
          ee: Number(document.getElementById('newIngEe').value) || 0,
          ca: Number(document.getElementById('newIngCa').value) || 0,
          p: Number(document.getElementById('newIngP').value) || 0,
          lis: Number(document.getElementById('newIngLis').value) || 0
        }
      };
      state.ingredients.push(newIng);
      state.pctMap[id] = 0;
      safeStorageSet(STORAGE_INGS, state.ingredients);
      e.target.reset();
      document.getElementById('modalAddIng').classList.add('hidden');
      renderAll();
    });

    // Raciones Guardadas
    document.getElementById('btnSaveRation').addEventListener('click', () => {
      const profile = getProfile();
      const defaultName = `${profile.stage} (${new Date().toLocaleDateString('es-MX')})`;
      const name = window.prompt('Nombre para guardar esta fórmula:', defaultName);
      if (!name || !name.trim()) return;
      state.savedRations.unshift({
        name: name.trim(),
        speciesId: state.speciesId,
        speciesLabel: `${profile.species} - ${profile.stage}`,
        basis: state.basis,
        pctMap: deepClone(state.pctMap),
        requirements: deepClone(state.requirements),
        date: new Date().toLocaleString('es-MX')
      });
      safeStorageSet(STORAGE_SAVED, state.savedRations);
      renderHeaderContext();
    });

    document.getElementById('btnSavedModal').addEventListener('click', () => {
      renderSavedModal();
      document.getElementById('modalSaved').classList.remove('hidden');
    });

    document.getElementById('savedListContainer').addEventListener('click', e => {
      const idx = e.target.getAttribute('data-idx');
      if (idx === null) return;
      const i = Number(idx);
      if (e.target.classList.contains('btn-load-saved')) {
        const saved = state.savedRations[i];
        if (!saved) return;
        state.speciesId = saved.speciesId;
        state.basis = saved.basis;
        state.requirements = deepClone(saved.requirements);
        state.pctMap = deepClone(saved.pctMap);
        state.lastSolverInfo = null;
        syncInputsFromState();
        renderAll();
        document.getElementById('modalSaved').classList.add('hidden');
      } else if (e.target.classList.contains('btn-del-saved')) {
        state.savedRations.splice(i, 1);
        safeStorageSet(STORAGE_SAVED, state.savedRations);
        renderSavedModal();
        renderHeaderContext();
      }
    });

    // Cerrar modales
    document.querySelectorAll('[data-close]').forEach(el => {
      el.addEventListener('click', () => {
        const modalId = el.getAttribute('data-close');
        document.getElementById(modalId).classList.add('hidden');
      });
    });

    // Cuadrado de Pearson
    document.getElementById('pearsonNutrient').addEventListener('change', syncPearsonInputsFromIngs);
    document.getElementById('pearsonIngA').addEventListener('change', syncPearsonInputsFromIngs);
    document.getElementById('pearsonIngB').addEventListener('change', syncPearsonInputsFromIngs);
    ['pearsonValA', 'pearsonValB', 'pearsonTarget', 'pearsonTotalKg'].forEach(id => {
      document.getElementById(id).addEventListener('input', updatePearsonCalculation);
    });

    document.getElementById('btnApplyPearson').addEventListener('click', () => {
      const valA = Number(document.getElementById('pearsonValA').value) || 0;
      const valB = Number(document.getElementById('pearsonValB').value) || 0;
      const target = Number(document.getElementById('pearsonTarget').value) || 0;
      const res = pearsonSquare(valA, valB, target);
      if (!res.ok) return;

      const idA = document.getElementById('pearsonIngA').value;
      const idB = document.getElementById('pearsonIngB').value;
      for (const ing of state.ingredients) {
        state.pctMap[ing.id] = 0;
      }
      state.pctMap[idA] = Number(res.pctA.toFixed(2));
      state.pctMap[idB] = Number(res.pctB.toFixed(2));
      const ingA = state.ingredients.find(i => i.id === idA);
      const ingB = state.ingredients.find(i => i.id === idB);
      if (ingA) ingA.active = true;
      if (ingB) ingB.active = true;

      state.basis = 'bs';
      state.lastSolverInfo = null;
      syncInputsFromState();
      renderAll();

      // Cambiar a pestaña 1
      document.querySelector('.tab-btn[data-tab="formulator"]').click();
    });
  }

  // Arranque
  populateSpeciesSelect();
  initData();
  bindEvents();
})();
