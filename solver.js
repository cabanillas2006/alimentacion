/**
 * NutriRación Pro - Motor de Formulación Nutricional
 * Incluye:
 *  1. Evaluador nutricional (Base Seca <-> Tal Cual, Relación Ca:P, Costos, Lotes)
 *  2. Optimizador Lineal (Método Simplex en Dos Fases + Diagnóstico por Programación de Metas)
 *  3. Calculadora del Cuadrado de Pearson (Simple y Compuesto)
 */

window.NUTRI_SOLVER = (function () {
  const EPS = 1e-8;

  /**
   * Calcula el perfil nutricional aportado por una mezcla dada.
   * @param {Array} ingredients - Lista completa de ingredientes
   * @param {Object} pctMap - Mapa { id: porcentaje } (en la base indicada por `basis`: 'bs' o 'tc')
   * @param {string} basis - 'bs' (Base Seca) o 'tc' (Tal Cual / Como Ofrecido)
   * @returns {Object} Resumen completo de aportes, conversión BS<->TC y costos
   */
  function evaluateRation(ingredients, pctMap, basis) {
    const rows = [];
    let totalPctInput = 0;
    let totalMsFromTc = 0; // g de MS por 100g Tal Cual (si basis === 'tc')
    let totalTcFromBs = 0; // g de Tal Cual por 100g Base Seca (si basis === 'bs')

    for (const ing of ingredients) {
      const pct = Math.max(0, Number(pctMap[ing.id]) || 0);
      if (pct <= 0) continue;
      totalPctInput += pct;
      const msFrac = Math.max(0.01, (Number(ing.ms) || 88) / 100);
      if (basis === 'bs') {
        totalTcFromBs += pct / msFrac;
      } else {
        totalMsFromTc += pct * msFrac;
      }
    }

    const sums = {
      pc: 0, em: 0, tnd: 0, fdn: 0, fc: 0, ee: 0, ca: 0, p: 0, lis: 0
    };

    let costPer100KgInput = 0;
    let totalMsWeighted = 0;

    for (const ing of ingredients) {
      const pct = Math.max(0, Number(pctMap[ing.id]) || 0);
      const msFrac = Math.max(0.01, (Number(ing.ms) || 88) / 100);
      const priceTc = Math.max(0, Number(ing.pricePerKgTc) || 0);
      const priceBs = priceTc / msFrac;

      let pctBs = 0;
      let pctTc = 0;

      if (totalPctInput > 0) {
        if (basis === 'bs') {
          pctBs = pct;
          const tcRaw = pct / msFrac;
          pctTc = totalTcFromBs > 0 ? (tcRaw / totalTcFromBs) * 100 : 0;
          costPer100KgInput += pct * priceBs;
        } else {
          pctTc = pct;
          const msRaw = pct * msFrac;
          pctBs = totalMsFromTc > 0 ? (msRaw / totalMsFromTc) * 100 : 0;
          costPer100KgInput += pct * priceTc;
        }
      }

      if (pct > 0) {
        totalMsWeighted += pctTc * msFrac;
      }

      // Contribución nutricional:
      // En Base Seca (basis === 'bs'): cada ingrediente aporta pct/100 * nutriente_BS
      // En Tal Cual (basis === 'tc'): cada ingrediente aporta pct/100 * (nutriente_BS * msFrac)
      const factor = basis === 'bs' ? (pct / 100) : ((pct / 100) * msFrac);
      for (const k of Object.keys(sums)) {
        sums[k] += factor * (Number(ing.nutrients[k]) || 0);
      }

      const rowCostTc = (pctTc / 100) * priceTc;
      rows.push({
        id: ing.id,
        name: ing.name,
        category: ing.category,
        ms: Number(ing.ms) || 88,
        pricePerKgTc: priceTc,
        pricePerKgBs: priceBs,
        pctInput: pct,
        pctBs,
        pctTc,
        costContributionPerKgTc: rowCostTc
      });
    }

    // Porcentaje promedio de Materia Seca de la dieta Tal Cual
    let rationMsPct = 0;
    if (totalPctInput > 0) {
      if (basis === 'bs') {
        rationMsPct = totalTcFromBs > 0 ? (totalPctInput / totalTcFromBs) * 100 : 0;
      } else {
        rationMsPct = (totalMsFromTc / totalPctInput) * 100;
      }
    }

    // Costos normalizados por kg de mezcla en BS y en TC
    let costPerKgBs = 0;
    let costPerKgTc = 0;
    if (totalPctInput > 0) {
      if (basis === 'bs') {
        costPerKgBs = costPer100KgInput / totalPctInput;
        costPerKgTc = costPerKgBs * (rationMsPct / 100);
      } else {
        costPerKgTc = costPer100KgInput / totalPctInput;
        costPerKgBs = rationMsPct > 0 ? costPerKgTc / (rationMsPct / 100) : 0;
      }
    }

    // También calculamos equivalentes en Base Seca si se formuló Tal Cual, y viceversa
    const nutrientsBs = {};
    const nutrientsTc = {};
    const msRatio = rationMsPct > 0 ? rationMsPct / 100 : 1;
    for (const k of Object.keys(sums)) {
      if (basis === 'bs') {
        nutrientsBs[k] = sums[k];
        nutrientsTc[k] = sums[k] * msRatio;
      } else {
        nutrientsTc[k] = sums[k];
        nutrientsBs[k] = rationMsPct > 0 ? sums[k] / msRatio : 0;
      }
    }

    const caVal = sums.ca;
    const pVal = sums.p;
    const caPRatio = pVal > 0.001 ? caVal / pVal : null;

    return {
      basis,
      totalPctInput,
      rationMsPct,
      costPerKgBs,
      costPerKgTc,
      costPerTonTc: costPerKgTc * 1000,
      costPerTonBs: costPerKgBs * 1000,
      nutrientsActive: sums,
      nutrientsBs,
      nutrientsTc,
      caPRatio,
      rows
    };
  }

  /**
   * Resuelve un problema LP estándar mediante Simplex de Dos Fases:
   *   min  c^T x
   *   s.a. A_r x (op_r) b_r,  x >= 0
   * donde op_r es '<=', '>=' o '='.
   */
  function solveSimplex(numVars, c, constraints) {
    // Paso 1: Normalizar RHS >= 0 y contar slacks / artificiales
    const normCons = constraints.map(con => {
      const row = con.coeffs.slice(0, numVars);
      let rhs = con.rhs;
      let op = con.op;
      if (rhs < -EPS) {
        for (let j = 0; j < numVars; j++) row[j] = -row[j];
        rhs = -rhs;
        if (op === '<=') op = '>=';
        else if (op === '>=') op = '<=';
      } else if (rhs < 0) {
        rhs = 0;
      }
      return { row, op, rhs };
    });

    let numSlacks = 0;
    let numArts = 0;
    for (const con of normCons) {
      if (con.op === '<=') {
        numSlacks++;
      } else if (con.op === '>=') {
        numSlacks++;
        numArts++;
      } else {
        numArts++;
      }
    }

    const totalVars = numVars + numSlacks + numArts;
    const rhsCol = totalVars;
    const m = normCons.length;
    const tableau = Array.from({ length: m + 1 }, () => new Float64Array(totalVars + 1));
    const basis = new Int32Array(m);
    const isArtificial = new Uint8Array(totalVars);

    let sIdx = numVars;
    let aIdx = numVars + numSlacks;

    for (let r = 0; r < m; r++) {
      const con = normCons[r];
      for (let j = 0; j < numVars; j++) {
        tableau[r][j] = con.row[j];
      }
      tableau[r][rhsCol] = con.rhs;

      if (con.op === '<=') {
        tableau[r][sIdx] = 1;
        basis[r] = sIdx;
        sIdx++;
      } else if (con.op === '>=') {
        tableau[r][sIdx] = -1;
        tableau[r][aIdx] = 1;
        isArtificial[aIdx] = 1;
        basis[r] = aIdx;
        sIdx++;
        aIdx++;
      } else {
        tableau[r][aIdx] = 1;
        isArtificial[aIdx] = 1;
        basis[r] = aIdx;
        aIdx++;
      }
    }

    function pivot(pRow, pCol) {
      const piv = tableau[pRow][pCol];
      for (let j = 0; j <= rhsCol; j++) {
        tableau[pRow][j] /= piv;
      }
      tableau[pRow][pCol] = 1;

      for (let r = 0; r <= m; r++) {
        if (r === pRow) continue;
        const factor = tableau[r][pCol];
        if (Math.abs(factor) < 1e-12) continue;
        for (let j = 0; j <= rhsCol; j++) {
          tableau[r][j] -= factor * tableau[pRow][j];
        }
        tableau[r][pCol] = 0;
      }
      basis[pRow] = pCol;
    }

    function runPhase(allowedMask, maxIters) {
      let useBland = false;
      let degenerateCount = 0;

      for (let iter = 0; iter < maxIters; iter++) {
        let enterCol = -1;
        let bestRc = -1e-7;

        if (!useBland) {
          for (let j = 0; j < totalVars; j++) {
            if (!allowedMask[j]) continue;
            if (tableau[m][j] < bestRc) {
              bestRc = tableau[m][j];
              enterCol = j;
            }
          }
        } else {
          for (let j = 0; j < totalVars; j++) {
            if (!allowedMask[j]) continue;
            if (tableau[m][j] < -1e-7) {
              enterCol = j;
              break;
            }
          }
        }

        if (enterCol === -1) {
          return { status: 'optimal', iters: iter };
        }

        let leaveRow = -1;
        let minRatio = Infinity;
        for (let r = 0; r < m; r++) {
          const a = tableau[r][enterCol];
          if (a > 1e-9) {
            const ratio = Math.max(0, tableau[r][rhsCol]) / a;
            if (
              ratio < minRatio - 1e-11 ||
              (Math.abs(ratio - minRatio) <= 1e-11 && basis[r] < basis[leaveRow])
            ) {
              minRatio = ratio;
              leaveRow = r;
            }
          }
        }

        if (leaveRow === -1) {
          return { status: 'unbounded', iters: iter };
        }

        if (minRatio < 1e-10) {
          degenerateCount++;
          if (degenerateCount > 25) useBland = true;
        } else {
          degenerateCount = 0;
        }

        pivot(leaveRow, enterCol);
      }
      return { status: 'max_iters', iters: maxIters };
    }

    // Fase 1: minimizar suma de variables artificiales
    if (numArts > 0) {
      for (let j = 0; j <= rhsCol; j++) tableau[m][j] = 0;
      for (let j = numVars + numSlacks; j < totalVars; j++) {
        tableau[m][j] = 1;
      }
      for (let r = 0; r < m; r++) {
        if (isArtificial[basis[r]]) {
          for (let j = 0; j <= rhsCol; j++) {
            tableau[m][j] -= tableau[r][j];
          }
        }
      }

      const mask1 = new Uint8Array(totalVars);
      mask1.fill(1);
      const res1 = runPhase(mask1, 2500);
      const wVal = -tableau[m][rhsCol];

      if (res1.status !== 'optimal' || wVal > 1e-4) {
        return { feasible: false, status: 'infeasible', wVal };
      }

      // Sacar variables artificiales básicas que quedaron en 0
      for (let r = 0; r < m; r++) {
        if (isArtificial[basis[r]]) {
          let pivotCol = -1;
          for (let j = 0; j < numVars + numSlacks; j++) {
            if (Math.abs(tableau[r][j]) > 1e-7) {
              pivotCol = j;
              break;
            }
          }
          if (pivotCol !== -1) {
            pivot(r, pivotCol);
          }
        }
      }
    }

    // Fase 2: minimizar c^T x sin permitir variables artificiales
    for (let j = 0; j <= rhsCol; j++) tableau[m][j] = 0;
    for (let j = 0; j < numVars; j++) {
      tableau[m][j] = c[j];
    }
    for (let r = 0; r < m; r++) {
      const bCol = basis[r];
      const cb = tableau[m][bCol];
      if (Math.abs(cb) > 1e-12) {
        for (let j = 0; j <= rhsCol; j++) {
          tableau[m][j] -= cb * tableau[r][j];
        }
      }
    }

    const mask2 = new Uint8Array(totalVars);
    for (let j = 0; j < numVars + numSlacks; j++) mask2[j] = 1;

    const res2 = runPhase(mask2, 2500);
    if (res2.status !== 'optimal') {
      return { feasible: false, status: res2.status };
    }

    const x = new Float64Array(numVars);
    for (let r = 0; r < m; r++) {
      if (basis[r] < numVars) {
        x[basis[r]] = Math.max(0, tableau[r][rhsCol]);
      }
    }

    return {
      feasible: true,
      status: 'optimal',
      x: Array.from(x),
      objective: -tableau[m][rhsCol]
    };
  }

  /**
   * Formula una ración de mínimo costo usando los ingredientes activos y requerimientos.
   * Si es infactible, ejecuta automáticamente una relajación por metas para diagnosticar
   * qué nutrientes o límites impiden la solución y entrega la mezcla más cercana posible.
   */
  function optimizeRation({ ingredients, requirements, basis, nutrientsMeta }) {
    const activeIngs = ingredients.filter(i => i.active);
    if (activeIngs.length === 0) {
      return {
        ok: false,
        error: 'No hay ingredientes activos. Activa al menos 2 ingredientes para formular.'
      };
    }

    const n = activeIngs.length;
    const minBounds = activeIngs.map(i => Math.max(0, Number(i.minPct) || 0));
    const maxBounds = activeIngs.map(i => Math.min(100, Math.max(Number(i.minPct) || 0, Number(i.maxPct) ?? 100)));

    const sumMin = minBounds.reduce((a, b) => a + b, 0);
    const sumMax = maxBounds.reduce((a, b) => a + b, 0);

    if (sumMin > 100 + 1e-4) {
      return {
        ok: false,
        error: `La suma de los porcentajes mínimos de inclusión (${sumMin.toFixed(1)}%) supera el 100%. Reduce algunos mínimos.`
      };
    }
    if (sumMax < 100 - 1e-4) {
      return {
        ok: false,
        error: `La suma de los porcentajes máximos de inclusión (${sumMax.toFixed(1)}%) no alcanza el 100%. Aumenta máximos o activa más ingredientes.`
      };
    }

    // Cambio de variable: y_i = x_i - min_i >= 0, con 0 <= y_i <= max_i - min_i
    const cap = maxBounds.map((u, i) => u - minBounds[i]);
    const remTotal = 100 - sumMin;

    // Costo por 1% de inclusión en la base seleccionada
    const costPerPct = activeIngs.map(ing => {
      const msFrac = Math.max(0.01, (Number(ing.ms) || 88) / 100);
      const priceTc = Math.max(0, Number(ing.pricePerKgTc) || 0);
      const priceBasis = basis === 'bs' ? (priceTc / msFrac) : priceTc;
      return priceBasis / 100;
    });

    // Aporte por cada 1% de inclusión en la base seleccionada
    const getCoeff = (ing, nutKey) => {
      const valBs = Number(ing.nutrients[nutKey]) || 0;
      if (basis === 'bs') return valBs;
      const msFrac = Math.max(0.01, (Number(ing.ms) || 88) / 100);
      return valBs * msFrac;
    };

    const constraints = [];

    // 1. Suma de y_i = 100 - sum(min_i)
    constraints.push({
      coeffs: new Array(n).fill(1),
      op: '=',
      rhs: remTotal
    });

    // 2. Cotas superiores y_i <= max_i - min_i
    for (let i = 0; i < n; i++) {
      if (cap[i] < 100 - 1e-6) {
        const coeffs = new Array(n).fill(0);
        coeffs[i] = 1;
        constraints.push({ coeffs, op: '<=', rhs: cap[i] });
      }
    }

    // 3. Restricciones nutricionales
    const nutConstraints = [];
    for (const nm of nutrientsMeta) {
      const req = requirements[nm.key];
      if (!req) continue;
      const coeffs = activeIngs.map(ing => getCoeff(ing, nm.key));
      const baseContrib = activeIngs.reduce((acc, ing, i) => acc + coeffs[i] * minBounds[i], 0);

      if (req.min !== '' && req.min !== null && req.min !== undefined && Number(req.min) > 0) {
        const minTarget = Number(req.min) * 100;
        nutConstraints.push({
          key: nm.key,
          label: nm.label,
          unit: nm.unit,
          type: 'min',
          targetVal: Number(req.min),
          coeffs,
          op: '>=',
          rhs: minTarget - baseContrib
        });
      }

      if (
        req.max !== '' &&
        req.max !== null &&
        req.max !== undefined &&
        Number(req.max) < nm.maxDefault - 1e-6
      ) {
        const maxTarget = Number(req.max) * 100;
        nutConstraints.push({
          key: nm.key,
          label: nm.label,
          unit: nm.unit,
          type: 'max',
          targetVal: Number(req.max),
          coeffs,
          op: '<=',
          rhs: maxTarget - baseContrib
        });
      }
    }

    const allStrictConstraints = constraints.concat(
      nutConstraints.map(nc => ({ coeffs: nc.coeffs, op: nc.op, rhs: nc.rhs }))
    );

    const strictRes = solveSimplex(n, costPerPct, allStrictConstraints);

    if (strictRes.feasible) {
      const pctMap = {};
      for (let i = 0; i < n; i++) {
        const val = minBounds[i] + strictRes.x[i];
        pctMap[activeIngs[i].id] = Math.abs(val) < 1e-4 ? 0 : Number(val.toFixed(3));
      }
      return {
        ok: true,
        feasible: true,
        relaxed: false,
        pctMap,
        diagnostics: []
      };
    }

    // Si es infactible, resolver mediante Programación por Metas (minimizando desvíos relativos)
    const numDev = nutConstraints.length;
    const totalVars = n + numDev;
    const goalCost = new Array(totalVars).fill(0);

    // Peso mínimo al costo para elegir la opción más barata entre empates
    for (let i = 0; i < n; i++) {
      goalCost[i] = costPerPct[i] * 1e-3;
    }

    const goalConstraints = [];
    // Suma y_i = remTotal
    const sumRow = new Array(totalVars).fill(0);
    for (let i = 0; i < n; i++) sumRow[i] = 1;
    goalConstraints.push({ coeffs: sumRow, op: '=', rhs: remTotal });

    // Cotas superiores
    for (let i = 0; i < n; i++) {
      if (cap[i] < 100 - 1e-6) {
        const row = new Array(totalVars).fill(0);
        row[i] = 1;
        goalConstraints.push({ coeffs: row, op: '<=', rhs: cap[i] });
      }
    }

    // Restricciones nutricionales con variables de desviación d_k >= 0
    nutConstraints.forEach((nc, idx) => {
      const devVar = n + idx;
      const scale = Math.max(0.5, nc.targetVal * 100);
      goalCost[devVar] = 1000 / scale;

      const row = new Array(totalVars).fill(0);
      for (let i = 0; i < n; i++) row[i] = nc.coeffs[i];
      if (nc.op === '>=') {
        row[devVar] = 1; // sum + d_k >= rhs
      } else {
        row[devVar] = -1; // sum - d_k <= rhs
      }
      goalConstraints.push({ coeffs: row, op: nc.op, rhs: nc.rhs });
    });

    const goalRes = solveSimplex(totalVars, goalCost, goalConstraints);
    if (!goalRes.feasible) {
      return {
        ok: false,
        error: 'No se pudo encontrar una mezcla válida con los límites de inclusión actuales.'
      };
    }

    const pctMap = {};
    for (let i = 0; i < n; i++) {
      const val = minBounds[i] + goalRes.x[i];
      pctMap[activeIngs[i].id] = Math.abs(val) < 1e-4 ? 0 : Number(val.toFixed(3));
    }

    const diagnostics = [];
    nutConstraints.forEach((nc, idx) => {
      const dev = goalRes.x[n + idx];
      if (dev > 1e-3) {
        const achieved = activeIngs.reduce((acc, ing, i) => {
          return acc + (pctMap[ing.id] || 0) * nc.coeffs[i];
        }, 0) / 100;
        diagnostics.push({
          key: nc.key,
          label: nc.label,
          unit: nc.unit,
          type: nc.type,
          target: nc.targetVal,
          achieved,
          gap: Math.abs(nc.targetVal - achieved)
        });
      }
    });

    return {
      ok: true,
      feasible: false,
      relaxed: true,
      pctMap,
      diagnostics
    };
  }

  /**
   * Cuadrado de Pearson Simple para 2 ingredientes/mezclas.
   * @param {number} valA - Valor nutricional del ingrediente A (ej. PC %)
   * @param {number} valB - Valor nutricional del ingrediente B
   * @param {number} target - Valor objetivo (entre valA y valB)
   */
  function pearsonSquare(valA, valB, target) {
    const minV = Math.min(valA, valB);
    const maxV = Math.max(valA, valB);
    if (Math.abs(valA - valB) < 1e-6) {
      return { ok: false, error: 'Los dos ingredientes tienen el mismo valor nutricional.' };
    }
    if (target <= minV || target >= maxV) {
      return {
        ok: false,
        error: `El objetivo (${target}) debe estar estrictamente entre ${minV.toFixed(2)} y ${maxV.toFixed(2)}.`
      };
    }
    const partsA = Math.abs(valB - target);
    const partsB = Math.abs(valA - target);
    const total = partsA + partsB;
    return {
      ok: true,
      partsA,
      partsB,
      pctA: (partsA / total) * 100,
      pctB: (partsB / total) * 100
    };
  }

  return {
    evaluateRation,
    optimizeRation,
    pearsonSquare
  };
})();
