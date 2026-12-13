/**
 * NutriRación Pro — Controlador de la interfaz
 *
 * Secciones:
 *   1. Configuración y estado
 *   2. Utilidades (formato, DOM, modales, avisos)
 *   3. Persistencia (local o Supabase, vía NUTRI_DB)
 *   4. Perfiles de especie
 *   5. Renderizado (formulador, balance, gráfico, hoja de mezcla, banco, Pearson)
 *   6. Acciones (optimizar, guardar, exportar…)
 *   7. Cuenta y sincronización
 *   8. Eventos
 *   9. Arranque
 */

(function () {
  'use strict';

  // ================================================================ 1. CONFIGURACIÓN Y ESTADO
  const { NUTRIENTS, DEFAULT_INGREDIENTS } = window.NUTRI_DATA;
  const { evaluateRation, optimizeRation, pearsonSquare } = window.NUTRI_SOLVER;
  const DB = window.NUTRI_DB;

  let PROFILES = window.NUTRI_DATA.SPECIES_PROFILES;

  const PREFS_KEY = 'nutriracion_prefs_v1';
  const LOCALE = 'es-PE';
  const SAVE_DELAY_MS = 600;

  const PALETTE = [
    '#1f5c3f', '#d97706', '#2563eb', '#0d9488', '#7c3aed',
    '#dc2626', '#65a30d', '#0284c7', '#c026d3', '#475569'
  ];

  const CATEGORY_CLASS = {
    'Forraje': 'cat-forraje',
    'Energético': 'cat-energetico',
    'Proteico': 'cat-proteico',
    'Mineral / Aditivo': 'cat-mineral'
  };

  const state = {
    speciesId: PROFILES[0].id,
    basis: PROFILES[0].defaultBasis,
    currency: '$',
    numAnimals: 40,
    intakePerAnimal: PROFILES[0].intakeKgMs,
    batchKg: 1000,
    days: 1,
    ingredients: [],
    requirements: {},
    pctMap: {},            // { idIngrediente: % en la base actual }
    savedRations: [],
    lastSolverInfo: null,
    dbSearch: '',
    dbCategory: 'all',
    onlyActive: false,
    store: DB.localStore
  };

  // ================================================================ 2. UTILIDADES
  const $ = id => document.getElementById(id);
  const clone = obj => JSON.parse(JSON.stringify(obj));
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  function toNum(v, fallback = 0) {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function fmt(num, dec = 2) {
    const v = Number(num);
    if (!Number.isFinite(v)) return '0';
    return v.toLocaleString(LOCALE, { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }

  const money = (v, dec = 2) => `${state.currency} ${fmt(v, dec)}`;
  const isBs = () => state.basis === 'bs';
  const basisName = () => (isBs() ? 'Base Seca' : 'Tal Cual');
  const icon = name => `<svg class="ic"><use href="#i-${name}"/></svg>`;

  function loadPrefs() {
    try {
      return JSON.parse(localStorage.getItem(PREFS_KEY)) || {};
    } catch {
      return {};
    }
  }

  function savePrefs(patch) {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ ...loadPrefs(), ...patch }));
    } catch {
      /* sin almacenamiento: se ignora */
    }
  }

  // ---- Avisos (toasts)
  function toast(message, type = 'info', ms = 3200) {
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.textContent = message;
    $('toasts').appendChild(el);
    requestAnimationFrame(() => el.classList.add('show'));
    setTimeout(() => {
      el.classList.remove('show');
      setTimeout(() => el.remove(), 300);
    }, ms);
  }

  // ---- Modales
  let lastFocus = null;

  function openModal(id) {
    lastFocus = document.activeElement;
    const modal = $(id);
    modal.classList.remove('hidden');
    document.body.classList.add('modal-open');
    const first = modal.querySelector('input:not([type=hidden]):not(.hidden), select, button.btn-primary');
    if (first) setTimeout(() => first.focus(), 30);
  }

  function closeModal(id) {
    $(id).classList.add('hidden');
    if (!document.querySelector('.modal:not(.hidden)')) document.body.classList.remove('modal-open');
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  function confirmDialog(text, { title = '¿Confirmar?', okLabel = 'Sí, continuar' } = {}) {
    return new Promise(resolve => {
      $('confirmTitle').textContent = title;
      $('confirmText').textContent = text;
      $('confirmOk').textContent = okLabel;
      const done = value => {
        $('confirmOk').onclick = null;
        $('confirmCancel').onclick = null;
        closeModal('modalConfirm');
        resolve(value);
      };
      $('confirmOk').onclick = () => done(true);
      $('confirmCancel').onclick = () => done(false);
      openModal('modalConfirm');
    });
  }

  // ================================================================ 3. PERSISTENCIA
  const pendingIngredientSaves = new Map();

  function setSyncState(s) {
    const remote = state.store.kind === 'remote';
    $('syncDot').dataset.state = remote ? s : 'local';
  }

  async function runSync(task, { okMsg, errMsg = 'No se pudo guardar' } = {}) {
    setSyncState('saving');
    try {
      const result = await task();
      setSyncState('ok');
      if (okMsg) toast(okMsg, 'ok');
      return { ok: true, result };
    } catch (err) {
      console.error(err);
      setSyncState('error');
      toast(`${errMsg}: ${DB.friendlyError(err)}`, 'err', 5000);
      return { ok: false };
    }
  }

  // Guarda un ingrediente con retardo, para no enviar una petición por cada tecla.
  function persistIngredient(ing) {
    clearTimeout(pendingIngredientSaves.get(ing.id));
    if (state.store.kind === 'remote') setSyncState('saving');
    pendingIngredientSaves.set(ing.id, setTimeout(() => {
      pendingIngredientSaves.delete(ing.id);
      runSync(() => state.store.saveIngredient(ing, state.ingredients));
    }, SAVE_DELAY_MS));
  }

  async function loadUserData() {
    const store = state.store;
    const res = await runSync(async () => ({
      ingredients: await store.loadIngredients(DEFAULT_INGREDIENTS),
      rations: await store.loadRations()
    }), { errMsg: 'No se pudieron cargar tus datos' });

    if (res.ok) {
      state.ingredients = res.result.ingredients;
      state.savedRations = res.result.rations;
    } else if (store.kind === 'remote') {
      // Si falla la nube, seguir trabajando con los datos locales.
      state.store = DB.localStore;
      state.ingredients = await DB.localStore.loadIngredients(DEFAULT_INGREDIENTS);
      state.savedRations = await DB.localStore.loadRations();
    }
    applySpeciesProfile(state.speciesId, true);
  }

  // ================================================================ 4. PERFILES DE ESPECIE
  function getProfile() {
    return PROFILES.find(p => p.id === state.speciesId) || PROFILES[0];
  }

  function suggestedHerdSize(profile, current) {
    if (profile.id.startsWith('aves_')) return current < 100 ? 1000 : current;
    if (profile.id.startsWith('porcino_')) return (current > 500 || current === 40) ? 80 : current;
    if (profile.id.startsWith('ovino_')) return 60;
    return current > 300 ? 40 : current;
  }

  function applySpeciesProfile(speciesId, loadPresetMix) {
    state.speciesId = speciesId;
    const profile = getProfile();
    state.speciesId = profile.id;
    state.basis = profile.defaultBasis;
    state.intakePerAnimal = profile.intakeKgMs;
    state.requirements = clone(profile.requirements);
    state.lastSolverInfo = null;

    // En monogástricos se desmarcan los insumos solo aptos para rumiantes (urea, silaje, henos).
    state.ingredients.forEach(ing => {
      if (profile.group === 'monogastric' && ing.ruminantOnly) ing.active = false;
      else if (profile.presetMix && profile.presetMix[ing.id] > 0) ing.active = true;
    });

    if (loadPresetMix) {
      state.pctMap = {};
      for (const ing of state.ingredients) {
        state.pctMap[ing.id] = (profile.presetMix && profile.presetMix[ing.id]) || 0;
      }
    }

    state.numAnimals = suggestedHerdSize(profile, state.numAnimals);
    syncInputsFromState();
    renderAll();
  }

  function populateSpeciesSelect() {
    const groups = new Map();
    for (const p of PROFILES) {
      if (!groups.has(p.species)) groups.set(p.species, []);
      groups.get(p.species).push(p);
    }
    $('speciesSelect').innerHTML = [...groups].map(([species, items]) => `
      <optgroup label="${esc(species)}">
        ${items.map(i => `<option value="${esc(i.id)}">${esc(i.stage)}</option>`).join('')}
      </optgroup>`).join('');
    $('speciesSelect').value = state.speciesId;
  }

  function syncInputsFromState() {
    $('speciesSelect').value = state.speciesId;
    $('currencySelect').value = state.currency;
    $('numAnimalsInput').value = state.numAnimals;
    $('intakeInput').value = state.intakePerAnimal;
    $('batchKgInput').value = state.batchKg;
    $('daysInput').value = state.days;
    $('btnBasisBs').classList.toggle('active', isBs());
    $('btnBasisTc').classList.toggle('active', !isBs());
  }

  // ================================================================ 5. RENDERIZADO
  const evaluate = () => evaluateRation(state.ingredients, state.pctMap, state.basis);

  // Consumo por animal convertido a kg tal cual (lo que realmente se pesa).
  function intakeTcPerAnimal(evalRes) {
    const msFrac = evalRes.rationMsPct > 0 ? evalRes.rationMsPct / 100 : 1;
    return isBs() ? state.intakePerAnimal / msFrac : state.intakePerAnimal;
  }

  function renderHeaderContext() {
    const profile = getProfile();
    $('speciesGroupBadge').textContent = profile.group === 'ruminant' ? 'Rumiante' : 'Monogástrico';
    $('speciesGroupBadge').dataset.group = profile.group;
    $('stageTitleDisplay').textContent = `${profile.species} · ${profile.stage}`;
    $('stageNotesDisplay').textContent = profile.notes;

    $('intakeBasisLabel').textContent = isBs() ? 'kg MS' : 'kg TC';
    $('colBasisTag').textContent = isBs() ? 'BS' : 'TC';
    $('colAltBasisTag').textContent = isBs() ? 'TC' : 'BS';
    $('sumBasisLabel').textContent = basisName();
    $('nutBasisLabel').textContent = isBs() ? 'base seca (MS)' : 'tal cual (como se ofrece)';
    $('savedCount').textContent = state.savedRations.length;

    $('printMetaLine').textContent =
      `${profile.species} — ${profile.stage} | Base: ${basisName()} | ${state.numAnimals} animales`;
    $('printDate').textContent =
      new Date().toLocaleDateString(LOCALE, { year: 'numeric', month: 'long', day: 'numeric' });
  }

  function renderBanners() {
    const profile = getProfile();
    const warnings = [];

    if (profile.group === 'monogastric') {
      const rumUsed = state.ingredients.filter(i => i.ruminantOnly && (i.active || (state.pctMap[i.id] || 0) > 0));
      if (rumUsed.length) {
        const hasUrea = rumUsed.some(i => i.id === 'urea' && (state.pctMap[i.id] || 0) > 0);
        warnings.push(`<strong>Insumo no apto para esta especie.</strong> ${esc(profile.species)} es monogástrico y tienes marcados insumos para rumiantes: ${rumUsed.map(i => esc(i.name)).join(', ')}.${hasUrea ? ' <strong>La urea es tóxica para cerdos y aves.</strong>' : ''}`);
      }
    }

    const ureaPct = state.pctMap.urea || 0;
    if (profile.group === 'ruminant' && ureaPct > 1.2) {
      warnings.push(`<strong>Urea alta (${fmt(ureaPct, 2)}%).</strong> En rumiantes no conviene pasar de 1.0–1.2% de la dieta en base seca: hay riesgo de intoxicación por amoníaco.`);
    }

    const safetyEl = $('safetyBanner');
    safetyEl.innerHTML = warnings.map(w => `<div class="banner-row">${icon('info')}<div>${w}</div></div>`).join('');
    safetyEl.classList.toggle('hidden', warnings.length === 0);

    const solverEl = $('solverBanner');
    const info = state.lastSolverInfo;
    solverEl.classList.remove('banner-ok', 'banner-warn', 'banner-err');
    if (!info) {
      solverEl.classList.add('hidden');
      return;
    }
    solverEl.classList.remove('hidden');

    if (info.error) {
      solverEl.classList.add('banner-err');
      solverEl.innerHTML = `<div class="banner-row">${icon('info')}<div><strong>No se pudo optimizar.</strong> ${esc(info.error)}</div></div>`;
    } else if (info.feasible) {
      solverEl.classList.add('banner-ok');
      solverEl.innerHTML = `<div class="banner-row">${icon('spark')}<div><strong>¡Fórmula de mínimo costo lista!</strong> Cumple todos los requerimientos y límites. Costo: <strong>${esc(money(info.costPerTonTc))}</strong> por tonelada tal cual.</div></div>`;
    } else {
      solverEl.classList.add('banner-warn');
      const items = info.diagnostics.map(d =>
        `<li><strong>${esc(d.label)}</strong>: meta ${d.type === 'min' ? '≥' : '≤'} ${fmt(d.target, 2)} ${esc(d.unit)}, lo más cercano posible es <strong>${fmt(d.achieved, 2)} ${esc(d.unit)}</strong></li>`
      ).join('');
      solverEl.innerHTML = `<div class="banner-row">${icon('info')}<div>
        <strong>No se pueden cumplir todas las metas a la vez.</strong>
        Con los insumos marcados y sus límites, esta es la mezcla más cercana. Prueba a marcar más insumos o ampliar los límites.
        <ul>${items}</ul></div></div>`;
    }
  }

  // ---- Tabla de composición
  function mixRowHtml(ing, row) {
    const pct = state.pctMap[ing.id] || 0;
    const altPct = isBs() ? row.pctTc : row.pctBs;
    const kgBatch = (row.pctTc / 100) * state.batchKg;
    const hidden = state.onlyActive && !ing.active && pct <= 0;
    const altTag = isBs() ? '% TC' : '% BS';

    return `
      <tr data-ing-id="${esc(ing.id)}" class="${ing.active ? '' : 'row-inactive'} ${hidden ? 'row-hidden' : ''}">
        <td class="c-check" data-label="Usar">
          <label class="chk"><input type="checkbox" class="chk-active" ${ing.active ? 'checked' : ''} aria-label="Usar ${esc(ing.name)}" /><span></span></label>
        </td>
        <td class="c-name">
          <span class="ing-name">${esc(ing.name)}</span>
          <span class="cat-badge ${CATEGORY_CLASS[ing.category] || ''}">${esc(ing.category)}</span>
        </td>
        <td class="c-price num" data-label="Precio/kg">
          <input type="number" class="inline-num inp-price" step="0.005" min="0" value="${ing.pricePerKgTc}" inputmode="decimal" aria-label="Precio por kg" />
        </td>
        <td class="c-ms num mono" data-label="MS">${fmt(ing.ms, 1)}%</td>
        <td class="c-min num" data-label="Mín %">
          <input type="number" class="inline-num inline-num-sm inp-min" step="0.5" min="0" max="100" value="${ing.minPct}" inputmode="decimal" aria-label="Inclusión mínima" />
        </td>
        <td class="c-max num" data-label="Máx %">
          <input type="number" class="inline-num inline-num-sm inp-max" step="0.5" min="0" max="100" value="${ing.maxPct}" inputmode="decimal" aria-label="Inclusión máxima" />
        </td>
        <td class="c-pct" data-label="Inclusión">
          <div class="pct-control">
            <input type="range" class="pct-slider" min="0" max="100" step="0.1" value="${pct}" style="--val:${pct}%" aria-label="Inclusión de ${esc(ing.name)}" />
            <input type="number" class="inline-num inp-pct" step="0.1" min="0" max="100" value="${pct.toFixed(2)}" inputmode="decimal" aria-label="Porcentaje de inclusión" />
          </div>
        </td>
        <td class="c-alt num mono cell-alt-pct" data-label="${altTag}">${fmt(altPct, 2)}%</td>
        <td class="c-kg num mono cell-kg-batch" data-label="kg/bache">${fmt(kgBatch, 1)}</td>
      </tr>`;
  }

  function renderMixTable(evalRes) {
    const empty = { pctInput: 0, pctBs: 0, pctTc: 0 };
    $('mixTableBody').innerHTML = state.ingredients
      .map(ing => mixRowHtml(ing, evalRes.rows.find(r => r.id === ing.id) || empty))
      .join('');
    updateMixSumDisplay(evalRes);
  }

  // Actualiza solo las celdas calculadas, sin redibujar los campos (no se pierde el foco).
  function updateMixRowCells(evalRes) {
    $('mixTableBody').querySelectorAll('tr[data-ing-id]').forEach(tr => {
      const row = evalRes.rows.find(r => r.id === tr.dataset.ingId);
      if (!row) return;
      tr.querySelector('.cell-alt-pct').textContent = `${fmt(isBs() ? row.pctTc : row.pctBs, 2)}%`;
      tr.querySelector('.cell-kg-batch').textContent = fmt((row.pctTc / 100) * state.batchKg, 1);
    });
    updateMixSumDisplay(evalRes);
  }

  function updateMixSumDisplay(evalRes) {
    const sum = evalRes.totalPctInput;
    $('totalPctDisplay').textContent = `${fmt(sum, 2)}%`;
    const badge = $('sumBadge');
    const fill = $('sumFill');
    badge.classList.remove('ok', 'low', 'high');
    fill.classList.remove('ok', 'low', 'high');

    let cls;
    if (Math.abs(sum - 100) <= 0.15) {
      cls = 'ok';
      badge.textContent = 'Completo';
    } else if (sum < 100) {
      cls = 'low';
      badge.textContent = `Falta ${fmt(100 - sum, 2)}%`;
    } else {
      cls = 'high';
      badge.textContent = `Sobra ${fmt(sum - 100, 2)}%`;
    }
    badge.classList.add(cls);
    fill.classList.add(cls);
    fill.style.width = `${clamp(sum, 0, 100)}%`;
  }

  // ---- Indicadores
  function renderKpis(evalRes) {
    const intakeTc = intakeTcPerAnimal(evalRes);
    $('kpiCostTc').textContent = money(evalRes.costPerKgTc, 3);
    $('kpiCostTon').textContent = `${money(evalRes.costPerTonTc)} / tonelada`;
    $('kpiCostBs').textContent = money(evalRes.costPerKgBs, 3);
    $('kpiMsPct').textContent = `Materia seca: ${fmt(evalRes.rationMsPct, 1)}%`;
    $('kpiCostAnimal').textContent = money(intakeTc * evalRes.costPerKgTc);
    $('kpiIntakeTc').textContent = `${fmt(intakeTc, 2)} kg tal cual/día`;

    const caP = evalRes.caPRatio;
    const note = $('kpiCaPNote');
    note.classList.remove('txt-ok', 'txt-warn');
    if (caP === null) {
      $('kpiCaP').textContent = '—';
      note.textContent = 'Falta fósforo en la mezcla';
      note.classList.add('txt-warn');
      return;
    }
    $('kpiCaP').textContent = `${fmt(caP, 2)} : 1`;
    let ok;
    if (state.speciesId.startsWith('aves_ponedora')) {
      ok = caP >= 5.0;
      note.textContent = ok ? 'Adecuada para postura' : 'Baja para gallina ponedora';
    } else {
      ok = caP >= 1.3 && caP <= 3.0;
      note.textContent = ok ? 'En rango (1.3 – 3.0 : 1)' : 'Revisar: ideal 1.3 – 3.0 : 1';
    }
    note.classList.add(ok ? 'txt-ok' : 'txt-warn');
  }

  // ---- Balance nutricional
  function nutrientStatus(nm, val) {
    const req = state.requirements[nm.key] || { min: 0, max: nm.maxDefault };
    const minV = toNum(req.min);
    const maxV = toNum(req.max, nm.maxDefault);
    const hasMax = maxV < nm.maxDefault - 1e-6;

    let status = 'ok';
    let label = 'En rango';
    if (minV > 0 && val < minV - 0.01) {
      status = 'low';
      label = 'Déficit';
    } else if (hasMax && val > maxV + 0.01) {
      status = 'high';
      label = 'Exceso';
    }

    // Escala de la barra: la banda marca el rango objetivo y el relleno el aporte.
    const scale = Math.max(hasMax ? maxV * 1.25 : minV * 1.5, val * 1.1, 0.0001);
    return {
      req, status, label,
      bandLeft: clamp((minV / scale) * 100, 0, 100),
      bandWidth: clamp(((hasMax ? maxV : scale) - minV) / scale * 100, 0, 100),
      fill: clamp((val / scale) * 100, 0, 100)
    };
  }

  function nutrientBarHtml(s) {
    return `<span class="nut-band" style="left:${s.bandLeft.toFixed(1)}%;width:${s.bandWidth.toFixed(1)}%"></span>
            <span class="nut-fill fill-${s.status}" style="width:${s.fill.toFixed(1)}%"></span>`;
  }

  function renderNutrientTable(evalRes) {
    $('nutrientTableBody').innerHTML = NUTRIENTS.map(nm => {
      const val = evalRes.nutrientsActive[nm.key] || 0;
      const s = nutrientStatus(nm, val);
      const step = nm.decimals === 2 ? '0.05' : '0.5';
      return `
        <tr data-nut-key="${esc(nm.key)}">
          <td class="r-name"><strong>${esc(nm.label)}</strong> <span class="muted unit">${esc(nm.unit)}</span></td>
          <td class="r-min num" data-label="Mín">
            <input type="number" class="inline-num inline-num-sm inp-req-min" step="${step}" min="0" value="${s.req.min ?? 0}" inputmode="decimal" aria-label="Mínimo ${esc(nm.label)}" />
          </td>
          <td class="r-val num" data-label="Aporte">
            <div class="nut-val-wrap">
              <strong class="mono">${fmt(val, nm.decimals)}</strong>
              <div class="nut-bar">${nutrientBarHtml(s)}</div>
            </div>
          </td>
          <td class="r-max num" data-label="Máx">
            <input type="number" class="inline-num inline-num-sm inp-req-max" step="${step}" min="0" value="${s.req.max ?? nm.maxDefault}" inputmode="decimal" aria-label="Máximo ${esc(nm.label)}" />
          </td>
          <td class="r-status"><span class="status-pill ${s.status}">${s.label}</span></td>
        </tr>`;
    }).join('');
  }

  // ---- Gráfico de dona
  function renderDonutChart(evalRes) {
    const svgBox = $('donutChartContainer');
    const legendBox = $('donutLegend');
    const rows = evalRes.rows.filter(r => r.pctInput > 0.01).sort((a, b) => b.pctInput - a.pctInput);

    if (!rows.length || evalRes.totalPctInput <= 0) {
      svgBox.innerHTML = `<svg viewBox="0 0 180 180"><circle cx="90" cy="90" r="64" fill="none" stroke="var(--line)" stroke-width="22"/></svg>`;
      legendBox.innerHTML = `<p class="muted">Agrega porcentajes a los ingredientes para ver la composición.</p>`;
      return;
    }

    const total = evalRes.totalPctInput;
    const totalCost = rows.reduce((s, r) => s + r.costContributionPerKgTc, 0);
    const slices = rows.slice(0, 7);
    if (rows.length > 7) {
      const rest = rows.slice(7);
      slices.push({
        name: `Otros (${rest.length})`,
        pctInput: rest.reduce((s, r) => s + r.pctInput, 0),
        costContributionPerKgTc: rest.reduce((s, r) => s + r.costContributionPerKgTc, 0)
      });
    }

    const radius = 64;
    const circ = 2 * Math.PI * radius;
    let offset = 0;
    const circles = slices.map((s, i) => {
      const dash = (s.pctInput / total) * circ;
      const el = `<circle cx="90" cy="90" r="${radius}" fill="none" stroke="${PALETTE[i % PALETTE.length]}" stroke-width="22"
        stroke-dasharray="${dash.toFixed(2)} ${(circ - dash).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}"
        transform="rotate(-90 90 90)"><title>${esc(s.name)}: ${fmt((s.pctInput / total) * 100, 1)}%</title></circle>`;
      offset += dash;
      return el;
    }).join('');

    svgBox.innerHTML = `
      <svg viewBox="0 0 180 180" role="img" aria-label="Composición de la mezcla">
        ${circles}
        <text x="90" y="84" text-anchor="middle" class="donut-small">${rows.length} insumos</text>
        <text x="90" y="104" text-anchor="middle" class="donut-big">${esc(money(evalRes.costPerKgTc, 3))}</text>
        <text x="90" y="118" text-anchor="middle" class="donut-small">por kg</text>
      </svg>`;

    legendBox.innerHTML = slices.map((s, i) => {
      const pct = (s.pctInput / total) * 100;
      const costShare = totalCost > 0 ? (s.costContributionPerKgTc / totalCost) * 100 : 0;
      return `
        <div class="legend-item">
          <span class="legend-dot" style="background:${PALETTE[i % PALETTE.length]}"></span>
          <span class="legend-name" title="${esc(s.name)}">${esc(s.name)}</span>
          <span class="legend-vals mono"><strong>${fmt(pct, 1)}%</strong><span class="muted">${fmt(costShare, 0)}% costo</span></span>
        </div>`;
    }).join('');
  }

  // ---- Hoja de mezcla
  function renderMixSheet(evalRes) {
    const intakeTc = intakeTcPerAnimal(evalRes);
    const herdDailyTc = intakeTc * state.numAnimals;
    const periodTc = herdDailyTc * state.days;

    $('msBatchTitle').textContent = fmt(state.batchKg, 0);
    $('msDaysTitle').textContent = state.days;

    const box = (label, value, accent) =>
      `<div class="summary-box${accent ? ' accent' : ''}"><span>${label}</span><strong class="mono">${value}</strong></div>`;
    $('mixsheetSummary').innerHTML = [
      box('Total del lote por día', `${fmt(herdDailyTc, 1)} kg`),
      box(`Total para ${state.days} día(s)`, `${fmt(periodTc, 1)} kg`),
      box(`Baches de ${fmt(state.batchKg, 0)} kg`, fmt(periodTc / Math.max(1, state.batchKg), 2)),
      box('Costo por bache', esc(money(evalRes.costPerKgTc * state.batchKg)), true)
    ].join('');

    const used = evalRes.rows.filter(r => r.pctTc > 0.005);
    if (!used.length) {
      $('mixsheetBody').innerHTML = `<tr><td colspan="10" class="empty-cell">No hay ingredientes con inclusión mayor a 0%.</td></tr>`;
      $('mixsheetFoot').innerHTML = '';
      return;
    }

    let accum = 0, sumCost = 0, sumAnimal = 0, sumPeriod = 0;
    $('mixsheetBody').innerHTML = used.map((r, idx) => {
      const frac = r.pctTc / 100;
      const kgAnimal = intakeTc * frac;
      const kgBatch = state.batchKg * frac;
      const kgPeriod = periodTc * frac;
      const cost = kgBatch * r.pricePerKgTc;
      accum += kgBatch;
      sumCost += cost;
      sumAnimal += kgAnimal;
      sumPeriod += kgPeriod;
      return `
        <tr>
          <td class="mono">${idx + 1}</td>
          <td class="sticky-col"><strong>${esc(r.name)}</strong></td>
          <td><span class="cat-badge ${CATEGORY_CLASS[r.category] || ''}">${esc(r.category)}</span></td>
          <td class="num mono">${fmt(r.pctBs, 2)}%</td>
          <td class="num mono"><strong>${fmt(r.pctTc, 2)}%</strong></td>
          <td class="num mono">${fmt(kgAnimal, 3)}</td>
          <td class="num mono hl"><strong>${fmt(kgBatch, 2)}</strong></td>
          <td class="num mono">${fmt(accum, 2)}</td>
          <td class="num mono">${fmt(kgPeriod, 1)}</td>
          <td class="num mono">${esc(money(cost))}</td>
        </tr>`;
    }).join('');

    $('mixsheetFoot').innerHTML = `
      <tr>
        <td></td>
        <td class="sticky-col">TOTAL</td>
        <td></td>
        <td class="num mono">${fmt(100, 2)}%</td>
        <td class="num mono">${fmt(100, 2)}%</td>
        <td class="num mono">${fmt(sumAnimal, 3)} kg</td>
        <td class="num mono hl">${fmt(accum, 2)} kg</td>
        <td class="num mono">—</td>
        <td class="num mono">${fmt(sumPeriod, 1)} kg</td>
        <td class="num mono">${esc(money(sumCost))}</td>
      </tr>`;
  }

  // ---- Banco de ingredientes
  function renderDbTable() {
    const q = state.dbSearch.trim().toLowerCase();
    const list = state.ingredients.filter(ing =>
      (!q || ing.name.toLowerCase().includes(q)) &&
      (state.dbCategory === 'all' || ing.category === state.dbCategory));

    $('dbCount').textContent = state.ingredients.length;

    if (!list.length) {
      $('dbTableBody').innerHTML = `<tr><td colspan="15" class="empty-cell">No hay ingredientes que coincidan con la búsqueda.</td></tr>`;
      return;
    }

    const nutInput = (key, step, value) =>
      `<td class="num"><input type="number" class="inline-num inline-num-sm db-nut" data-key="${key}" step="${step}" min="0" value="${value}" inputmode="decimal" /></td>`;

    $('dbTableBody').innerHTML = list.map(ing => {
      const n = ing.nutrients;
      return `
        <tr data-db-id="${esc(ing.id)}" class="${ing.active ? '' : 'row-inactive'}">
          <td class="c-check"><label class="chk"><input type="checkbox" class="db-active" ${ing.active ? 'checked' : ''} aria-label="Activo" /><span></span></label></td>
          <td class="sticky-col"><strong>${esc(ing.name)}</strong>${ing.ruminantOnly ? ' <span class="tag-rum" title="Solo rumiantes">R</span>' : ''}</td>
          <td><span class="cat-badge ${CATEGORY_CLASS[ing.category] || ''}">${esc(ing.category)}</span></td>
          <td class="num"><input type="number" class="inline-num db-price" step="0.005" min="0" value="${ing.pricePerKgTc}" inputmode="decimal" /></td>
          <td class="num"><input type="number" class="inline-num inline-num-sm db-ms" step="0.5" min="1" max="100" value="${ing.ms}" inputmode="decimal" /></td>
          ${nutInput('pc', '0.1', n.pc)}
          ${nutInput('em', '0.01', n.em)}
          ${nutInput('tnd', '0.5', n.tnd)}
          ${nutInput('fdn', '0.5', n.fdn)}
          ${nutInput('fc', '0.5', n.fc)}
          ${nutInput('ee', '0.1', n.ee)}
          ${nutInput('ca', '0.01', n.ca)}
          ${nutInput('p', '0.01', n.p)}
          ${nutInput('lis', '0.01', n.lis)}
          <td class="no-print">
            <button type="button" class="icon-btn icon-btn-danger btn-del-ing" title="Eliminar ${esc(ing.name)}" aria-label="Eliminar ${esc(ing.name)}">${icon('trash')}</button>
          </td>
        </tr>`;
    }).join('');
  }

  // ---- Cuadrado de Pearson
  function populatePearsonSelectors() {
    const selA = $('pearsonIngA');
    const selB = $('pearsonIngB');
    const prevA = selA.value || 'maiz_molido';
    const prevB = selB.value || 'harina_soya_48';
    const opts = state.ingredients.map(i => `<option value="${esc(i.id)}">${esc(i.name)}</option>`).join('');
    selA.innerHTML = opts;
    selB.innerHTML = opts;
    if (state.ingredients.some(i => i.id === prevA)) selA.value = prevA;
    if (state.ingredients.some(i => i.id === prevB)) selB.value = prevB;
    syncPearsonInputsFromIngs();
  }

  function syncPearsonInputsFromIngs() {
    const key = $('pearsonNutrient').value;
    const ingA = state.ingredients.find(i => i.id === $('pearsonIngA').value);
    const ingB = state.ingredients.find(i => i.id === $('pearsonIngB').value);
    if (ingA) $('pearsonValA').value = ingA.nutrients[key] ?? 0;
    if (ingB) $('pearsonValB').value = ingB.nutrients[key] ?? 0;
    updatePearsonCalculation();
  }

  function readPearson() {
    return {
      valA: toNum($('pearsonValA').value),
      valB: toNum($('pearsonValB').value),
      target: toNum($('pearsonTarget').value),
      totalKg: Math.max(1, toNum($('pearsonTotalKg').value, 1000))
    };
  }

  function updatePearsonCalculation() {
    const { valA, valB, target, totalKg } = readPearson();
    const ingA = state.ingredients.find(i => i.id === $('pearsonIngA').value);
    const ingB = state.ingredients.find(i => i.id === $('pearsonIngB').value);
    const nameA = ingA ? ingA.name : 'Ingrediente A';
    const nameB = ingB ? ingB.name : 'Ingrediente B';
    const short = s => (s.length > 18 ? `${s.slice(0, 17)}…` : s);

    const res = pearsonSquare(valA, valB, target);
    $('btnApplyPearson').disabled = !res.ok;
    if (!res.ok) {
      $('pearsonError').textContent = res.error;
      $('pearsonError').classList.remove('hidden');
      $('pearsonResultBox').innerHTML = '<em class="muted">La meta debe quedar entre los valores de ambos ingredientes.</em>';
      $('pearsonSvgContainer').innerHTML = '';
      return;
    }

    $('pearsonError').classList.add('hidden');
    const kgA = (res.pctA / 100) * totalKg;
    const kgB = (res.pctB / 100) * totalKg;

    $('pearsonResultBox').innerHTML = `
      <div class="pearson-res-title">Para ${fmt(totalKg, 0)} kg de mezcla:</div>
      <div class="pearson-res-row a"><span>${esc(nameA)}</span><strong class="mono">${fmt(res.pctA, 2)}% · ${fmt(kgA, 1)} kg</strong></div>
      <div class="pearson-res-row b"><span>${esc(nameB)}</span><strong class="mono">${fmt(res.pctB, 2)}% · ${fmt(kgB, 1)} kg</strong></div>`;

    $('pearsonSvgContainer').innerHTML = `
      <svg viewBox="0 0 400 240" class="pearson-svg" role="img" aria-label="Diagrama del cuadrado de Pearson">
        <rect x="125" y="45" width="150" height="140" rx="12" fill="var(--surface-2)" stroke="var(--line)" stroke-width="1.5"/>
        <line x1="125" y1="45" x2="275" y2="185" stroke="var(--primary)" stroke-width="2.2" stroke-dasharray="5 4"/>
        <line x1="125" y1="185" x2="275" y2="45" stroke="var(--accent)" stroke-width="2.2" stroke-dasharray="5 4"/>
        <circle cx="200" cy="115" r="30" fill="var(--primary)"/>
        <text x="200" y="109" text-anchor="middle" fill="#fff" font-size="10" font-weight="600">META</text>
        <text x="200" y="126" text-anchor="middle" fill="#fff" font-size="14" font-weight="700">${fmt(target, 2)}</text>

        <text x="115" y="40" text-anchor="end" class="ps-name">${esc(short(nameA))}</text>
        <text x="115" y="58" text-anchor="end" class="ps-val" fill="var(--primary)">${fmt(valA, 2)}</text>
        <text x="115" y="182" text-anchor="end" class="ps-name">${esc(short(nameB))}</text>
        <text x="115" y="200" text-anchor="end" class="ps-val" fill="var(--accent-dark)">${fmt(valB, 2)}</text>

        <text x="285" y="42" class="ps-val" fill="var(--primary)">${fmt(res.partsA, 2)} partes</text>
        <text x="285" y="60" class="ps-name">= ${fmt(res.pctA, 1)}% de A</text>
        <text x="285" y="182" class="ps-val" fill="var(--accent-dark)">${fmt(res.partsB, 2)} partes</text>
        <text x="285" y="200" class="ps-name">= ${fmt(res.pctB, 1)}% de B</text>
      </svg>`;
  }

  // ---- Render general
  function renderAll() {
    const evalRes = evaluate();
    renderHeaderContext();
    renderBanners();
    renderMixTable(evalRes);
    renderKpis(evalRes);
    renderNutrientTable(evalRes);
    renderDonutChart(evalRes);
    renderMixSheet(evalRes);
    renderDbTable();
    populatePearsonSelectors();
  }

  function refreshCalculations() {
    const evalRes = evaluate();
    updateMixRowCells(evalRes);
    renderBanners();
    renderKpis(evalRes);
    renderNutrientTable(evalRes);
    renderDonutChart(evalRes);
    renderMixSheet(evalRes);
  }

  // ================================================================ 6. ACCIONES
  function switchTab(name) {
    document.querySelectorAll('.tab-btn').forEach(b => {
      const on = b.dataset.tab === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', String(on));
    });
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.toggle('active', p.id === `tab-${name}`));
  }

  function runOptimization() {
    const res = optimizeRation({
      ingredients: state.ingredients,
      requirements: state.requirements,
      basis: state.basis,
      nutrientsMeta: NUTRIENTS
    });

    switchTab('formulator');

    if (!res.ok) {
      state.lastSolverInfo = { error: res.error };
      renderBanners();
      toast('No se pudo optimizar. Revisa el aviso.', 'err');
    } else {
      for (const ing of state.ingredients) state.pctMap[ing.id] = res.pctMap[ing.id] || 0;
      state.lastSolverInfo = {
        feasible: res.feasible,
        relaxed: res.relaxed,
        diagnostics: res.diagnostics || [],
        costPerTonTc: evaluate().costPerTonTc
      };
      renderAll();
      toast(res.feasible ? 'Fórmula optimizada a mínimo costo' : 'Mezcla aproximada: revisa el aviso', res.feasible ? 'ok' : 'warn');
    }
    $('solverBanner').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function normalizeMix() {
    const total = Object.values(state.pctMap).reduce((s, v) => s + toNum(v), 0);
    if (total <= 0) {
      toast('Primero asigna algún porcentaje', 'warn');
      return;
    }
    for (const key of Object.keys(state.pctMap)) {
      state.pctMap[key] = Number(((toNum(state.pctMap[key]) / total) * 100).toFixed(2));
    }
    state.lastSolverInfo = null;
    renderAll();
  }

  function clearMix() {
    for (const k of Object.keys(state.pctMap)) state.pctMap[k] = 0;
    state.lastSolverInfo = null;
    renderAll();
  }

  function changeBasis(basis) {
    if (state.basis === basis) return;
    const evalRes = evaluate();
    evalRes.rows.forEach(r => {
      state.pctMap[r.id] = Number((basis === 'bs' ? r.pctBs : r.pctTc).toFixed(2));
    });
    state.basis = basis;
    state.lastSolverInfo = null;
    syncInputsFromState();
    renderAll();
  }

  function exportCsv() {
    const evalRes = evaluate();
    const profile = getProfile();
    const intakeTc = intakeTcPerAnimal(evalRes);

    const lines = [
      ['NutriRacion Pro - Reporte de formulacion'],
      ['Especie y etapa', `${profile.species} - ${profile.stage}`],
      ['Base de calculo', isBs() ? 'Base Seca (MS)' : 'Tal Cual (TC)'],
      ['Moneda', state.currency],
      ['Costo por kg tal cual', evalRes.costPerKgTc.toFixed(4)],
      ['Costo por tonelada TC', evalRes.costPerTonTc.toFixed(2)],
      ['Materia seca de la dieta (%)', evalRes.rationMsPct.toFixed(2)],
      [],
      ['Ingrediente', 'Categoria', 'Precio/kg TC', 'MS %', '% Base Seca', '% Tal Cual', 'kg/animal/dia TC', `kg/bache (${state.batchKg} kg)`]
    ];

    evalRes.rows.filter(r => r.pctTc > 0).forEach(r => lines.push([
      r.name, r.category, r.pricePerKgTc.toFixed(3), r.ms.toFixed(1), r.pctBs.toFixed(2),
      r.pctTc.toFixed(2), (intakeTc * r.pctTc / 100).toFixed(3), (state.batchKg * r.pctTc / 100).toFixed(2)
    ]));

    lines.push([], ['Nutriente', 'Unidad', 'Minimo', 'Aporte', 'Maximo']);
    NUTRIENTS.forEach(nm => {
      const req = state.requirements[nm.key] || {};
      lines.push([nm.label, nm.unit, req.min ?? 0, (evalRes.nutrientsActive[nm.key] || 0).toFixed(nm.decimals), req.max ?? nm.maxDefault]);
    });

    const csv = '﻿' + lines
      .map(row => row.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(','))
      .join('\r\n');

    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `racion_${profile.id}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast('CSV descargado', 'ok');
  }

  // ---- Fórmulas guardadas
  function openSaveRation() {
    const profile = getProfile();
    $('saveRationName').value = `${profile.stage} (${new Date().toLocaleDateString(LOCALE)})`;
    $('saveRationWhere').textContent = state.store.kind === 'remote'
      ? 'Se guardará en tu cuenta de Supabase.'
      : 'Se guardará en este navegador (modo local).';
    openModal('modalSaveRation');
  }

  async function saveRation(name) {
    const profile = getProfile();
    const ration = {
      name,
      speciesId: state.speciesId,
      speciesLabel: `${profile.species} - ${profile.stage}`,
      basis: state.basis,
      pctMap: clone(state.pctMap),
      requirements: clone(state.requirements),
      numAnimals: state.numAnimals,
      intake: state.intakePerAnimal,
      currency: state.currency,
      costPerKgTc: evaluate().costPerKgTc
    };
    const res = await runSync(() => state.store.addRation(ration), { okMsg: 'Fórmula guardada' });
    if (res.ok) {
      state.savedRations.unshift(res.result);
      renderHeaderContext();
      closeModal('modalSaveRation');
    }
  }

  function renderSavedModal() {
    const box = $('savedListContainer');
    if (!state.savedRations.length) {
      box.innerHTML = `<div class="empty-state">${icon('folder')}<p>Aún no tienes fórmulas guardadas.</p><p class="muted small">Usa “Guardar fórmula” en el formulador.</p></div>`;
      return;
    }
    box.innerHTML = state.savedRations.map(r => `
      <div class="saved-item">
        <div class="saved-info">
          <strong>${esc(r.name)}</strong>
          <span class="muted small">${esc(r.speciesLabel)} · ${r.basis === 'bs' ? 'Base Seca' : 'Tal Cual'} · ${esc(r.date)}</span>
          ${Number.isFinite(r.costPerKgTc) ? `<span class="small mono">${esc(r.currency || '')} ${fmt(r.costPerKgTc, 3)} / kg</span>` : ''}
        </div>
        <div class="saved-actions">
          <button type="button" class="btn btn-sm btn-primary" data-action="load" data-id="${esc(r.id)}">Abrir</button>
          <button type="button" class="icon-btn icon-btn-danger" data-action="delete" data-id="${esc(r.id)}" aria-label="Eliminar ${esc(r.name)}">${icon('trash')}</button>
        </div>
      </div>`).join('');
  }

  function loadRation(r) {
    if (PROFILES.some(p => p.id === r.speciesId)) state.speciesId = r.speciesId;
    state.basis = r.basis === 'tc' ? 'tc' : 'bs';
    state.requirements = clone(r.requirements || getProfile().requirements);
    state.pctMap = {};
    for (const ing of state.ingredients) {
      const pct = toNum(r.pctMap && r.pctMap[ing.id]);
      state.pctMap[ing.id] = pct;
      if (pct > 0) ing.active = true;
    }
    if (r.numAnimals) state.numAnimals = r.numAnimals;
    if (r.intake) state.intakePerAnimal = r.intake;
    if (r.currency) state.currency = r.currency;
    state.lastSolverInfo = null;
    syncInputsFromState();
    renderAll();
    closeModal('modalSaved');
    switchTab('formulator');
    toast(`Fórmula “${r.name}” cargada`, 'ok');
  }

  async function deleteRation(r) {
    const yes = await confirmDialog(`Se eliminará la fórmula “${r.name}”.`, { title: 'Eliminar fórmula', okLabel: 'Eliminar' });
    if (!yes) return;
    const res = await runSync(() => state.store.deleteRation(r.id), { okMsg: 'Fórmula eliminada' });
    if (res.ok) {
      state.savedRations = state.savedRations.filter(x => x.id !== r.id);
      renderSavedModal();
      renderHeaderContext();
    }
    openModal('modalSaved');
  }

  // ---- Ingredientes
  function readNewIngredient() {
    const val = id => toNum($(id).value);
    const id = `custom_${Date.now()}`;
    return {
      id,
      name: $('newIngName').value.trim(),
      category: $('newIngCat').value,
      ruminantOnly: $('newIngRuminantOnly').checked,
      pricePerKgTc: Math.max(0, val('newIngPrice')),
      ms: clamp(toNum($('newIngMs').value, 88), 1, 100),
      minPct: 0,
      maxPct: clamp(toNum($('newIngMax').value, 50), 0, 100),
      active: true,
      nutrients: {
        pc: val('newIngPc'), em: val('newIngEm'), tnd: val('newIngTnd'),
        fdn: val('newIngFdn'), fc: val('newIngFc'), ee: val('newIngEe'),
        ca: val('newIngCa'), p: val('newIngP'), lis: val('newIngLis')
      }
    };
  }

  async function addIngredient(form) {
    const ing = readNewIngredient();
    if (!ing.name) return;
    state.ingredients.push(ing);
    state.pctMap[ing.id] = 0;
    const res = await runSync(() => state.store.saveIngredient(ing, state.ingredients), { okMsg: `“${ing.name}” agregado` });
    if (!res.ok) {
      state.ingredients = state.ingredients.filter(i => i.id !== ing.id);
      delete state.pctMap[ing.id];
      return;
    }
    form.reset();
    closeModal('modalAddIng');
    renderAll();
  }

  async function deleteIngredient(id) {
    const ing = state.ingredients.find(i => i.id === id);
    if (!ing) return;
    const yes = await confirmDialog(`Se eliminará “${ing.name}” de tu banco de ingredientes.`, { title: 'Eliminar ingrediente', okLabel: 'Eliminar' });
    if (!yes) return;
    const remaining = state.ingredients.filter(i => i.id !== id);
    const res = await runSync(() => state.store.deleteIngredient(id, remaining), { okMsg: 'Ingrediente eliminado' });
    if (res.ok) {
      state.ingredients = remaining;
      delete state.pctMap[id];
      renderAll();
    }
  }

  async function resetIngredientBank() {
    const yes = await confirmDialog(
      'Se reemplazará tu banco por los valores de referencia. Perderás los precios editados y los ingredientes que agregaste.',
      { title: 'Restaurar banco de ingredientes', okLabel: 'Restaurar' });
    if (!yes) return;
    const res = await runSync(() => state.store.resetIngredients(DEFAULT_INGREDIENTS), { okMsg: 'Banco restaurado' });
    if (res.ok) {
      state.ingredients = res.result;
      applySpeciesProfile(state.speciesId, true);
    }
  }

  // ================================================================ 7. CUENTA Y SINCRONIZACIÓN
  function renderAccount() {
    const user = DB.user();
    let label = 'Modo local';
    if (DB.isReady()) label = user ? (user.email || 'Mi cuenta').split('@')[0] : 'Iniciar sesión';
    $('accountLabel').textContent = label;
    setSyncState('ok');
  }

  function openAuthModal() {
    const user = DB.user();
    $('authNotConfigured').classList.toggle('hidden', DB.isReady());
    $('formAuth').classList.toggle('hidden', !DB.isReady() || Boolean(user));
    $('authLoggedIn').classList.toggle('hidden', !user);
    $('authMsg').classList.add('hidden');
    if (user) $('authUserEmail').textContent = user.email || '';
    openModal('modalAuth');
  }

  function showAuthMsg(text, type) {
    const el = $('authMsg');
    el.className = `banner banner-${type}`;
    el.textContent = text;
  }

  async function handleAuth(mode) {
    const email = $('authEmail').value.trim();
    const password = $('authPassword').value;
    if (!email || password.length < 6) {
      showAuthMsg('Escribe tu correo y una contraseña de al menos 6 caracteres.', 'warn');
      return;
    }
    const buttons = $('formAuth').querySelectorAll('button');
    buttons.forEach(b => { b.disabled = true; });
    try {
      if (mode === 'signup') {
        const { needsConfirmation } = await DB.signUp(email, password);
        if (needsConfirmation) {
          showAuthMsg('Cuenta creada. Revisa tu correo para confirmarla y luego ingresa.', 'ok');
          return;
        }
      } else {
        await DB.signIn(email, password);
      }
      $('authPassword').value = '';
      closeModal('modalAuth');
    } catch (err) {
      showAuthMsg(err.message, 'err');
    } finally {
      buttons.forEach(b => { b.disabled = false; });
    }
  }

  async function onAuthChanged(user) {
    state.store = DB.getStore();
    renderAccount();
    await loadUserData();
    toast(user ? 'Sesión iniciada: datos sincronizados con la nube' : 'Sesión cerrada: modo local', user ? 'ok' : 'info');
  }

  async function connectSupabase() {
    if (!DB.isConfigured()) return;
    try {
      await DB.init();
    } catch (err) {
      console.error(err);
      toast('No se pudo conectar con Supabase. Se usa el modo local.', 'warn', 5000);
      return;
    }

    // Catálogo de especies desde la base de datos (si falla se usa data.js).
    try {
      const profiles = await DB.loadProfiles();
      if (profiles.length) {
        PROFILES = profiles;
        if (!PROFILES.some(p => p.id === state.speciesId)) state.speciesId = PROFILES[0].id;
        populateSpeciesSelect();
      }
    } catch (err) {
      console.warn('Perfiles desde Supabase no disponibles:', err);
    }

    DB.onAuthChange(onAuthChanged);
    renderAccount();
    if (DB.user()) {
      state.store = DB.getStore();
      renderAccount();
      await loadUserData();
    }
  }

  // ================================================================ 8. EVENTOS
  function bindEvents() {
    // Pestañas
    document.querySelectorAll('.tab-btn').forEach(btn => btn.addEventListener('click', () => {
      switchTab(btn.dataset.tab);
      if (window.innerWidth < 760) window.scrollTo({ top: 0, behavior: 'smooth' });
    }));

    // Barra de control
    $('speciesSelect').addEventListener('change', e => applySpeciesProfile(e.target.value, true));
    $('btnBasisBs').addEventListener('click', () => changeBasis('bs'));
    $('btnBasisTc').addEventListener('click', () => changeBasis('tc'));
    $('currencySelect').addEventListener('change', e => {
      state.currency = e.target.value;
      savePrefs({ currency: state.currency });
      renderAll();
    });

    // Datos del lote
    $('numAnimalsInput').addEventListener('input', e => {
      state.numAnimals = Math.max(1, Math.round(toNum(e.target.value, 1)));
      renderMixSheet(evaluate());
    });
    $('intakeInput').addEventListener('input', e => {
      state.intakePerAnimal = Math.max(0.01, toNum(e.target.value, 0.01));
      refreshCalculations();
    });
    $('batchKgInput').addEventListener('input', e => {
      state.batchKg = Math.max(1, toNum(e.target.value, 1));
      refreshCalculations();
    });
    $('daysInput').addEventListener('input', e => {
      state.days = Math.max(1, Math.round(toNum(e.target.value, 1)));
      renderMixSheet(evaluate());
    });

    // Botones principales
    $('btnOptimizeTop').addEventListener('click', runOptimization);
    $('btnOptimizeMain').addEventListener('click', runOptimization);
    $('btnNormalize').addEventListener('click', normalizeMix);
    $('btnLoadPreset').addEventListener('click', () => {
      applySpeciesProfile(state.speciesId, true);
      toast('Fórmula base cargada', 'info');
    });
    $('btnClearMix').addEventListener('click', clearMix);
    $('btnResetReqs').addEventListener('click', () => {
      state.requirements = clone(getProfile().requirements);
      state.lastSolverInfo = null;
      renderAll();
    });
    $('btnExportCsv').addEventListener('click', exportCsv);
    $('btnPrint').addEventListener('click', () => window.print());
    $('btnMixPrint').addEventListener('click', () => window.print());

    // Guía rápida
    $('btnHideHowto').addEventListener('click', () => {
      $('howto').classList.add('hidden');
      savePrefs({ hideHowto: true });
    });

    // Filtro "solo marcados"
    $('mixOnlyActive').addEventListener('change', e => {
      state.onlyActive = e.target.checked;
      renderMixTable(evaluate());
    });

    // Tabla de composición (eventos delegados)
    const mixBody = $('mixTableBody');
    mixBody.addEventListener('change', e => {
      if (!e.target.classList.contains('chk-active')) return;
      const tr = e.target.closest('tr[data-ing-id]');
      const ing = state.ingredients.find(i => i.id === tr.dataset.ingId);
      if (!ing) return;
      ing.active = e.target.checked;
      tr.classList.toggle('row-inactive', !ing.active);
      if (!ing.active) {
        state.pctMap[ing.id] = 0;
        const slider = tr.querySelector('.pct-slider');
        slider.value = 0;
        slider.style.setProperty('--val', '0%');
        tr.querySelector('.inp-pct').value = '0.00';
      }
      persistIngredient(ing);
      refreshCalculations();
    });

    mixBody.addEventListener('input', e => {
      const tr = e.target.closest('tr[data-ing-id]');
      if (!tr) return;
      const ing = state.ingredients.find(i => i.id === tr.dataset.ingId);
      if (!ing) return;
      const cls = e.target.classList;

      if (cls.contains('inp-price')) {
        ing.pricePerKgTc = Math.max(0, toNum(e.target.value));
        persistIngredient(ing);
        refreshCalculations();
      } else if (cls.contains('inp-min')) {
        ing.minPct = clamp(toNum(e.target.value), 0, 100);
        persistIngredient(ing);
      } else if (cls.contains('inp-max')) {
        ing.maxPct = clamp(toNum(e.target.value), 0, 100);
        persistIngredient(ing);
      } else if (cls.contains('pct-slider') || cls.contains('inp-pct')) {
        const v = clamp(toNum(e.target.value), 0, 100);
        state.pctMap[ing.id] = v;
        if (v > 0 && !ing.active) {
          ing.active = true;
          tr.classList.remove('row-inactive');
          tr.querySelector('.chk-active').checked = true;
          persistIngredient(ing);
        }
        const slider = tr.querySelector('.pct-slider');
        if (cls.contains('pct-slider')) tr.querySelector('.inp-pct').value = v.toFixed(2);
        else slider.value = v;
        slider.style.setProperty('--val', `${v}%`);
        state.lastSolverInfo = null;
        refreshCalculations();
      }
    });

    // Requerimientos (solo se actualiza la fila, para no perder el foco)
    $('nutrientTableBody').addEventListener('input', e => {
      const tr = e.target.closest('tr[data-nut-key]');
      if (!tr) return;
      const key = tr.dataset.nutKey;
      const nm = NUTRIENTS.find(n => n.key === key);
      if (!state.requirements[key]) state.requirements[key] = { min: 0, max: nm.maxDefault };
      if (e.target.classList.contains('inp-req-min')) state.requirements[key].min = Math.max(0, toNum(e.target.value));
      if (e.target.classList.contains('inp-req-max')) state.requirements[key].max = Math.max(0, toNum(e.target.value));

      const val = evaluate().nutrientsActive[key] || 0;
      const s = nutrientStatus(nm, val);
      const pill = tr.querySelector('.status-pill');
      pill.className = `status-pill ${s.status}`;
      pill.textContent = s.label;
      tr.querySelector('.nut-bar').innerHTML = nutrientBarHtml(s);
    });

    // Banco de ingredientes
    $('dbSearchInput').addEventListener('input', e => {
      state.dbSearch = e.target.value;
      renderDbTable();
    });
    $('dbCategoryFilter').addEventListener('change', e => {
      state.dbCategory = e.target.value;
      renderDbTable();
    });

    const dbBody = $('dbTableBody');
    dbBody.addEventListener('input', e => {
      const tr = e.target.closest('tr[data-db-id]');
      if (!tr) return;
      const ing = state.ingredients.find(i => i.id === tr.dataset.dbId);
      if (!ing) return;
      const cls = e.target.classList;
      if (cls.contains('db-price')) ing.pricePerKgTc = Math.max(0, toNum(e.target.value));
      else if (cls.contains('db-ms')) ing.ms = clamp(toNum(e.target.value, 88), 1, 100);
      else if (cls.contains('db-nut')) ing.nutrients[e.target.dataset.key] = Math.max(0, toNum(e.target.value));
      else return;
      persistIngredient(ing);
      const evalRes = evaluate();
      renderMixTable(evalRes);
      renderKpis(evalRes);
      renderNutrientTable(evalRes);
      renderDonutChart(evalRes);
      renderMixSheet(evalRes);
    });
    dbBody.addEventListener('change', e => {
      if (!e.target.classList.contains('db-active')) return;
      const tr = e.target.closest('tr[data-db-id]');
      const ing = state.ingredients.find(i => i.id === tr.dataset.dbId);
      if (!ing) return;
      ing.active = e.target.checked;
      persistIngredient(ing);
      renderAll();
    });
    dbBody.addEventListener('click', e => {
      const btn = e.target.closest('.btn-del-ing');
      if (btn) deleteIngredient(btn.closest('tr[data-db-id]').dataset.dbId);
    });
    $('btnResetDb').addEventListener('click', resetIngredientBank);

    // Nuevo ingrediente
    $('btnAddIngredient').addEventListener('click', () => openModal('modalAddIng'));
    $('formAddIngredient').addEventListener('submit', e => {
      e.preventDefault();
      addIngredient(e.target);
    });

    // Fórmulas guardadas
    $('btnSaveRation').addEventListener('click', openSaveRation);
    $('formSaveRation').addEventListener('submit', e => {
      e.preventDefault();
      const name = $('saveRationName').value.trim();
      if (name) saveRation(name);
    });
    $('btnSavedModal').addEventListener('click', () => {
      renderSavedModal();
      openModal('modalSaved');
    });
    $('savedListContainer').addEventListener('click', e => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const r = state.savedRations.find(x => String(x.id) === btn.dataset.id);
      if (!r) return;
      if (btn.dataset.action === 'load') loadRation(r);
      else if (btn.dataset.action === 'delete') {
        closeModal('modalSaved');
        deleteRation(r);
      }
    });

    // Cuenta
    $('btnAccount').addEventListener('click', openAuthModal);
    $('formAuth').addEventListener('submit', e => {
      e.preventDefault();
      handleAuth('signin');
    });
    $('btnSignUp').addEventListener('click', () => handleAuth('signup'));
    $('btnSignOut').addEventListener('click', async () => {
      try {
        await DB.signOut();
        closeModal('modalAuth');
      } catch (err) {
        toast(err.message, 'err');
      }
    });

    // Cerrar modales (botón, fondo o tecla Escape)
    document.querySelectorAll('[data-close]').forEach(el =>
      el.addEventListener('click', () => {
        if (el.dataset.close === 'modalConfirm') $('confirmCancel').click();
        else closeModal(el.dataset.close);
      }));
    document.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      hideHint();
      const open = [...document.querySelectorAll('.modal:not(.hidden)')].pop();
      if (!open) return;
      if (open.id === 'modalConfirm') $('confirmCancel').click();
      else closeModal(open.id);
    });

    // Ayuda "¿Qué es Base Seca?"
    document.querySelectorAll('.hint').forEach(btn => btn.addEventListener('click', e => {
      e.stopPropagation();
      const pop = $('hintBasis');
      if (!pop.classList.contains('hidden')) return hideHint();
      const r = btn.getBoundingClientRect();
      pop.classList.remove('hidden');
      const left = clamp(r.left + window.scrollX - 20, 8, window.scrollX + document.documentElement.clientWidth - pop.offsetWidth - 8);
      pop.style.left = `${left}px`;
      pop.style.top = `${r.bottom + window.scrollY + 8}px`;
    }));
    document.addEventListener('click', e => {
      if (!e.target.closest('#hintBasis')) hideHint();
    });

    // Cuadrado de Pearson
    ['pearsonNutrient', 'pearsonIngA', 'pearsonIngB'].forEach(id => $(id).addEventListener('change', syncPearsonInputsFromIngs));
    ['pearsonValA', 'pearsonValB', 'pearsonTarget', 'pearsonTotalKg'].forEach(id => $(id).addEventListener('input', updatePearsonCalculation));
    $('btnApplyPearson').addEventListener('click', () => {
      const { valA, valB, target } = readPearson();
      const res = pearsonSquare(valA, valB, target);
      if (!res.ok) return;
      const idA = $('pearsonIngA').value;
      const idB = $('pearsonIngB').value;
      for (const ing of state.ingredients) state.pctMap[ing.id] = 0;
      state.pctMap[idA] = Number(res.pctA.toFixed(2));
      state.pctMap[idB] = Number(res.pctB.toFixed(2));
      state.ingredients.forEach(i => { if (i.id === idA || i.id === idB) i.active = true; });
      state.basis = 'bs';
      state.lastSolverInfo = null;
      syncInputsFromState();
      renderAll();
      switchTab('formulator');
      toast('Mezcla de Pearson aplicada al formulador', 'ok');
    });
  }

  function hideHint() {
    $('hintBasis').classList.add('hidden');
  }

  // ================================================================ 9. ARRANQUE
  async function boot() {
    const prefs = loadPrefs();
    if (prefs.currency) state.currency = prefs.currency;
    if (prefs.hideHowto) $('howto').classList.add('hidden');

    populateSpeciesSelect();
    bindEvents();

    // 1) Arranque inmediato con datos locales.
    state.ingredients = await DB.localStore.loadIngredients(DEFAULT_INGREDIENTS);
    state.savedRations = await DB.localStore.loadRations();
    applySpeciesProfile(state.speciesId, true);
    renderAccount();

    // 2) Si hay Supabase configurado, conectar en segundo plano.
    connectSupabase();
  }

  boot();
})();
