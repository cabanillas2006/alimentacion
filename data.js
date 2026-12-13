/**
 * NutriRación Pro - Base de datos referencial de especies, requerimientos e ingredientes.
 * Valores nutricionales orientativos basados en tablas NRC / FEDNA (en % de MS salvo EM en Mcal/kg MS).
 */

window.NUTRI_DATA = (function () {
  const NUTRIENTS = [
    { key: 'pc', label: 'Proteína Cruda (PC)', unit: '%', decimals: 2, minDefault: 0, maxDefault: 100 },
    { key: 'em', label: 'Energía Metabolizable (EM)', unit: 'Mcal/kg', decimals: 2, minDefault: 0, maxDefault: 5 },
    { key: 'tnd', label: 'TDN / NDT', unit: '%', decimals: 1, minDefault: 0, maxDefault: 100 },
    { key: 'fdn', label: 'Fibra Detergente Neutro (FDN)', unit: '%', decimals: 1, minDefault: 0, maxDefault: 100 },
    { key: 'fc', label: 'Fibra Cruda (FC)', unit: '%', decimals: 1, minDefault: 0, maxDefault: 100 },
    { key: 'ee', label: 'Grasa / Extracto Etéreo (EE)', unit: '%', decimals: 2, minDefault: 0, maxDefault: 20 },
    { key: 'ca', label: 'Calcio (Ca)', unit: '%', decimals: 2, minDefault: 0, maxDefault: 10 },
    { key: 'p', label: 'Fósforo (P)', unit: '%', decimals: 2, minDefault: 0, maxDefault: 5 },
    { key: 'lis', label: 'Lisina', unit: '%', decimals: 2, minDefault: 0, maxDefault: 5 }
  ];

  const SPECIES_PROFILES = [
    {
      id: 'bovino_leche_alta',
      species: 'Bovinos de Leche',
      stage: 'Vaca Alta Producción (35 L/día)',
      group: 'ruminant',
      defaultBasis: 'bs', // Base Seca recomendada para rumiantes
      intakeKgMs: 22.5,
      notes: 'Requiere buen balance energía-proteína y al menos 28% FDN para mantener salud ruminal.',
      requirements: {
        pc: { min: 17.0, max: 19.0 },
        em: { min: 2.65, max: 2.95 },
        tnd: { min: 72.0, max: 80.0 },
        fdn: { min: 28.0, max: 36.0 },
        fc: { min: 15.0, max: 22.0 },
        ee: { min: 3.0, max: 6.0 },
        ca: { min: 0.70, max: 1.00 },
        p: { min: 0.40, max: 0.55 },
        lis: { min: 0.0, max: 5.0 }
      },
      presetMix: {
        silaje_maiz: 34,
        heno_alfalfa: 16,
        maiz_molido: 26,
        harina_soya_48: 16,
        salvado_trigo: 5,
        carbonato_ca: 1.0,
        fosfato_dicalcico: 0.8,
        sal_comun: 0.5,
        premezcla_rumiante: 0.7
      }
    },
    {
      id: 'bovino_leche_media',
      species: 'Bovinos de Leche',
      stage: 'Vaca Producción Media (22 L/día)',
      group: 'ruminant',
      defaultBasis: 'bs',
      intakeKgMs: 18.0,
      notes: 'Mayor proporción de forraje posible manteniendo proteína entre 14.5% y 16.5%.',
      requirements: {
        pc: { min: 14.5, max: 16.5 },
        em: { min: 2.40, max: 2.75 },
        tnd: { min: 66.0, max: 75.0 },
        fdn: { min: 32.0, max: 42.0 },
        fc: { min: 17.0, max: 25.0 },
        ee: { min: 2.5, max: 5.5 },
        ca: { min: 0.60, max: 0.90 },
        p: { min: 0.35, max: 0.50 },
        lis: { min: 0.0, max: 5.0 }
      },
      presetMix: {
        silaje_maiz: 40,
        heno_alfalfa: 18,
        maiz_molido: 21,
        harina_soya_48: 11,
        salvado_trigo: 7.5,
        carbonato_ca: 0.8,
        fosfato_dicalcico: 0.7,
        sal_comun: 0.5,
        premezcla_rumiante: 0.5
      }
    },
    {
      id: 'bovino_carne_finalizacion',
      species: 'Bovinos de Carne',
      stage: 'Novillo Finalización / Corral (400-520 kg)',
      group: 'ruminant',
      defaultBasis: 'bs',
      intakeKgMs: 10.5,
      notes: 'Dieta de alta densidad energética para ganancia diaria de 1.4-1.6 kg/día. Mantener FDN mínimo 16% para evitar acidosis.',
      requirements: {
        pc: { min: 12.5, max: 14.5 },
        em: { min: 2.75, max: 3.10 },
        tnd: { min: 75.0, max: 84.0 },
        fdn: { min: 16.0, max: 28.0 },
        fc: { min: 8.0, max: 16.0 },
        ee: { min: 2.5, max: 6.0 },
        ca: { min: 0.55, max: 0.85 },
        p: { min: 0.30, max: 0.45 },
        lis: { min: 0.0, max: 5.0 }
      },
      presetMix: {
        silaje_maiz: 22,
        maiz_molido: 54,
        ddgs_maiz: 12,
        harina_soya_48: 5,
        melaza_cana: 4,
        urea: 0.6,
        carbonato_ca: 1.2,
        sal_comun: 0.5,
        premezcla_rumiante: 0.7
      }
    },
    {
      id: 'bovino_carne_recria',
      species: 'Bovinos de Carne',
      stage: 'Recría / Desarrollo (200-350 kg)',
      group: 'ruminant',
      defaultBasis: 'bs',
      intakeKgMs: 7.2,
      notes: 'Enfoque en desarrollo óseo y muscular con buen aporte proteico y forrajes de calidad.',
      requirements: {
        pc: { min: 13.5, max: 15.5 },
        em: { min: 2.45, max: 2.75 },
        tnd: { min: 67.0, max: 75.0 },
        fdn: { min: 28.0, max: 42.0 },
        fc: { min: 14.0, max: 24.0 },
        ee: { min: 2.0, max: 5.0 },
        ca: { min: 0.55, max: 0.85 },
        p: { min: 0.32, max: 0.45 },
        lis: { min: 0.0, max: 5.0 }
      },
      presetMix: {
        heno_avena: 25,
        silaje_maiz: 30,
        maiz_molido: 25,
        harina_soya_48: 12,
        melaza_cana: 5.5,
        carbonato_ca: 0.9,
        fosfato_dicalcico: 0.6,
        sal_comun: 0.5,
        premezcla_rumiante: 0.5
      }
    },
    {
      id: 'porcino_crecimiento',
      species: 'Porcinos',
      stage: 'Cerdo en Crecimiento (25-60 kg)',
      group: 'monogastric',
      defaultBasis: 'tc', // Tal Cual recomendado para monogástricos
      intakeKgMs: 1.9,
      notes: 'Monogástrico: vigilar Lisina digestibilidad/total y mantener fibra baja (< 6% FC).',
      requirements: {
        pc: { min: 17.5, max: 19.5 },
        em: { min: 2.95, max: 3.25 },
        tnd: { min: 74.0, max: 86.0 },
        fdn: { min: 0.0, max: 15.0 },
        fc: { min: 0.0, max: 5.5 },
        ee: { min: 3.0, max: 6.5 },
        ca: { min: 0.65, max: 0.85 },
        p: { min: 0.50, max: 0.65 },
        lis: { min: 0.98, max: 1.25 }
      },
      presetMix: {
        maiz_molido: 64,
        harina_soya_48: 26,
        salvado_trigo: 4.5,
        aceite_vegetal: 2.0,
        carbonato_ca: 1.1,
        fosfato_dicalcico: 1.2,
        sal_comun: 0.4,
        l_lisina: 0.3,
        premezcla_monogastrico: 0.5
      }
    },
    {
      id: 'porcino_finalizacion',
      species: 'Porcinos',
      stage: 'Cerdo Finalización (60-110 kg)',
      group: 'monogastric',
      defaultBasis: 'tc',
      intakeKgMs: 2.9,
      notes: 'Menor requerimiento proteico que crecimiento; controlar relación energía/lisina para evitar engrasamiento excesivo.',
      requirements: {
        pc: { min: 14.5, max: 16.5 },
        em: { min: 2.95, max: 3.25 },
        tnd: { min: 74.0, max: 86.0 },
        fdn: { min: 0.0, max: 16.0 },
        fc: { min: 0.0, max: 6.0 },
        ee: { min: 2.5, max: 6.5 },
        ca: { min: 0.55, max: 0.75 },
        p: { min: 0.42, max: 0.58 },
        lis: { min: 0.78, max: 1.00 }
      },
      presetMix: {
        maiz_molido: 72,
        harina_soya_48: 19,
        salvado_trigo: 4.5,
        aceite_vegetal: 1.5,
        carbonato_ca: 1.0,
        fosfato_dicalcico: 1.0,
        sal_comun: 0.4,
        l_lisina: 0.2,
        premezcla_monogastrico: 0.4
      }
    },
    {
      id: 'aves_engorde_inicio',
      species: 'Aves',
      stage: 'Pollo de Engorde Inicio (0-21 días)',
      group: 'monogastric',
      defaultBasis: 'tc',
      intakeKgMs: 0.075,
      notes: 'Alta exigencia proteica, energética y de aminoácidos esenciales (Lisina >= 1.25%).',
      requirements: {
        pc: { min: 21.5, max: 23.5 },
        em: { min: 2.95, max: 3.15 },
        tnd: { min: 74.0, max: 85.0 },
        fdn: { min: 0.0, max: 12.0 },
        fc: { min: 0.0, max: 4.5 },
        ee: { min: 3.5, max: 7.0 },
        ca: { min: 0.90, max: 1.08 },
        p: { min: 0.60, max: 0.75 },
        lis: { min: 1.25, max: 1.48 }
      },
      presetMix: {
        maiz_molido: 54,
        harina_soya_48: 37,
        aceite_vegetal: 3.8,
        harina_pescado: 1.5,
        carbonato_ca: 1.3,
        fosfato_dicalcico: 1.4,
        sal_comun: 0.35,
        l_lisina: 0.25,
        premezcla_monogastrico: 0.4
      }
    },
    {
      id: 'aves_ponedora',
      species: 'Aves',
      stage: 'Gallina Ponedora (Postura Pico)',
      group: 'monogastric',
      defaultBasis: 'tc',
      intakeKgMs: 0.112,
      notes: 'Alto requerimiento de Calcio (3.6% - 4.2%) para formación de cáscara de huevo.',
      requirements: {
        pc: { min: 16.5, max: 18.5 },
        em: { min: 2.75, max: 2.92 },
        tnd: { min: 70.0, max: 80.0 },
        fdn: { min: 0.0, max: 14.0 },
        fc: { min: 0.0, max: 5.5 },
        ee: { min: 3.0, max: 6.5 },
        ca: { min: 3.60, max: 4.20 },
        p: { min: 0.50, max: 0.68 },
        lis: { min: 0.80, max: 1.00 }
      },
      presetMix: {
        maiz_molido: 58,
        harina_soya_48: 25,
        salvado_trigo: 4.5,
        aceite_vegetal: 1.8,
        carbonato_ca: 8.5,
        fosfato_dicalcico: 1.3,
        sal_comun: 0.35,
        l_lisina: 0.15,
        premezcla_monogastrico: 0.4
      }
    },
    {
      id: 'ovino_engorde',
      species: 'Ovinos / Caprinos',
      stage: 'Cordero / Cabrito Engorde',
      group: 'ruminant',
      defaultBasis: 'bs',
      intakeKgMs: 1.35,
      notes: 'Cuidado con exceso de Fósforo respecto a Calcio (mantener Ca:P >= 2:1) para prevenir urolitiasis.',
      requirements: {
        pc: { min: 14.5, max: 16.8 },
        em: { min: 2.60, max: 2.90 },
        tnd: { min: 70.0, max: 79.0 },
        fdn: { min: 22.0, max: 35.0 },
        fc: { min: 12.0, max: 20.0 },
        ee: { min: 2.0, max: 5.0 },
        ca: { min: 0.60, max: 0.90 },
        p: { min: 0.28, max: 0.42 },
        lis: { min: 0.0, max: 5.0 }
      },
      presetMix: {
        heno_alfalfa: 32,
        maiz_molido: 46,
        harina_soya_48: 12,
        salvado_trigo: 5,
        melaza_cana: 3,
        carbonato_ca: 1.0,
        sal_comun: 0.5,
        premezcla_rumiante: 0.5
      }
    }
  ];

  // Todos los valores nutricionales de ingredientes se expresan en BASE SECA (BS).
  // El motor convierte automáticamente a Tal Cual (TC) multiplicando por (MS / 100) cuando corresponde.
  // El precio `pricePerKgTc` es el precio comercial por kg Tal Cual (como se compra en bodega).
  const DEFAULT_INGREDIENTS = [
    // Forrajes
    {
      id: 'silaje_maiz',
      name: 'Silaje de Maíz Planta Entera',
      category: 'Forraje',
      ruminantOnly: true,
      pricePerKgTc: 0.065,
      ms: 33.0,
      minPct: 0,
      maxPct: 65,
      active: true,
      nutrients: { pc: 8.2, em: 2.48, tnd: 68.5, fdn: 45.0, fc: 22.5, ee: 3.1, ca: 0.26, p: 0.22, lis: 0.22 }
    },
    {
      id: 'heno_alfalfa',
      name: 'Heno de Alfalfa (Buena calidad)',
      category: 'Forraje',
      ruminantOnly: true,
      pricePerKgTc: 0.24,
      ms: 89.0,
      minPct: 0,
      maxPct: 50,
      active: true,
      nutrients: { pc: 18.5, em: 2.24, tnd: 61.0, fdn: 42.0, fc: 26.0, ee: 2.4, ca: 1.45, p: 0.25, lis: 0.85 }
    },
    {
      id: 'heno_avena',
      name: 'Heno de Avena / Gramínea',
      category: 'Forraje',
      ruminantOnly: true,
      pricePerKgTc: 0.16,
      ms: 88.0,
      minPct: 0,
      maxPct: 50,
      active: true,
      nutrients: { pc: 9.2, em: 2.02, tnd: 56.0, fdn: 58.0, fc: 31.0, ee: 2.1, ca: 0.35, p: 0.24, lis: 0.32 }
    },
    {
      id: 'paja_trigo',
      name: 'Rastrojo / Paja de Trigo',
      category: 'Forraje',
      ruminantOnly: true,
      pricePerKgTc: 0.08,
      ms: 90.0,
      minPct: 0,
      maxPct: 25,
      active: false,
      nutrients: { pc: 4.0, em: 1.55, tnd: 44.0, fdn: 76.0, fc: 40.0, ee: 1.5, ca: 0.21, p: 0.07, lis: 0.12 }
    },

    // Energéticos
    {
      id: 'maiz_molido',
      name: 'Maíz Amarillo Molido',
      category: 'Energético',
      ruminantOnly: false,
      pricePerKgTc: 0.26,
      ms: 87.5,
      minPct: 0,
      maxPct: 78,
      active: true,
      nutrients: { pc: 8.9, em: 3.38, tnd: 88.0, fdn: 9.5, fc: 2.3, ee: 4.1, ca: 0.03, p: 0.29, lis: 0.27 }
    },
    {
      id: 'sorgo_molido',
      name: 'Sorgo Molido',
      category: 'Energético',
      ruminantOnly: false,
      pricePerKgTc: 0.23,
      ms: 88.0,
      minPct: 0,
      maxPct: 65,
      active: true,
      nutrients: { pc: 10.2, em: 3.22, tnd: 83.0, fdn: 11.5, fc: 2.7, ee: 3.1, ca: 0.04, p: 0.31, lis: 0.24 }
    },
    {
      id: 'salvado_trigo',
      name: 'Salvado / Afrecho de Trigo',
      category: 'Energético',
      ruminantOnly: false,
      pricePerKgTc: 0.19,
      ms: 88.5,
      minPct: 0,
      maxPct: 25,
      active: true,
      nutrients: { pc: 16.5, em: 2.48, tnd: 70.0, fdn: 42.0, fc: 10.5, ee: 4.2, ca: 0.14, p: 1.15, lis: 0.64 }
    },
    {
      id: 'melaza_cana',
      name: 'Melaza de Caña',
      category: 'Energético',
      ruminantOnly: false,
      pricePerKgTc: 0.17,
      ms: 74.0,
      minPct: 0,
      maxPct: 8,
      active: true,
      nutrients: { pc: 4.5, em: 2.85, tnd: 75.0, fdn: 0.5, fc: 0.0, ee: 0.2, ca: 0.90, p: 0.09, lis: 0.02 }
    },
    {
      id: 'aceite_vegetal',
      name: 'Aceite Vegetal (Soya/Palma)',
      category: 'Energético',
      ruminantOnly: false,
      pricePerKgTc: 1.15,
      ms: 99.5,
      minPct: 0,
      maxPct: 5,
      active: true,
      nutrients: { pc: 0.0, em: 8.20, tnd: 185.0, fdn: 0.0, fc: 0.0, ee: 99.5, ca: 0.0, p: 0.0, lis: 0.0 }
    },

    // Proteicos
    {
      id: 'harina_soya_48',
      name: 'Harina / Torta de Soya (48% PC)',
      category: 'Proteico',
      ruminantOnly: false,
      pricePerKgTc: 0.48,
      ms: 89.0,
      minPct: 0,
      maxPct: 45,
      active: true,
      nutrients: { pc: 53.5, em: 3.18, tnd: 84.0, fdn: 10.5, fc: 4.2, ee: 1.8, ca: 0.32, p: 0.70, lis: 3.25 }
    },
    {
      id: 'ddgs_maiz',
      name: 'Granos de Destilería Secos (DDGS)',
      category: 'Proteico',
      ruminantOnly: false,
      pricePerKgTc: 0.31,
      ms: 89.5,
      minPct: 0,
      maxPct: 25,
      active: true,
      nutrients: { pc: 29.5, em: 3.15, tnd: 84.0, fdn: 33.0, fc: 8.5, ee: 9.2, ca: 0.08, p: 0.85, lis: 0.88 }
    },
    {
      id: 'harina_canola',
      name: 'Harina de Canola / Colza',
      category: 'Proteico',
      ruminantOnly: false,
      pricePerKgTc: 0.36,
      ms: 90.0,
      minPct: 0,
      maxPct: 20,
      active: false,
      nutrients: { pc: 39.5, em: 2.70, tnd: 73.0, fdn: 27.5, fc: 12.0, ee: 3.5, ca: 0.72, p: 1.15, lis: 2.15 }
    },
    {
      id: 'harina_pescado',
      name: 'Harina de Pescado (62%)',
      category: 'Proteico',
      ruminantOnly: false,
      pricePerKgTc: 1.45,
      ms: 92.0,
      minPct: 0,
      maxPct: 6,
      active: true,
      nutrients: { pc: 67.5, em: 3.12, tnd: 80.0, fdn: 0.0, fc: 0.8, ee: 9.5, ca: 4.60, p: 2.85, lis: 5.10 }
    },
    {
      id: 'urea',
      name: 'Urea Agrícola / Pecuaria (46% N)',
      category: 'Proteico',
      ruminantOnly: true,
      pricePerKgTc: 0.58,
      ms: 99.0,
      minPct: 0,
      maxPct: 1.0,
      active: true,
      nutrients: { pc: 281.0, em: 0.0, tnd: 0.0, fdn: 0.0, fc: 0.0, ee: 0.0, ca: 0.0, p: 0.0, lis: 0.0 }
    },

    // Minerales y Aminoácidos
    {
      id: 'carbonato_ca',
      name: 'Carbonato de Calcio (Caliza)',
      category: 'Mineral / Aditivo',
      ruminantOnly: false,
      pricePerKgTc: 0.09,
      ms: 99.0,
      minPct: 0,
      maxPct: 10.0,
      active: true,
      nutrients: { pc: 0.0, em: 0.0, tnd: 0.0, fdn: 0.0, fc: 0.0, ee: 0.0, ca: 38.0, p: 0.0, lis: 0.0 }
    },
    {
      id: 'fosfato_dicalcico',
      name: 'Fosfato Dicálcico',
      category: 'Mineral / Aditivo',
      ruminantOnly: false,
      pricePerKgTc: 0.82,
      ms: 98.0,
      minPct: 0,
      maxPct: 3.5,
      active: true,
      nutrients: { pc: 0.0, em: 0.0, tnd: 0.0, fdn: 0.0, fc: 0.0, ee: 0.0, ca: 22.0, p: 18.5, lis: 0.0 }
    },
    {
      id: 'sal_comun',
      name: 'Sal Común (Cloruro de Sodio)',
      category: 'Mineral / Aditivo',
      ruminantOnly: false,
      pricePerKgTc: 0.12,
      ms: 99.0,
      minPct: 0.35,
      maxPct: 0.7,
      active: true,
      nutrients: { pc: 0.0, em: 0.0, tnd: 0.0, fdn: 0.0, fc: 0.0, ee: 0.0, ca: 0.0, p: 0.0, lis: 0.0 }
    },
    {
      id: 'l_lisina',
      name: 'L-Lisina HCl (78.8%)',
      category: 'Mineral / Aditivo',
      ruminantOnly: false,
      pricePerKgTc: 2.35,
      ms: 99.0,
      minPct: 0,
      maxPct: 0.6,
      active: true,
      nutrients: { pc: 94.0, em: 3.40, tnd: 80.0, fdn: 0.0, fc: 0.0, ee: 0.0, ca: 0.0, p: 0.0, lis: 78.8 }
    },
    {
      id: 'premezcla_rumiante',
      name: 'Premezcla Vit.-Mineral Rumiantes',
      category: 'Mineral / Aditivo',
      ruminantOnly: true,
      pricePerKgTc: 2.10,
      ms: 98.0,
      minPct: 0.4,
      maxPct: 1.0,
      active: true,
      nutrients: { pc: 0.0, em: 0.0, tnd: 0.0, fdn: 0.0, fc: 0.0, ee: 0.0, ca: 14.0, p: 6.0, lis: 0.0 }
    },
    {
      id: 'premezcla_monogastrico',
      name: 'Premezcla Vit.-Mineral Cerdos/Aves',
      category: 'Mineral / Aditivo',
      ruminantOnly: false,
      pricePerKgTc: 2.60,
      ms: 98.0,
      minPct: 0.3,
      maxPct: 0.8,
      active: true,
      nutrients: { pc: 0.0, em: 0.0, tnd: 0.0, fdn: 0.0, fc: 0.0, ee: 0.0, ca: 18.0, p: 4.0, lis: 0.0 }
    }
  ];

  return {
    NUTRIENTS,
    SPECIES_PROFILES,
    DEFAULT_INGREDIENTS
  };
})();
