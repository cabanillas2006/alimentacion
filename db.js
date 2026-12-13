/**
 * NutriRación Pro — Capa de datos
 *
 * Ofrece la misma interfaz con dos implementaciones:
 *   - local:  localStorage del navegador (sin cuenta, sin internet)
 *   - remota: Supabase (requiere config.js y sesión iniciada)
 *
 * Interfaz de un "store":
 *   loadIngredients(defaults)      -> Promise<Ingrediente[]>
 *   saveIngredient(ing, all)       -> Promise<void>
 *   deleteIngredient(id, all)      -> Promise<void>
 *   resetIngredients(defaults)     -> Promise<Ingrediente[]>
 *   loadRations()                  -> Promise<Racion[]>
 *   addRation(racion)              -> Promise<Racion>   (con id asignado)
 *   deleteRation(id)               -> Promise<void>
 */

window.NUTRI_DB = (function () {
  'use strict';

  const SDK_URL = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js';
  const LS_INGS = 'nutriracion_ingredients_v1';
  const LS_SAVED = 'nutriracion_saved_v1';
  const NUT_KEYS = ['pc', 'em', 'tnd', 'fdn', 'fc', 'ee', 'ca', 'p', 'lis'];

  const cfg = window.NUTRI_CONFIG || {};
  const configured = Boolean(cfg.supabaseUrl && cfg.supabaseAnonKey);

  let client = null;
  let currentUser = null;
  const authListeners = [];

  // ---------------------------------------------------------------- utilidades
  const clone = obj => JSON.parse(JSON.stringify(obj));
  const toNum = (v, fallback = 0) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };

  function lsGet(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function lsSet(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Almacenamiento no disponible (modo privado o file://): se trabaja solo en memoria.
    }
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      if (window.supabase && window.supabase.createClient) return resolve();
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error('No se pudo descargar la librería de Supabase'));
      document.head.appendChild(s);
    });
  }

  // Elimina porcentajes en cero para guardar fórmulas compactas.
  function compactMix(pctMap) {
    const out = {};
    for (const [k, v] of Object.entries(pctMap || {})) {
      const n = toNum(v);
      if (n > 0) out[k] = n;
    }
    return out;
  }

  // ---------------------------------------------------------------- mapeos BD <-> app
  function rowToIngredient(r) {
    const nutrients = {};
    for (const k of NUT_KEYS) nutrients[k] = toNum(r[k]);
    return {
      id: r.codigo,
      name: r.nombre,
      category: r.categoria,
      ruminantOnly: Boolean(r.solo_rumiantes),
      pricePerKgTc: toNum(r.precio_kg_tc),
      ms: toNum(r.ms, 88),
      minPct: toNum(r.min_pct),
      maxPct: toNum(r.max_pct, 100),
      active: Boolean(r.activo),
      nutrients
    };
  }

  function ingredientToRow(ing, orden) {
    const row = {
      user_id: currentUser.id,
      codigo: ing.id,
      nombre: ing.name,
      categoria: ing.category,
      solo_rumiantes: Boolean(ing.ruminantOnly),
      precio_kg_tc: toNum(ing.pricePerKgTc),
      ms: toNum(ing.ms, 88),
      min_pct: toNum(ing.minPct),
      max_pct: Math.max(toNum(ing.minPct), toNum(ing.maxPct, 100)),
      activo: Boolean(ing.active)
    };
    for (const k of NUT_KEYS) row[k] = toNum(ing.nutrients && ing.nutrients[k]);
    if (orden !== undefined) row.orden = orden;
    return row;
  }

  function rowToRation(r) {
    return {
      id: r.id,
      name: r.nombre,
      speciesId: r.perfil_id,
      speciesLabel: r.etiqueta_especie || '',
      basis: r.base,
      pctMap: r.mezcla || {},
      requirements: r.requerimientos || {},
      numAnimals: r.num_animales,
      intake: r.consumo_animal === null ? null : toNum(r.consumo_animal),
      currency: r.moneda,
      costPerKgTc: r.costo_kg_tc === null ? null : toNum(r.costo_kg_tc),
      date: new Date(r.created_at).toLocaleString('es-PE')
    };
  }

  function rationToRow(x) {
    return {
      user_id: currentUser.id,
      nombre: x.name,
      perfil_id: x.speciesId || null,
      etiqueta_especie: x.speciesLabel || null,
      base: x.basis,
      mezcla: compactMix(x.pctMap),
      requerimientos: x.requirements || {},
      num_animales: x.numAnimals || null,
      consumo_animal: x.intake || null,
      moneda: x.currency || null,
      costo_kg_tc: Number.isFinite(x.costPerKgTc) ? Number(x.costPerKgTc.toFixed(4)) : null
    };
  }

  function rowToProfile(r) {
    const requirements = {};
    for (const q of r.requerimientos || []) {
      requirements[q.nutriente] = { min: toNum(q.minimo), max: toNum(q.maximo) };
    }
    const presetMix = {};
    for (const m of r.mezcla_base || []) presetMix[m.ingrediente] = toNum(m.porcentaje);
    return {
      id: r.id,
      species: r.especie,
      stage: r.etapa,
      group: r.grupo,
      defaultBasis: r.base_defecto,
      intakeKgMs: toNum(r.consumo_kg, 1),
      notes: r.notas || '',
      requirements,
      presetMix
    };
  }

  function check(res) {
    if (res.error) throw res.error;
    return res.data;
  }

  // ---------------------------------------------------------------- store local
  const localStore = {
    kind: 'local',

    async loadIngredients(defaults) {
      const stored = lsGet(LS_INGS, null);
      return Array.isArray(stored) && stored.length ? stored : clone(defaults);
    },
    async saveIngredient(_ing, all) {
      lsSet(LS_INGS, all);
    },
    async deleteIngredient(_id, all) {
      lsSet(LS_INGS, all);
    },
    async resetIngredients(defaults) {
      const list = clone(defaults);
      lsSet(LS_INGS, list);
      return list;
    },

    async loadRations() {
      const list = lsGet(LS_SAVED, []);
      if (!Array.isArray(list)) return [];
      // Fórmulas de versiones anteriores no tenían id.
      let changed = false;
      list.forEach((r, i) => {
        if (!r.id) {
          r.id = `local_${Date.now()}_${i}`;
          changed = true;
        }
      });
      if (changed) lsSet(LS_SAVED, list);
      return list;
    },
    async addRation(ration) {
      const saved = { ...clone(ration), id: `local_${Date.now()}`, date: new Date().toLocaleString('es-PE') };
      saved.pctMap = compactMix(saved.pctMap);
      const list = await this.loadRations();
      list.unshift(saved);
      lsSet(LS_SAVED, list);
      return saved;
    },
    async deleteRation(id) {
      const list = (await this.loadRations()).filter(r => r.id !== id);
      lsSet(LS_SAVED, list);
    }
  };

  // ---------------------------------------------------------------- store Supabase
  const remoteStore = {
    kind: 'remote',

    async loadIngredients() {
      const query = () => client.from('ingredientes').select('*')
        .order('orden', { ascending: true })
        .order('created_at', { ascending: true });

      let rows = check(await query());
      if (rows.length === 0) {
        // Primer ingreso: copiar el banco de referencia a la cuenta del usuario.
        check(await client.rpc('clonar_ingredientes_base'));
        rows = check(await query());
      }
      return rows.map(rowToIngredient);
    },
    async saveIngredient(ing, all) {
      const orden = Math.max(0, all.findIndex(i => i.id === ing.id)) + 1;
      check(await client.from('ingredientes')
        .upsert(ingredientToRow(ing, orden), { onConflict: 'user_id,codigo' }));
    },
    async deleteIngredient(id) {
      check(await client.from('ingredientes').delete()
        .eq('user_id', currentUser.id).eq('codigo', id));
    },
    async resetIngredients() {
      check(await client.rpc('restaurar_ingredientes_base'));
      return this.loadIngredients();
    },

    async loadRations() {
      const rows = check(await client.from('raciones').select('*')
        .order('created_at', { ascending: false }));
      return rows.map(rowToRation);
    },
    async addRation(ration) {
      const row = check(await client.from('raciones').insert(rationToRow(ration)).select().single());
      return rowToRation(row);
    },
    async deleteRation(id) {
      check(await client.from('raciones').delete().eq('id', id));
    }
  };

  // ---------------------------------------------------------------- sesión
  const AUTH_ERRORS = [
    [/invalid login credentials/i, 'Correo o contraseña incorrectos.'],
    [/already registered|already exists/i, 'Ese correo ya tiene una cuenta. Usa "Ingresar".'],
    [/email not confirmed/i, 'Confirma tu correo (revisa tu bandeja) antes de ingresar.'],
    [/password should be at least/i, 'La contraseña debe tener al menos 6 caracteres.'],
    [/rate limit|too many/i, 'Demasiados intentos. Espera un momento e inténtalo de nuevo.'],
    [/failed to fetch|network/i, 'Sin conexión con Supabase. Revisa tu internet o la URL del proyecto.']
  ];

  function friendlyError(err) {
    const msg = (err && (err.message || err.error_description)) || String(err);
    const hit = AUTH_ERRORS.find(([re]) => re.test(msg));
    return hit ? hit[1] : msg;
  }

  async function init() {
    if (!configured) return;
    await loadScript(SDK_URL);
    client = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    const { data } = await client.auth.getSession();
    currentUser = (data && data.session && data.session.user) || null;

    client.auth.onAuthStateChange((_event, session) => {
      const next = (session && session.user) || null;
      const changed = (next && next.id) !== (currentUser && currentUser.id);
      currentUser = next;
      // Fuera del callback: Supabase recomienda no hacer otras llamadas dentro de él.
      if (changed) setTimeout(() => authListeners.forEach(fn => fn(currentUser)), 0);
    });
  }

  async function signIn(email, password) {
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw new Error(friendlyError(error));
  }

  async function signUp(email, password) {
    const { data, error } = await client.auth.signUp({ email, password });
    if (error) throw new Error(friendlyError(error));
    // Si el proyecto exige confirmar el correo no hay sesión todavía.
    return { needsConfirmation: !data.session };
  }

  async function signOut() {
    const { error } = await client.auth.signOut();
    if (error) throw new Error(friendlyError(error));
  }

  async function loadProfiles() {
    const rows = check(await client.from('perfiles_especie')
      .select('*, requerimientos(*), mezcla_base(*)')
      .order('orden', { ascending: true }));
    return rows.map(rowToProfile);
  }

  return {
    init,
    isConfigured: () => configured,
    isReady: () => Boolean(client),
    user: () => currentUser,
    onAuthChange: fn => authListeners.push(fn),
    getStore: () => (client && currentUser ? remoteStore : localStore),
    localStore,
    signIn,
    signUp,
    signOut,
    loadProfiles,
    friendlyError
  };
})();
