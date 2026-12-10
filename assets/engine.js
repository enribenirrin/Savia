/*
 * Savia · motor de cálculo
 * Funciones puras, sin dependencias ni acceso al DOM.
 * Todos los importes se guardan en céntimos para evitar errores de redondeo.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.SaviaEngine = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const VERSION = 1;
  const STORAGE_KEY = 'savia.state.v1';
  const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
  const DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

  const DEFAULT_CATEGORIES = [
    { id: 'comida', name: 'Comida', emoji: '🛒', color: '#D98E64' },
    { id: 'vivienda', name: 'Vivienda', emoji: '🏠', color: '#587A68' },
    { id: 'transporte', name: 'Transporte', emoji: '🚌', color: '#6C8FA3' },
    { id: 'universidad', name: 'Universidad', emoji: '🎓', color: '#8A78A8' },
    { id: 'ocio', name: 'Ocio', emoji: '🎬', color: '#D4A94E' },
    { id: 'salud', name: 'Salud', emoji: '💊', color: '#C77D7D' },
    { id: 'suscripciones', name: 'Suscripciones', emoji: '📺', color: '#5D948D' },
    { id: 'otros', name: 'Otros', emoji: '🧾', color: '#9B9A88' }
  ];

  const FALLBACK_CATEGORY = {
    id: 'sin-categoria',
    name: 'Sin categoría',
    emoji: '•',
    color: '#9AA69B'
  };

  const COLOR_PALETTE = [
    '#D98E64', '#587A68', '#6C8FA3', '#8A78A8', '#D4A94E',
    '#C77D7D', '#5D948D', '#9B9A88', '#B5764F', '#4E6E58',
    '#7B8FA8', '#A8836B'
  ];

  /* ------------------------------------------------------------------ *
   * Utilidades de fechas y meses
   * ------------------------------------------------------------------ */

  function pad2(value) {
    return String(value).padStart(2, '0');
  }

  function toMonthKey(date) {
    const d = date instanceof Date ? date : new Date(date);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  }

  function currentMonthKey() {
    return toMonthKey(new Date());
  }

  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function isValidMonth(value) {
    return typeof value === 'string' && MONTH_RE.test(value);
  }

  function isValidDate(value) {
    if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
    const [y, m, d] = value.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d;
  }

  function parseMonth(monthKey) {
    const [year, month] = monthKey.split('-').map(Number);
    return { year, month };
  }

  function shiftMonth(monthKey, delta) {
    const { year, month } = parseMonth(monthKey);
    const d = new Date(year, month - 1 + delta, 1);
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  }

  function daysInMonth(monthKey) {
    const { year, month } = parseMonth(monthKey);
    return new Date(year, month, 0).getDate();
  }

  function monthLabel(monthKey, style) {
    const { year, month } = parseMonth(monthKey);
    const date = new Date(year, month - 1, 1);
    if (style === 'short') {
      return new Intl.DateTimeFormat('es-ES', { month: 'short', year: 'numeric' })
        .format(date).replace('.', '');
    }
    if (style === 'month-short') {
      return new Intl.DateTimeFormat('es-ES', { month: 'short' }).format(date).replace('.', '');
    }
    const text = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' }).format(date);
    return capitalize(text);
  }

  function monthName(monthKey, style) {
    const { year, month } = parseMonth(monthKey);
    const date = new Date(year, month - 1, 1);
    const text = new Intl.DateTimeFormat('es-ES', { month: style || 'long' }).format(date).replace('.', '');
    return capitalize(text);
  }

  function capitalize(text) {
    if (!text) return '';
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function formatDate(iso, style) {
    if (!isValidDate(iso)) return '';
    const [year, month, day] = iso.split('-').map(Number);
    const date = new Date(year, month - 1, day);
    if (style === 'long') {
      return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }).format(date);
    }
    return new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' }).format(date).replace('.', '');
  }

  function formatMonthRange(startMonth, endMonth) {
    if (!isValidMonth(startMonth)) return '';
    if (!endMonth) return `Desde ${monthLabel(startMonth, 'short')}`;
    if (endMonth === startMonth) return monthLabel(startMonth, 'short');
    return `${monthLabel(startMonth, 'short')} – ${monthLabel(endMonth, 'short')}`;
  }

  function daysRemainingInMonth(monthKey, today) {
    if (monthKey !== currentMonthKey()) return daysInMonth(monthKey);
    const iso = today || todayISO();
    const day = Number(iso.slice(8, 10));
    return Math.max(1, daysInMonth(monthKey) - day + 1);
  }

  /* ------------------------------------------------------------------ *
   * Importes
   * ------------------------------------------------------------------ */

  function formatMoney(cents, options) {
    const opts = options || {};
    const decimals = Number.isInteger(opts.decimals) ? opts.decimals : 0;
    const value = (Number(cents) || 0) / 100;
    const formatted = new Intl.NumberFormat('es-ES', {
      style: 'currency',
      currency: 'EUR',
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
      useGrouping: 'always'
    }).format(value);
    if (opts.plus && cents > 0) return `+${formatted}`;
    return formatted;
  }

  function formatCompactMoney(cents) {
    const euros = Math.round((Number(cents) || 0) / 100);
    if (Math.abs(euros) >= 10000) {
      return `${new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1, useGrouping: 'always' }).format(euros / 1000)} mil €`;
    }
    return formatMoney(cents, { decimals: 0 });
  }

  function amountToInput(cents) {
    const value = (Number(cents) || 0) / 100;
    const text = Number.isInteger(value) ? String(value) : value.toFixed(2).replace('.', ',');
    return text;
  }

  function parseAmountToCents(input) {
    if (typeof input === 'number') return Math.round(input * 100);
    let raw = String(input == null ? '' : input).trim();
    if (!raw) return null;
    raw = raw.replace(/\s/g, '').replace(/€/g, '');
    if (!/^-?[\d.,]+$/.test(raw)) return null;
    const comma = raw.lastIndexOf(',');
    const dot = raw.lastIndexOf('.');
    if (comma > -1 && dot > -1) {
      if (comma > dot) raw = raw.replace(/\./g, '').replace(',', '.');
      else raw = raw.replace(/,/g, '');
    } else if (comma > -1) {
      raw = raw.replace(/\./g, '').replace(',', '.');
    } else if (dot > -1) {
      const pieces = raw.split('.');
      if (pieces.length > 2) raw = pieces.join('');
      else if (pieces[1].length === 3 && pieces[0].length >= 1) raw = pieces.join('');
    }
    const number = Number(raw);
    if (!Number.isFinite(number)) return null;
    return Math.round(number * 100);
  }

  /* ------------------------------------------------------------------ *
   * Estado inicial, normalización y demo
   * ------------------------------------------------------------------ */

  function makeId(prefix) {
    const random = Math.random().toString(36).slice(2, 8);
    return `${prefix || 'id'}_${Date.now().toString(36)}_${random}`;
  }

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function createInitialState() {
    return {
      version: VERSION,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      profile: { name: '' },
      categories: clone(DEFAULT_CATEGORIES),
      expenses: [],
      incomes: [],
      plan: {
        method: 'fixed',
        fixedCents: 30000,
        percent: 20,
        base: 'income',
        startingBalanceCents: 0
      },
      closings: {},
      settings: {
        autoClose: false
      }
    };
  }

  function normalizeCategory(raw, index) {
    const name = String(raw && raw.name ? raw.name : '').trim().slice(0, 30);
    if (!name) return null;
    const color = raw && /^#[0-9a-fA-F]{6}$/.test(raw.color || '') ? raw.color : COLOR_PALETTE[index % COLOR_PALETTE.length];
    const emoji = raw && raw.emoji ? String(raw.emoji).slice(0, 4) : '•';
    return {
      id: raw && raw.id ? String(raw.id).slice(0, 60) : makeId('cat'),
      name,
      emoji,
      color
    };
  }

  function normalizeCategories(rawCategories) {
    const list = Array.isArray(rawCategories) && rawCategories.length ? rawCategories : DEFAULT_CATEGORIES;
    const seenIds = new Set();
    const seenNames = new Set();
    const result = [];
    list.forEach((raw, index) => {
      const category = normalizeCategory(raw, index);
      if (!category) return;
      const nameKey = category.name.toLocaleLowerCase('es');
      if (seenNames.has(nameKey)) return;
      let id = category.id;
      while (seenIds.has(id)) id = makeId('cat');
      category.id = id;
      seenIds.add(id);
      seenNames.add(nameKey);
      result.push(category);
    });
    return result.length ? result : clone(DEFAULT_CATEGORIES);
  }

  function normalizeItem(raw, kind, validCategoryIds, fallbackCategoryId) {
    if (!raw || typeof raw !== 'object') return null;
    const type = raw.type === 'oneoff' || raw.type === 'one-off' ? 'oneoff' : 'monthly';
    const name = String(raw.name || '').trim().slice(0, 90) || 'Sin nombre';
    let amountCents = Number(raw.amountCents);
    if (!Number.isFinite(amountCents)) amountCents = parseAmountToCents(raw.amount);
    amountCents = Math.max(0, Math.round(amountCents || 0));

    let startMonth = isValidMonth(raw.startMonth) ? raw.startMonth : currentMonthKey();
    let endMonth = isValidMonth(raw.endMonth) ? raw.endMonth : null;
    if (endMonth && endMonth < startMonth) endMonth = null;

    let date = isValidDate(raw.date) ? raw.date : `${startMonth}-01`;
    if (type === 'oneoff' && !isValidDate(raw.date)) {
      const day = Math.min(15, daysInMonth(startMonth));
      date = `${startMonth}-${pad2(day)}`;
    }
    if (type === 'oneoff') {
      startMonth = date.slice(0, 7);
      endMonth = null;
    }

    let day = Number(raw.day);
    if (!Number.isFinite(day)) day = Number(date.slice(8, 10)) || 1;
    day = Math.min(31, Math.max(1, Math.round(day)));

    const item = {
      id: raw.id ? String(raw.id).slice(0, 80) : makeId(kind === 'income' ? 'inc' : 'exp'),
      name,
      amountCents,
      type,
      startMonth,
      endMonth,
      day,
      date: type === 'oneoff' ? date : `${startMonth}-${pad2(Math.min(day, daysInMonth(startMonth)))}`,
      notes: String(raw.notes || '').slice(0, 500),
      createdAt: raw.createdAt && !Number.isNaN(Date.parse(raw.createdAt)) ? raw.createdAt : new Date().toISOString()
    };
    if (kind === 'expense') {
      item.categoryId = validCategoryIds.has(raw.categoryId) ? raw.categoryId : fallbackCategoryId;
    }
    return item;
  }

  function normalizePlan(raw) {
    const plan = raw && typeof raw === 'object' ? raw : {};
    const method = plan.method === 'percent' ? 'percent' : 'fixed';
    const fixedCents = Number.isFinite(Number(plan.fixedCents)) ? Math.max(0, Math.round(Number(plan.fixedCents))) : 30000;
    const percent = Number.isFinite(Number(plan.percent)) ? Math.min(100, Math.max(0, Number(plan.percent))) : 20;
    const base = plan.base === 'expenses' ? 'expenses' : 'income';
    const startingBalanceCents = Number.isFinite(Number(plan.startingBalanceCents))
      ? Math.max(0, Math.round(Number(plan.startingBalanceCents)))
      : 0;
    return { method, fixedCents, percent, base, startingBalanceCents };
  }

  function normalizeClosings(raw) {
    const result = {};
    if (!raw || typeof raw !== 'object') return result;
    Object.keys(raw).forEach((month) => {
      if (!isValidMonth(month)) return;
      const entry = raw[month];
      if (!entry || typeof entry !== 'object') return;
      const incomeCents = Math.max(0, Math.round(Number(entry.incomeCents) || 0));
      const expenseCents = Math.max(0, Math.round(Number(entry.expenseCents) || 0));
      const plannedCents = Math.max(0, Math.round(Number(entry.plannedCents) || 0));
      const contributionCents = Math.max(0, Math.round(Number(entry.contributionCents) || 0));
      result[month] = {
        month,
        incomeCents,
        expenseCents,
        plannedCents,
        leftoverCents: Math.round(Number(entry.leftoverCents) || 0),
        contributionCents,
        closedAt: entry.closedAt && !Number.isNaN(Date.parse(entry.closedAt)) ? entry.closedAt : new Date().toISOString(),
        note: String(entry.note || '').slice(0, 240)
      };
    });
    return result;
  }

  function normalizeState(raw) {
    if (!raw || typeof raw !== 'object') throw new Error('El archivo no contiene datos válidos.');
    const base = createInitialState();
    const categories = normalizeCategories(raw.categories);
    const validIds = new Set(categories.map((category) => category.id));
    const fallbackCategoryId = validIds.has('otros') ? 'otros' : categories[0].id;

    const normalizeList = (list, kind) => {
      if (!Array.isArray(list)) return [];
      const ids = new Set();
      return list.map((entry) => {
        const item = normalizeItem(entry, kind, validIds, fallbackCategoryId);
        if (!item) return null;
        while (ids.has(item.id)) item.id = makeId(kind === 'income' ? 'inc' : 'exp');
        ids.add(item.id);
        return item;
      }).filter(Boolean);
    };

    return {
      version: VERSION,
      createdAt: raw.createdAt && !Number.isNaN(Date.parse(raw.createdAt)) ? raw.createdAt : base.createdAt,
      updatedAt: raw.updatedAt && !Number.isNaN(Date.parse(raw.updatedAt)) ? raw.updatedAt : base.updatedAt,
      profile: {
        name: raw.profile && raw.profile.name ? String(raw.profile.name).trim().slice(0, 60) : ''
      },
      categories,
      expenses: normalizeList(raw.expenses, 'expense'),
      incomes: normalizeList(raw.incomes, 'income'),
      plan: normalizePlan(raw.plan),
      closings: normalizeClosings(raw.closings),
      settings: {
        autoClose: Boolean(raw.settings && raw.settings.autoClose)
      }
    };
  }

  function seedDemo(baseDate) {
    const now = baseDate instanceof Date ? baseDate : new Date();
    const month = toMonthKey(now);
    const year = Number(month.slice(0, 4));
    const state = createInitialState();
    state.createdAt = now.toISOString();
    state.plan = {
      method: 'fixed',
      fixedCents: 35000,
      percent: 20,
      base: 'income',
      startingBalanceCents: 125000
    };

    const expense = (name, amount, categoryId, options) => Object.assign({
      id: makeId('exp'),
      name,
      amountCents: Math.round(amount * 100),
      categoryId,
      type: 'monthly',
      startMonth: `${year}-01`,
      endMonth: null,
      day: 1,
      notes: '',
      createdAt: now.toISOString()
    }, options || {});

    state.expenses = [
      expense('Alquiler', 780, 'vivienda', { day: 1, notes: 'Transferencia el día 1' }),
      expense('Compra del súper', 340, 'comida', { day: 8 }),
      expense('Transporte público', 55, 'transporte', { day: 3 }),
      expense('Móvil', 15, 'otros', { day: 20 }),
      expense('Amazon Prime', 4.99, 'suscripciones', { day: 12, notes: 'Se renueva cada mes' }),
      expense('Netflix', 12.99, 'suscripciones', { day: 18 }),
      expense('Universidad', 180, 'universidad', {
        startMonth: `${year}-09`, endMonth: `${year + 1}-06`, day: 5, notes: 'Matrícula mensualizada'
      }),
      expense('Gimnasio', 39.90, 'salud', {
        startMonth: month, endMonth: shiftMonth(month, 3), day: 2, notes: 'Bono de 4 meses'
      }),
      expense('Plan de ocio', 120, 'ocio', { day: 15 }),
      expense('Farmacia y salud', 30, 'salud', { day: 22 })
    ];

    const oneOffDay = Math.min(daysInMonth(month), Math.max(1, now.getDate() + 3));
    state.expenses.push({
      id: makeId('exp'),
      name: 'Regalos y detalles',
      amountCents: 18000,
      categoryId: 'ocio',
      type: 'oneoff',
      startMonth: month,
      endMonth: null,
      day: oneOffDay,
      date: `${month}-${pad2(oneOffDay)}`,
      notes: 'Gasto puntual del mes',
      createdAt: now.toISOString()
    });
    state.expenses.push({
      id: makeId('exp'),
      name: 'Cena especial',
      amountCents: 6500,
      categoryId: 'comida',
      type: 'oneoff',
      startMonth: month,
      endMonth: null,
      day: oneOffDay,
      date: `${month}-${pad2(oneOffDay)}`,
      notes: '',
      createdAt: now.toISOString()
    });

    state.incomes = [
      {
        id: makeId('inc'), name: 'Nómina', amountCents: 240000, type: 'monthly',
        startMonth: `${year}-01`, endMonth: null, day: 25, date: `${month}-25`,
        notes: 'Ingreso principal', createdAt: now.toISOString()
      },
      {
        id: makeId('inc'), name: 'Clases particulares', amountCents: 18000, type: 'monthly',
        startMonth: `${year}-01`, endMonth: null, day: 10, date: `${month}-10`,
        notes: '', createdAt: now.toISOString()
      },
      {
        id: makeId('inc'), name: 'Trabajo extra', amountCents: 25000, type: 'oneoff',
        startMonth: month, endMonth: null, day: Math.min(daysInMonth(month), 14),
        date: `${month}-${pad2(Math.min(daysInMonth(month), 14))}`,
        notes: 'Proyecto puntual', createdAt: now.toISOString()
      }
    ];

    const previousMonth = shiftMonth(month, -1);
    let cursor = `${year}-01`;
    while (cursor <= previousMonth) {
      const totals = monthTotals(state, cursor);
      const contribution = Math.max(0, totals.incomeCents - totals.expenseCents);
      state.closings[cursor] = {
        month: cursor,
        incomeCents: totals.incomeCents,
        expenseCents: totals.expenseCents,
        plannedCents: totals.plannedCents,
        leftoverCents: totals.incomeCents - totals.expenseCents - totals.plannedCents,
        contributionCents: contribution,
        closedAt: now.toISOString(),
        note: ''
      };
      cursor = shiftMonth(cursor, 1);
    }

    return normalizeState(state);
  }

  /* ------------------------------------------------------------------ *
   * Consultas por mes
   * ------------------------------------------------------------------ */

  function isMonthlyActive(item, monthKey) {
    if (!item || !isValidMonth(monthKey)) return false;
    if (monthKey < item.startMonth) return false;
    if (item.endMonth && monthKey > item.endMonth) return false;
    return true;
  }

  function isActive(item, monthKey) {
    if (!item) return false;
    if (item.type === 'oneoff') {
      return Boolean(item.date) && item.date.slice(0, 7) === monthKey;
    }
    return isMonthlyActive(item, monthKey);
  }

  function occurrenceFor(item, monthKey) {
    if (item.type === 'oneoff') {
      return { date: item.date, day: Number(item.date.slice(8, 10)) || 1 };
    }
    const day = Math.min(item.day || 1, daysInMonth(monthKey));
    return { date: `${monthKey}-${pad2(day)}`, day };
  }

  function monthItems(state, monthKey) {
    const expenses = [];
    const incomes = [];
    (state.expenses || []).forEach((item) => {
      if (!isActive(item, monthKey)) return;
      const occurrence = occurrenceFor(item, monthKey);
      expenses.push(Object.assign({}, item, {
        occurrenceDate: occurrence.date,
        occurrenceDay: occurrence.day,
        isRecurring: item.type !== 'oneoff'
      }));
    });
    (state.incomes || []).forEach((item) => {
      if (!isActive(item, monthKey)) return;
      const occurrence = occurrenceFor(item, monthKey);
      incomes.push(Object.assign({}, item, {
        occurrenceDate: occurrence.date,
        occurrenceDay: occurrence.day,
        isRecurring: item.type !== 'oneoff'
      }));
    });
    const sorter = (a, b) => a.occurrenceDay - b.occurrenceDay || a.name.localeCompare(b.name, 'es');
    expenses.sort(sorter);
    incomes.sort(sorter);
    return { expenses, incomes };
  }

  function savingsTarget(plan, totals) {
    if (!plan || plan.method !== 'percent') return Math.max(0, Math.round((plan && plan.fixedCents) || 0));
    const base = plan.base === 'expenses' ? totals.expenseCents : totals.incomeCents;
    return Math.max(0, Math.round(base * (Number(plan.percent) || 0) / 100));
  }

  function monthTotals(state, monthKey) {
    const items = monthItems(state, monthKey);
    let incomeCents = 0;
    let expenseCents = 0;
    let recurringIncomeCents = 0;
    let oneoffIncomeCents = 0;
    let recurringExpenseCents = 0;
    let oneoffExpenseCents = 0;
    items.incomes.forEach((item) => {
      incomeCents += item.amountCents;
      if (item.isRecurring) recurringIncomeCents += item.amountCents;
      else oneoffIncomeCents += item.amountCents;
    });
    items.expenses.forEach((item) => {
      expenseCents += item.amountCents;
      if (item.isRecurring) recurringExpenseCents += item.amountCents;
      else oneoffExpenseCents += item.amountCents;
    });
    const plannedCents = savingsTarget(state.plan, { incomeCents, expenseCents });
    const availableCents = incomeCents - expenseCents - plannedCents;
    const savingsRate = incomeCents > 0 ? (plannedCents / incomeCents) * 100 : 0;
    return {
      month: monthKey,
      incomeCents,
      expenseCents,
      plannedCents,
      availableCents,
      savingsRate,
      recurringIncomeCents,
      oneoffIncomeCents,
      recurringExpenseCents,
      oneoffExpenseCents,
      incomeCount: items.incomes.length,
      expenseCount: items.expenses.length,
      hasActivity: items.incomes.length > 0 || items.expenses.length > 0
    };
  }

  function closingPreview(state, monthKey) {
    const totals = monthTotals(state, monthKey);
    const leftoverCents = totals.incomeCents - totals.expenseCents - totals.plannedCents;
    const contributionCents = Math.max(0, totals.incomeCents - totals.expenseCents);
    const deficitCents = Math.max(0, totals.expenseCents - totals.incomeCents);
    return Object.assign({}, totals, {
      leftoverCents,
      contributionCents,
      deficitCents,
      savingRate: totals.incomeCents > 0 ? (contributionCents / totals.incomeCents) * 100 : 0
    });
  }

  function totalSavedCents(state) {
    const starting = state.plan && Number(state.plan.startingBalanceCents) ? state.plan.startingBalanceCents : 0;
    const contributions = Object.values(state.closings || {}).reduce((sum, entry) => {
      return sum + Math.max(0, Number(entry.contributionCents) || 0);
    }, 0);
    return starting + contributions;
  }

  function yearSummary(state, year) {
    const months = [];
    let incomeCents = 0;
    let expenseCents = 0;
    let plannedCents = 0;
    let savedCents = 0;
    let projectedContributionCents = 0;
    let closedMonths = 0;
    for (let index = 1; index <= 12; index += 1) {
      const monthKey = `${year}-${pad2(index)}`;
      const totals = monthTotals(state, monthKey);
      const closing = state.closings[monthKey] || null;
      const contribution = closing ? closing.contributionCents : Math.max(0, totals.incomeCents - totals.expenseCents);
      incomeCents += totals.incomeCents;
      expenseCents += totals.expenseCents;
      plannedCents += totals.plannedCents;
      projectedContributionCents += contribution;
      if (closing) {
        savedCents += closing.contributionCents;
        closedMonths += 1;
      }
      months.push({
        month: monthKey,
        totals,
        closing,
        contributionCents: contribution,
        status: closing ? 'closed' : 'open'
      });
    }
    return {
      year,
      months,
      incomeCents,
      expenseCents,
      plannedCents,
      savedCents,
      projectedContributionCents,
      closedMonths,
      progress: plannedCents > 0 ? Math.min(100, (savedCents / plannedCents) * 100) : 0,
      projectedProgress: plannedCents > 0 ? Math.min(100, (projectedContributionCents / plannedCents) * 100) : 0
    };
  }

  function categoryBreakdown(state, monthKey) {
    const items = monthItems(state, monthKey).expenses;
    const categoryMap = new Map((state.categories || []).map((category) => [category.id, category]));
    const totals = new Map();
    let totalCents = 0;
    items.forEach((item) => {
      const category = categoryMap.get(item.categoryId) || FALLBACK_CATEGORY;
      const current = totals.get(category.id) || { category, cents: 0, count: 0 };
      current.cents += item.amountCents;
      current.count += 1;
      totals.set(category.id, current);
      totalCents += item.amountCents;
    });
    const rows = Array.from(totals.values())
      .map((row) => Object.assign({}, row, {
        percent: totalCents > 0 ? (row.cents / totalCents) * 100 : 0
      }))
      .sort((a, b) => b.cents - a.cents);
    return { rows, totalCents };
  }

  function getCategory(state, id) {
    const found = (state.categories || []).find((category) => category.id === id);
    return found || FALLBACK_CATEGORY;
  }

  function monthStatus(state, monthKey, todayMonth) {
    if (state.closings && state.closings[monthKey]) return 'closed';
    const current = todayMonth || currentMonthKey();
    if (monthKey === current) return 'current';
    return monthKey < current ? 'past' : 'future';
  }

  function pendingCloseMonths(state, todayMonth) {
    const current = todayMonth || currentMonthKey();
    const items = (state.expenses || []).concat(state.incomes || []);
    if (!items.length) return [];
    let earliest = current;
    items.forEach((item) => {
      const start = item.type === 'oneoff' ? item.date.slice(0, 7) : item.startMonth;
      if (start && start < earliest) earliest = start;
    });
    const recentFloor = shiftMonth(current, -36);
    if (earliest < recentFloor) earliest = recentFloor;
    const pending = [];
    let cursor = earliest;
    let guard = 0;
    while (cursor < current && guard < 40) {
      guard += 1;
      if (!state.closings[cursor]) {
        const totals = monthTotals(state, cursor);
        if (totals.hasActivity) pending.push(cursor);
      }
      cursor = shiftMonth(cursor, 1);
    }
    return pending;
  }

  function autoCloseableMonths(state, todayMonth) {
    return pendingCloseMonths(state, todayMonth);
  }

  function closeMonth(state, monthKey, options) {
    const closing = closingPreview(state, monthKey);
    const entry = {
      month: monthKey,
      incomeCents: closing.incomeCents,
      expenseCents: closing.expenseCents,
      plannedCents: closing.plannedCents,
      leftoverCents: closing.leftoverCents,
      contributionCents: closing.contributionCents,
      closedAt: new Date().toISOString(),
      note: String((options && options.note) || '').slice(0, 240)
    };
    state.closings[monthKey] = entry;
    return entry;
  }

  function nextPayments(state, monthKey, today) {
    const items = monthItems(state, monthKey).expenses;
    let filtered = items;
    if (monthKey === currentMonthKey()) {
      const iso = today || todayISO();
      filtered = items.filter((item) => item.occurrenceDate >= iso);
    }
    return filtered.slice(0, 5);
  }

  function recentMovements(state, monthKey, limit) {
    const items = monthItems(state, monthKey);
    const combined = items.expenses.map((item) => Object.assign({}, item, { movementKind: 'expense' }))
      .concat(items.incomes.map((item) => Object.assign({}, item, { movementKind: 'income' })));
    combined.sort((a, b) => {
      if (a.occurrenceDate === b.occurrenceDate) return b.amountCents - a.amountCents;
      return a.occurrenceDate < b.occurrenceDate ? 1 : -1;
    });
    return combined.slice(0, limit || 6);
  }

  function hasMovements(state) {
    return Boolean((state.expenses && state.expenses.length) || (state.incomes && state.incomes.length));
  }

  function categoryUsage(state, categoryId) {
    const expenses = (state.expenses || []).filter((item) => item.categoryId === categoryId);
    return { count: expenses.length, expenses };
  }

  function expenseStats(state, monthKey) {
    const totals = monthTotals(state, monthKey);
    return {
      totalCents: totals.expenseCents,
      recurringCents: totals.recurringExpenseCents,
      oneoffCents: totals.oneoffExpenseCents,
      count: totals.expenseCount
    };
  }

  function incomeStats(state, monthKey) {
    const totals = monthTotals(state, monthKey);
    return {
      totalCents: totals.incomeCents,
      recurringCents: totals.recurringIncomeCents,
      oneoffCents: totals.oneoffIncomeCents,
      count: totals.incomeCount
    };
  }

  function annualIncome(state, year) {
    let total = 0;
    for (let index = 1; index <= 12; index += 1) {
      total += monthTotals(state, `${year}-${pad2(index)}`).incomeCents;
    }
    return total;
  }

  function groupCategories(state, monthKey) {
    const breakdown = categoryBreakdown(state, monthKey);
    const rows = breakdown.rows.slice();
    if (rows.length > 4) {
      const rest = rows.slice(4);
      const restTotal = rest.reduce((sum, row) => sum + row.cents, 0);
      return {
        rows: rows.slice(0, 4).concat([{
          category: { id: '__rest', name: 'Otras categorías', emoji: '•••', color: '#C9C2B3' },
          cents: restTotal,
          count: rest.reduce((sum, row) => sum + row.count, 0),
          percent: breakdown.totalCents ? (restTotal / breakdown.totalCents) * 100 : 0
        }]),
        totalCents: breakdown.totalCents
      };
    }
    return breakdown;
  }

  return {
    VERSION,
    STORAGE_KEY,
    DEFAULT_CATEGORIES,
    FALLBACK_CATEGORY,
    COLOR_PALETTE,
    toMonthKey,
    currentMonthKey,
    todayISO,
    isValidMonth,
    isValidDate,
    parseMonth,
    shiftMonth,
    daysInMonth,
    monthLabel,
    monthName,
    formatDate,
    formatMonthRange,
    daysRemainingInMonth,
    formatMoney,
    formatCompactMoney,
    amountToInput,
    parseAmountToCents,
    makeId,
    clone,
    createInitialState,
    normalizeState,
    seedDemo,
    isMonthlyActive,
    isActive,
    monthItems,
    monthTotals,
    savingsTarget,
    closingPreview,
    totalSavedCents,
    yearSummary,
    categoryBreakdown,
    groupCategories,
    getCategory,
    monthStatus,
    pendingCloseMonths,
    autoCloseableMonths,
    closeMonth,
    nextPayments,
    recentMovements,
    hasMovements,
    categoryUsage,
    expenseStats,
    incomeStats,
    annualIncome,
    capitalize
  };
});
