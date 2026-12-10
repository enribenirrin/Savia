(function () {
  'use strict';

  const E = window.SaviaEngine;
  if (!E) {
    document.body.innerHTML = '<p style="padding:40px;font-family:sans-serif">No se pudo cargar el motor de Savia.</p>';
    return;
  }

  const ROUTES = ['resumen', 'gastos', 'ingresos', 'ahorro', 'categorias', 'ajustes'];
  const CATEGORY_EMOJIS = [
    '🛒', '🏠', '🚌', '🎓', '🎬', '💊', '📺', '🧾',
    '☕', '🍽️', '🎁', '✈️', '🐾', '👗', '💡', '📱',
    '🏋️', '📚', '🎵', '🧸', '🚗', '💻', '🏦', '🌿'
  ];
  // h() escapa por defecto los valores interpolados. Las plantillas que produce
  // se registran aquí para poder anidar componentes sin volver a escaparlos.
  const safeMarkup = new Set();

  const ui = {
    route: 'resumen',
    month: E.currentMonthKey(),
    expenseFilter: { type: 'all', category: 'all', query: '' },
    incomeFilter: { type: 'all', query: '' },
    storageOK: true,
    activeModal: null,
    previousFocus: null,
    demoLoaded: false
  };

  let state = E.createInitialState();

  /* ------------------------------------------------------------------ *
   * Utilidades de plantilla y formato
   * ------------------------------------------------------------------ */

  function $(selector, root) {
    return (root || document).querySelector(selector);
  }

  function $$(selector, root) {
    return Array.prototype.slice.call((root || document).querySelectorAll(selector));
  }

  function raw(value) {
    return { __raw: String(value == null ? '' : value) };
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function valueToHtml(value) {
    if (value == null || value === false || value === true) return '';
    if (Array.isArray(value)) return value.map(valueToHtml).join('');
    if (value && typeof value === 'object' && Object.prototype.hasOwnProperty.call(value, '__raw')) return value.__raw;
    if (typeof value === 'string' && safeMarkup.has(value)) return value;
    return escapeHtml(value);
  }

  function h(strings) {
    const values = Array.prototype.slice.call(arguments, 1);
    let output = strings[0];
    for (let index = 0; index < values.length; index += 1) {
      output += valueToHtml(values[index]) + strings[index + 1];
    }
    safeMarkup.add(output);
    return output;
  }

  function safeHtml(value) {
    const text = String(value);
    safeMarkup.add(text);
    return text;
  }

  function money(cents, decimals) {
    return E.formatMoney(cents, { decimals: Number.isInteger(decimals) ? decimals : 0 });
  }

  function moneyExact(cents) {
    return E.formatMoney(cents, { decimals: 2 });
  }

  function percent(value, decimals) {
    return `${new Intl.NumberFormat('es-ES', {
      minimumFractionDigits: decimals == null ? 0 : decimals,
      maximumFractionDigits: decimals == null ? 0 : decimals
    }).format(Number(value) || 0)} %`;
  }

  function icon(name, className) {
    return raw(`<svg class="${className || ''}" aria-hidden="true"><use href="#i-${name}"></use></svg>`);
  }

  function catFor(item) {
    return E.getCategory(state, item.categoryId);
  }

  function catStyle(category) {
    return `background:${category.color}1f;color:${category.color};`;
  }

  function capitalize(text) {
    return E.capitalize(text);
  }

  function monthShort(monthKey) {
    return E.monthName(monthKey, 'short');
  }

  function monthPhrase(monthKey) {
    const label = E.monthLabel(monthKey);
    return label.charAt(0).toLocaleLowerCase('es') + label.slice(1);
  }

  function plural(count, singular, pluralWord) {
    return `${count} ${count === 1 ? singular : (pluralWord || `${singular}s`)}`;
  }

  function clampInteger(value, min, max) {
    const number = Number(value);
    if (!Number.isFinite(number)) return min;
    return Math.min(max, Math.max(min, Math.round(number)));
  }

  /* ------------------------------------------------------------------ *
   * Persistencia y arranque
   * ------------------------------------------------------------------ */

  function loadState() {
    try {
      const stored = localStorage.getItem(E.STORAGE_KEY);
      if (!stored) return { data: E.createInitialState(), stored: false };
      return { data: E.normalizeState(JSON.parse(stored)), stored: true };
    } catch (error) {
      ui.storageOK = false;
      return { data: E.createInitialState(), stored: false, error };
    }
  }

  function saveState(options) {
    try {
      state.updatedAt = new Date().toISOString();
      localStorage.setItem(E.STORAGE_KEY, JSON.stringify(state));
      ui.storageOK = true;
      return true;
    } catch (error) {
      ui.storageOK = false;
      if (!(options && options.silent)) {
        toast('No se pudieron guardar los cambios en este navegador.', { tone: 'error', duration: 6000 });
      }
      return false;
    }
  }

  function routeFromHash() {
    const value = (location.hash || '').replace(/^#\/?/, '').split('?')[0];
    return ROUTES.indexOf(value) >= 0 ? value : 'resumen';
  }

  function setMonth(monthKey, options) {
    if (!E.isValidMonth(monthKey)) return;
    ui.month = monthKey;
    renderAll({ scroll: !(options && options.keepScroll) });
  }

  function ensureValidMonth() {
    if (!E.isValidMonth(ui.month)) ui.month = E.currentMonthKey();
  }

  function init() {
    const loaded = loadState();
    state = loaded.data;
    ensureValidMonth();

    const params = new URLSearchParams(location.search);
    const wantsDemo = params.get('demo') === '1';
    if (wantsDemo && !loaded.stored && !E.hasMovements(state)) {
      state = E.seedDemo(new Date());
      saveState({ silent: true });
      ui.demoLoaded = true;
    }

    if (!location.hash) history.replaceState(null, '', '#/resumen');
    ui.route = routeFromHash();

    let autoClosed = 0;
    if (state.settings.autoClose) autoClosed = runAutoClose({ silent: true, atStartup: true });

    document.addEventListener('click', handleDocumentClick);
    document.addEventListener('change', handleDocumentChange);
    document.addEventListener('keydown', handleKeydown);
    window.addEventListener('hashchange', function () {
      const next = routeFromHash();
      if (next === ui.route) return;
      closeModal({ restoreFocus: false });
      closeQuickMenu();
      ui.route = next;
      renderAll({ scroll: true });
    });

    renderAll({ scroll: false });

    if (autoClosed > 0) {
      toast(`${plural(autoClosed, 'mes cerrado automáticamente', 'meses cerrados automáticamente')}. Revisa tu ahorro.`, { tone: 'info', duration: 6000 });
    }
    if (loaded.error) {
      toast('No pudimos leer los datos guardados. Hemos empezado con un espacio nuevo.', { tone: 'error', duration: 7000 });
    } else if (ui.demoLoaded) {
      toast('Datos de ejemplo cargados. Puedes empezar de cero desde Ajustes.', { tone: 'info', duration: 6000 });
    }
  }

  /* ------------------------------------------------------------------ *
   * Render principal
   * ------------------------------------------------------------------ */

  function renderAll(options) {
    const opts = options || {};
    ensureValidMonth();
    safeMarkup.clear();
    document.title = `${routeTitle()} · Savia`;
    renderSidebar();
    renderTopbar();
    renderActiveNav();

    const view = $('#view');
    if (view) {
      view.innerHTML = renderRoute();
      view.classList.remove('view-enter');
      void view.offsetWidth;
      view.classList.add('view-enter');
    }

    closeQuickMenu();
    afterRender();
    if (opts.scroll) window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function routeTitle() {
    const titles = {
      resumen: 'Resumen',
      gastos: 'Gastos',
      ingresos: 'Ingresos',
      ahorro: 'Ahorro',
      categorias: 'Categorías',
      ajustes: 'Ajustes'
    };
    return titles[ui.route] || 'Resumen';
  }

  function renderSidebar() {
    const year = Number(ui.month.slice(0, 4));
    const yearData = E.yearSummary(state, year);
    const total = E.totalSavedCents(state);
    const target = Math.max(yearData.plannedCents, 1);
    const progress = Math.min(100, (yearData.savedCents / target) * 100);
    const savedNode = $('#sidebar-saved');
    const progressNode = $('#sidebar-progress');
    const noteNode = $('#sidebar-saved-note');
    if (savedNode) savedNode.textContent = money(total);
    if (progressNode) progressNode.style.width = `${progress}%`;
    if (noteNode) {
      noteNode.textContent = yearData.savedCents > 0
        ? `${money(yearData.savedCents)} este año`
        : 'Sin cierres este año';
    }
    const countNode = $('#nav-expenses-count');
    if (countNode) {
      const count = E.monthTotals(state, ui.month).expenseCount;
      countNode.hidden = count === 0;
      countNode.textContent = count;
    }
  }

  function renderTopbar() {
    const label = $('#period-label');
    if (label) label.textContent = E.monthLabel(ui.month);
    const status = E.monthStatus(state, ui.month);
    const statusNode = $('#month-status');
    if (statusNode) {
      statusNode.className = `status-pill status-${status}`;
      statusNode.textContent = {
        closed: 'Mes cerrado',
        current: 'Mes en curso',
        past: 'Mes pasado',
        future: 'Planificación'
      }[status];
    }
  }

  function renderActiveNav() {
    $$('[data-route]').forEach((node) => {
      const active = node.getAttribute('data-route') === ui.route;
      node.classList.toggle('is-active', active);
      if (active) node.setAttribute('aria-current', 'page');
      else node.removeAttribute('aria-current');
    });
  }

  function renderRoute() {
    switch (ui.route) {
      case 'gastos': return renderExpensesView();
      case 'ingresos': return renderIncomesView();
      case 'ahorro': return renderSavingsView();
      case 'categorias': return renderCategoriesView();
      case 'ajustes': return renderSettingsView();
      default: return renderDashboard();
    }
  }

  function afterRender() {
    const search = $('#expense-search');
    if (search) {
      search.addEventListener('input', debounce(function () {
        ui.expenseFilter.query = search.value;
        refreshExpenseList();
      }, 90));
    }
    const incomeSearch = $('#income-search');
    if (incomeSearch) {
      incomeSearch.addEventListener('input', debounce(function () {
        ui.incomeFilter.query = incomeSearch.value;
        refreshIncomeList();
      }, 90));
    }
    const planForm = $('#plan-form');
    if (planForm) bindPlanForm(planForm);
  }

  function debounce(fn, wait) {
    let timer = null;
    return function () {
      const args = arguments;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(null, args); }, wait);
    };
  }

  /* ------------------------------------------------------------------ *
   * Componentes compartidos
   * ------------------------------------------------------------------ */

  function pageHead(eyebrow, title, lede, actions) {
    return h`
      <section class="page-head">
        <div class="page-head-copy">
          <p class="eyebrow">${eyebrow}</p>
          <h1>${title}</h1>
          <p class="lede">${lede}</p>
        </div>
        <div class="page-head-actions">${actions || ''}</div>
      </section>`;
  }

  function statusTag(status) {
    const labels = {
      closed: ['Cerrado'],
      current: ['En curso'],
      past: ['Pendiente'],
      future: ['Previsto']
    };
    const info = labels[status] || labels.current;
    return h`<span class="mini-status status-${status}"><span class="status-dot"></span>${info[0]}</span>`;
  }

  function emptyState(iconName, title, text, actions, className) {
    return h`
      <div class="empty-state ${className || ''}">
        <span class="empty-icon">${icon(iconName)}</span>
        <h3>${title}</h3>
        <p>${text}</p>
        <div class="empty-actions">${actions || ''}</div>
      </div>`;
  }

  function metricCard(label, value, meta, tone, iconName) {
    return h`
      <article class="metric-card ${tone || ''}">
        <div class="metric-top">
          <span class="metric-icon">${icon(iconName)}</span>
          <span class="metric-label">${label}</span>
        </div>
        <strong class="metric-value">${value}</strong>
        <span class="metric-meta">${meta}</span>
      </article>`;
  }

  function scheduleLabel(item) {
    if (item.type === 'oneoff') {
      return `Puntual · ${E.formatDate(item.date, 'long')}`;
    }
    const start = E.monthLabel(item.startMonth, 'short');
    const end = item.endMonth ? `hasta ${E.monthLabel(item.endMonth, 'short')}` : `desde ${start}`;
    return `Cada mes · día ${item.occurrenceDay || item.day} · ${end}`;
  }

  function scheduleBadge(item) {
    if (item.type === 'oneoff') return h`<span class="badge badge-neutral">Puntual</span>`;
    if (item.endMonth) return h`<span class="badge badge-gold">Temporal</span>`;
    return h`<span class="badge badge-sage">Indefinido</span>`;
  }

  function movementRow(item, kind, options) {
    const opts = options || {};
    const category = kind === 'expense' ? catFor(item) : null;
    const isIncome = kind === 'income';
    const glyph = isIncome
      ? h`<span class="movement-glyph income-glyph">${icon('arrow-down-left')}</span>`
      : h`<span class="movement-glyph" style="${catStyle(category)}">${category.emoji}</span>`;
    const categoryLabel = isIncome ? 'Ingreso' : category.name;
    return h`
      <article class="movement-row ${isIncome ? 'is-income' : ''}" data-id="${item.id}">
        ${glyph}
        <div class="movement-main">
          <div class="movement-title">
            <strong>${item.name}</strong>
            ${opts.showBadge === false ? '' : scheduleBadge(item)}
          </div>
          <div class="movement-meta">
            <span>${categoryLabel}</span>
            <span class="meta-sep">·</span>
            <span>${scheduleLabel(item)}</span>
          </div>
          ${item.notes ? h`<p class="movement-note">${item.notes}</p>` : ''}
        </div>
        <div class="movement-amount ${isIncome ? 'positive' : ''}">
          ${isIncome ? '+' : '−'}${money(item.amountCents, 2)}
        </div>
        <div class="row-actions">
          <button class="icon-btn small" type="button" data-action="edit-${kind}" data-id="${item.id}" aria-label="Editar ${item.name}" title="Editar">
            ${icon('edit')}
          </button>
          <button class="icon-btn small danger-hover" type="button" data-action="delete-${kind}" data-id="${item.id}" aria-label="Eliminar ${item.name}" title="Eliminar">
            ${icon('trash')}
          </button>
        </div>
      </article>`;
  }

  function donutMarkup(rows, totalCents) {
    let cursor = 0;
    const stops = rows.map(function (row) {
      const start = cursor;
      cursor += row.percent;
      return `${row.category.color} ${start}% ${Math.min(100, cursor)}%`;
    });
    const background = rows.length
      ? `conic-gradient(from -90deg, ${stops.join(', ')})`
      : 'conic-gradient(from -90deg, #e9e3d6 0% 100%)';
    return h`
      <div class="donut" style="background:${background}">
        <div class="donut-hole">
          <span>Total</span>
          <strong>${money(totalCents)}</strong>
        </div>
      </div>`;
  }

  function progressRing(value, options) {
    const opts = options || {};
    const radius = 34;
    const circumference = 2 * Math.PI * radius;
    const capped = Math.max(0, Math.min(100, value));
    const offset = circumference - (capped / 100) * circumference;
    return h`
      <div class="ring ${opts.className || ''}">
        <svg viewBox="0 0 84 84" aria-hidden="true">
          <circle class="ring-track" cx="42" cy="42" r="${radius}"></circle>
          <circle class="ring-value" cx="42" cy="42" r="${radius}"
            style="stroke-dasharray:${circumference.toFixed(2)};stroke-dashoffset:${offset.toFixed(2)}"></circle>
        </svg>
        <div class="ring-label"><strong>${Math.round(capped)}%</strong><span>${opts.label || ''}</span></div>
      </div>`;
  }

  /* ------------------------------------------------------------------ *
   * Resumen
   * ------------------------------------------------------------------ */

  function renderDashboard() {
    if (!E.hasMovements(state) && E.totalSavedCents(state) === 0) return renderWelcome();
    const totals = E.monthTotals(state, ui.month);
    const year = Number(ui.month.slice(0, 4));
    const yearData = E.yearSummary(state, year);
    const savedTotal = E.totalSavedCents(state);
    const status = E.monthStatus(state, ui.month);
    const closing = state.closings[ui.month];
    const pending = E.pendingCloseMonths(state, E.currentMonthKey());
    const availablePositive = totals.availableCents >= 0;
    const statusTitle = {
      closed: `${E.monthName(ui.month)}, cerrado.`,
      current: `${E.monthName(ui.month)}, en orden.`,
      past: `${E.monthName(ui.month)}, con perspectiva.`,
      future: `${E.monthName(ui.month)}, por delante.`
    }[status];
    let lede;
    if (status === 'closed' && closing) {
      lede = `Cerraste el mes con ${money(closing.contributionCents)} hacia tu ahorro. Esta es la foto de lo que pasó.`;
    } else if (!totals.incomeCents) {
      lede = 'Añade tus ingresos para saber cuánto puedes gastar sin remordimientos.';
    } else if (availablePositive) {
      lede = `Te quedan ${money(totals.availableCents)} para gastar después de cubrir ${money(totals.expenseCents)} de gastos y apartar ${money(totals.plannedCents)}.`;
    } else {
      lede = `Tu plan se sale ${money(Math.abs(totals.availableCents))} de tus ingresos este mes. Toca ajustar alguna pieza.`;
    }

    const headerActions = h`
      ${status === 'current' || status === 'past' ? h`
        <button class="btn btn-secondary" type="button" data-action="close-month" data-month="${ui.month}">
          ${icon('check')} Cerrar mes
        </button>` : ''}
      <button class="btn btn-primary" type="button" data-action="add-expense">
        ${icon('plus')} Añadir gasto
      </button>`;

    const pendingBanner = pending.length ? h`
      <div class="banner banner-soft">
        <span class="banner-icon">${icon('bell')}</span>
        <div class="banner-copy">
          <strong>${pending.length === 1 ? 'Hay un mes sin cerrar' : `Hay ${pending.length} meses sin cerrar`}</strong>
          <span>Al cerrarlos, lo que sobró pasará a tu colchón. Revisa los importes antes de confirmar.</span>
        </div>
        <a class="btn btn-small btn-secondary" href="#/ahorro">Revisar cierres</a>
      </div>` : '';

    const closedBanner = closing ? h`
      <div class="banner banner-closed">
        <span class="banner-icon">${icon('check')}</span>
        <div class="banner-copy">
          <strong>${E.monthLabel(ui.month)} está cerrado</strong>
          <span>Se añadieron ${money(closing.contributionCents)} a tu ahorro con los datos de ese momento.</span>
        </div>
        <button class="btn btn-small btn-secondary" type="button" data-action="reopen-month" data-month="${ui.month}">Reabrir</button>
      </div>` : '';

    return h`
      <div class="page-stack">
        ${pageHead(`${E.monthName(ui.month)} · ${year}`, statusTitle, lede, headerActions)}
        ${pendingBanner}
        ${closedBanner}

        <section class="hero-grid">
          ${renderSpendHero(totals, status)}
          ${renderSavingsHero(savedTotal, yearData, year)}
        </section>

        <section class="metric-grid">
          ${metricCard('Ingresos', money(totals.incomeCents), `${money(totals.recurringIncomeCents)} fijos · ${money(totals.oneoffIncomeCents)} puntuales`, 'income', 'arrow-down-left')}
          ${metricCard('Gastos', money(totals.expenseCents), `${money(totals.recurringExpenseCents)} fijos · ${money(totals.oneoffExpenseCents)} puntuales`, 'expense', 'arrow-up-right')}
          ${metricCard('Ahorro planificado', money(totals.plannedCents), `${percent(totals.savingsRate, 1)} de tus ingresos`, 'saving', 'piggy')}
          ${metricCard(
            closing ? 'Aportado al ahorro' : 'Ahorro si cierras',
            money(closing ? closing.contributionCents : Math.max(0, totals.incomeCents - totals.expenseCents)),
            closing ? `Plan ${money(closing.plannedCents)} + sobrante` : `Plan ${money(totals.plannedCents)} + sobrante ${money(Math.max(0, totals.availableCents))}`,
            'gold',
            'sparkles'
          )}
        </section>

        <section class="two-col wide-left">
          ${renderYearChartCard(yearData, year)}
          ${renderCategoryCard(totals)}
        </section>

        <section class="two-col">
          ${renderUpcomingCard()}
          ${renderRecentCard()}
        </section>
      </div>`;
  }

  function renderSpendHero(totals, status) {
    const positive = totals.availableCents >= 0;
    const scale = Math.max(totals.incomeCents, totals.expenseCents + totals.plannedCents, 1);
    const expenseWidth = Math.min(100, (totals.expenseCents / scale) * 100);
    const planWidth = Math.min(100, (totals.plannedCents / scale) * 100);
    const availableWidth = Math.max(0, Math.min(100, (totals.availableCents / scale) * 100));
    const days = E.daysRemainingInMonth(ui.month);
    const daily = days > 0 ? Math.round(totals.availableCents / days) : 0;
    const dailyLine = status === 'current' && positive
      ? `Son unos ${money(daily)} al día durante los ${days} días que quedan.`
      : (positive
        ? 'Es el margen que deja tu plan para este mes.'
        : 'Este mes el plan pide más de lo que entra.');

    return h`
      <section class="card spend-hero">
        <div class="card-topline">
          <span class="eyebrow">Disponible este mes</span>
          <span class="soft-pill">${status === 'future' ? 'Previsión' : 'Después de ahorrar'}</span>
        </div>
        <div class="hero-amount ${positive ? '' : 'is-negative'}">
          ${money(totals.availableCents)}
        </div>
        <p class="hero-sub">${dailyLine}</p>

        <div class="allocation-block">
          <div class="allocation-bar" role="img" aria-label="Reparto de tus ingresos entre gastos, ahorro y disponible">
            <span class="alloc-expense" style="width:${expenseWidth}%"></span>
            <span class="alloc-plan" style="width:${planWidth}%"></span>
            <span class="alloc-available" style="width:${availableWidth}%"></span>
          </div>
          <div class="allocation-legend">
            <span><i class="dot expense"></i>Gastos <strong>${money(totals.expenseCents)}</strong></span>
            <span><i class="dot plan"></i>Ahorro <strong>${money(totals.plannedCents)}</strong></span>
            <span><i class="dot available"></i>Disponible <strong>${money(Math.max(0, totals.availableCents))}</strong></span>
          </div>
        </div>

        <div class="hero-foot">
          <div class="hero-foot-item">
            <span>Ingresos</span>
            <strong>${money(totals.incomeCents)}</strong>
          </div>
          <div class="hero-foot-item">
            <span>Gastos</span>
            <strong>${money(totals.expenseCents)}</strong>
          </div>
          <div class="hero-foot-item">
            <span>Ahorro</span>
            <strong>${money(totals.plannedCents)}</strong>
          </div>
          <div class="hero-foot-actions">
            <button class="text-link" type="button" data-action="add-income">${icon('plus')} Ingreso</button>
            <button class="text-link" type="button" data-action="add-expense">${icon('plus')} Gasto</button>
          </div>
        </div>
      </section>`;
  }

  function renderSavingsHero(total, yearData, year) {
    const progress = yearData.plannedCents > 0 ? (yearData.savedCents / yearData.plannedCents) * 100 : 0;
    return h`
      <aside class="savings-hero">
        <div class="savings-hero-top">
          <span class="eyebrow light">Tu colchón</span>
          <span class="savings-badge">${icon('leaf')} ${year}</span>
        </div>
        <strong class="savings-total">${money(total)}</strong>
        <p class="savings-caption">Todo lo que has ido guardando, incluido lo que ya tenías.</p>
        <div class="savings-ring-row">
          ${progressRing(progress, { label: 'del plan' })}
          <div class="savings-ring-copy">
            <span>Ahorro este año</span>
            <strong>${money(yearData.savedCents)}</strong>
            <span>Plan anual ${money(yearData.plannedCents)}</span>
          </div>
        </div>
        <div class="savings-hero-foot">
          <span>${yearData.closedMonths === 1 ? '1 mes cerrado' : `${yearData.closedMonths} meses cerrados`}</span>
          <a class="text-link light-link" href="#/ahorro">Ver mi ahorro ${icon('arrow-up-right')}</a>
        </div>
      </aside>`;
  }

  function renderYearChartCard(yearData, year) {
    const max = Math.max(1, ...yearData.months.map(function (month) {
      return Math.max(month.totals.incomeCents, month.totals.expenseCents);
    }));
    const columns = yearData.months.map(function (month) {
      const incomeHeight = month.totals.incomeCents ? Math.max(3, (month.totals.incomeCents / max) * 100) : 0;
      const expenseHeight = month.totals.expenseCents ? Math.max(3, (month.totals.expenseCents / max) * 100) : 0;
      const selected = month.month === ui.month;
      return h`
        <button class="chart-col ${selected ? 'is-selected' : ''}" type="button" data-action="jump-month" data-month="${month.month}"
          aria-label="${E.monthLabel(month.month)}: ingresos ${money(month.totals.incomeCents)}, gastos ${money(month.totals.expenseCents)}">
          <span class="chart-bars">
            <span class="chart-bar income" style="height:${incomeHeight}%"></span>
            <span class="chart-bar expense" style="height:${expenseHeight}%"></span>
          </span>
          <span class="chart-month">${monthShort(month.month)}</span>
        </button>`;
    });

    return h`
      <section class="card chart-card">
        <div class="section-head">
          <div>
            <span class="eyebrow">Flujo del año</span>
            <h2>Cómo se mueve ${year}</h2>
          </div>
          <div class="chart-legend">
            <span><i class="dot income"></i>Ingresos</span>
            <span><i class="dot expense"></i>Gastos</span>
          </div>
        </div>
        <div class="chart-summary">
          <div><span>Ingresos previstos</span><strong>${money(yearData.incomeCents)}</strong></div>
          <div><span>Gastos previstos</span><strong>${money(yearData.expenseCents)}</strong></div>
          <div><span>Ahorro cerrado</span><strong>${money(yearData.savedCents)}</strong></div>
        </div>
        <div class="bar-chart" role="group" aria-label="Gráfico de ingresos y gastos de los doce meses de ${year}">
          <div class="chart-grid-lines" aria-hidden="true"><span></span><span></span><span></span><span></span></div>
          <div class="chart-columns">${columns}</div>
        </div>
        <div class="card-footline">
          <span>Plan anual de ahorro: <strong>${money(yearData.plannedCents)}</strong></span>
          <a class="text-link" href="#/ahorro">Abrir plan ${icon('arrow-up-right')}</a>
        </div>
      </section>`;
  }

  function renderCategoryCard(totals) {
    const grouped = E.groupCategories(state, ui.month);
    const rows = grouped.rows;
    const legend = rows.length ? safeHtml(rows.map(function (row) {
      return h`
        <div class="legend-row">
          <span class="legend-dot" style="background:${row.category.color}"></span>
          <span class="legend-name">${row.category.emoji} ${row.category.name}</span>
          <span class="legend-value">${money(row.cents)}</span>
          <span class="legend-pct">${percent(row.percent)}</span>
        </div>`;
    }).join('')) : h`<p class="muted-copy">Todavía no hay gastos este mes.</p>`;

    return h`
      <section class="card category-card">
        <div class="section-head">
          <div>
            <span class="eyebrow">En qué se va</span>
            <h2>Gastos por categoría</h2>
          </div>
          <a class="text-link quiet-link" href="#/gastos">Ver gastos ${icon('arrow-up-right')}</a>
        </div>
        <div class="category-breakdown">
          ${donutMarkup(rows, totals.expenseCents)}
          <div class="donut-legend">${legend}</div>
        </div>
        ${rows.length ? h`<div class="card-footline"><span>${plural(rows.reduce((sum, row) => sum + row.count, 0), 'gasto')} este mes</span><a class="text-link" href="#/categorias">Gestionar categorías</a></div>` : ''}
      </section>`;
  }

  function renderUpcomingCard() {
    const payments = E.nextPayments(state, ui.month);
    const list = payments.length ? payments.map(function (item) {
      const category = catFor(item);
      return h`
        <div class="payment-row">
          <div class="date-chip"><strong>${item.occurrenceDay}</strong><span>${monthShort(ui.month)}</span></div>
          <span class="mini-glyph" style="${catStyle(category)}">${category.emoji}</span>
          <div class="payment-main">
            <strong>${item.name}</strong>
            <span>${category.name}</span>
          </div>
          <strong class="payment-amount">${money(item.amountCents, 2)}</strong>
        </div>`;
    }) : h`
      <div class="inline-empty">
        ${icon('check')}
        <div><strong>No quedan pagos por delante.</strong><span>Todo lo de este mes ya está registrado.</span></div>
      </div>`;

    return h`
      <section class="card list-card">
        <div class="section-head">
          <div>
            <span class="eyebrow">Lo que viene</span>
            <h2>Próximos pagos</h2>
          </div>
          <span class="soft-pill">${payments.length ? plural(payments.length, 'pago') : 'Al día'}</span>
        </div>
        <div class="payment-list">${list}</div>
        <div class="card-footline"><a class="text-link" href="#/gastos">Ver todos los gastos ${icon('arrow-up-right')}</a></div>
      </section>`;
  }

  function renderRecentCard() {
    const movements = E.recentMovements(state, ui.month, 5);
    const rows = movements.length ? movements.map(function (item) {
      const isIncome = item.movementKind === 'income';
      const category = isIncome ? null : catFor(item);
      return h`
        <div class="recent-row">
          <span class="mini-glyph ${isIncome ? 'income' : ''}" style="${isIncome ? '' : catStyle(category)}">
            ${isIncome ? icon('arrow-down-left') : category.emoji}
          </span>
          <div class="recent-main">
            <strong>${item.name}</strong>
            <span>${isIncome ? 'Ingreso' : category.name} · ${E.formatDate(item.occurrenceDate, 'short')}</span>
          </div>
          <strong class="recent-amount ${isIncome ? 'positive' : ''}">${isIncome ? '+' : '−'}${money(item.amountCents, 2)}</strong>
        </div>`;
    }) : h`<p class="muted-copy">Aún no hay movimientos este mes.</p>`;

    return h`
      <section class="card list-card">
        <div class="section-head">
          <div>
            <span class="eyebrow">El mes, de un vistazo</span>
            <h2>Movimientos</h2>
          </div>
          <div class="row-inline-actions">
            <button class="icon-btn" type="button" data-action="add-expense" aria-label="Añadir gasto">${icon('plus')}</button>
            <button class="icon-btn" type="button" data-action="add-income" aria-label="Añadir ingreso">${icon('arrow-down-left')}</button>
          </div>
        </div>
        <div class="recent-list">${rows}</div>
        <div class="card-footline"><a class="text-link" href="#/gastos">Explorar movimientos ${icon('arrow-up-right')}</a></div>
      </section>`;
  }

  function renderWelcome() {
    const planAmount = state.plan.method === 'percent'
      ? `${state.plan.percent} %`
      : `${money(state.plan.fixedCents)}/mes`;
    return h`
      <div class="welcome-page">
        <section class="welcome-hero">
          <div class="welcome-copy">
            <span class="welcome-kicker">${icon('leaf')} Savia · finanzas con calma</span>
            <h1>Tu dinero,<br><em>con perspectiva.</em></h1>
            <p class="welcome-lede">Planifica lo que entra y lo que sale. Decide cuánto quieres guardar y deja que lo que sobre se sume solo a tu ahorro.</p>
            <div class="welcome-actions">
              <button class="btn btn-primary btn-large" type="button" data-action="add-income">${icon('plus')} Añadir mi primer ingreso</button>
              <button class="btn btn-secondary btn-large" type="button" data-action="add-expense">Añadir un gasto</button>
            </div>
            <button class="text-link welcome-demo" type="button" data-action="load-demo">Ver cómo funciona con datos de ejemplo ${icon('arrow-up-right')}</button>
          </div>

          <div class="welcome-art" aria-hidden="true">
            <div class="art-orbit"></div>
            <div class="art-leaf art-leaf-one">${icon('leaf')}</div>
            <div class="art-leaf art-leaf-two">${icon('leaf')}</div>
            <div class="art-card art-card-main">
              <div class="art-card-top"><span>Tu plan de ahorro</span>${icon('sparkles')}</div>
              <strong>${planAmount}</strong>
              <div class="art-mini-chart">
                <span style="height:34%"></span><span style="height:52%"></span><span style="height:44%"></span>
                <span style="height:68%"></span><span style="height:61%"></span><span style="height:88%"></span>
              </div>
            </div>
            <div class="art-card art-card-save">
              <span class="art-check">${icon('check')}</span>
              <div><small>Este mes</small><strong>+ 350 €</strong><span>al ahorro</span></div>
            </div>
            <div class="art-chip art-chip-food">🛒 Comida</div>
            <div class="art-chip art-chip-fun">🎬 Ocio</div>
            <div class="art-chip art-chip-uni">🎓 Universidad</div>
          </div>
        </section>

        <section class="welcome-features">
          <article>
            <span class="feature-icon">${icon('repeat')}</span>
            <h3>Gastos a tu ritmo</h3>
            <p>Una suscripción para siempre o un pago a plazos durante tres meses. Tú pones la fecha de fin.</p>
          </article>
          <article>
            <span class="feature-icon">${icon('piggy')}</span>
            <h3>Ahorro con intención</h3>
            <p>Una cantidad fija o un porcentaje. Savia calcula cuánto te queda para gastar cada mes.</p>
          </article>
          <article>
            <span class="feature-icon">${icon('sparkles')}</span>
            <h3>El sobrante vuelve a ti</h3>
            <p>Al cerrar el mes, lo que no hayas gastado se suma automáticamente a tu colchón.</p>
          </article>
        </section>
      </div>`;
  }

  /* ------------------------------------------------------------------ *
   * Gastos
   * ------------------------------------------------------------------ */

  function filteredExpenses() {
    const items = E.monthItems(state, ui.month).expenses;
    const filter = ui.expenseFilter;
    const query = filter.query.trim().toLocaleLowerCase('es');
    return items.filter(function (item) {
      if (filter.type !== 'all' && item.type !== filter.type) return false;
      if (filter.category !== 'all' && item.categoryId !== filter.category) return false;
      if (query) {
        const category = catFor(item);
        const haystack = `${item.name} ${category.name} ${item.notes || ''}`.toLocaleLowerCase('es');
        if (haystack.indexOf(query) < 0) return false;
      }
      return true;
    });
  }

  function expenseListMarkup() {
    const items = filteredExpenses();
    const all = E.monthItems(state, ui.month).expenses;
    if (!all.length) {
      return emptyState('receipt', 'Aún no hay gastos este mes', 'Empieza por lo fijo: el alquiler, el transporte, una suscripción. Después añade lo puntual.', h`
        <button class="btn btn-primary" type="button" data-action="add-expense">${icon('plus')} Añadir gasto</button>
        <button class="btn btn-secondary" type="button" data-action="add-income">Añadir ingreso</button>`, 'roomy');
    }
    if (!items.length) {
      return emptyState('search', 'No encontramos nada', 'Prueba con otro nombre, categoría o tipo de gasto.', h`
        <button class="btn btn-secondary" type="button" data-action="clear-expense-filters">Quitar filtros</button>`);
    }
    const groups = [];
    if (ui.expenseFilter.type !== 'oneoff') {
      const monthly = items.filter((item) => item.type === 'monthly');
      if (monthly.length) groups.push({ title: 'Gastos mensuales', note: 'Se repiten cada mes', items: monthly });
    }
    if (ui.expenseFilter.type !== 'monthly') {
      const oneoff = items.filter((item) => item.type === 'oneoff');
      if (oneoff.length) groups.push({ title: 'Gastos puntuales', note: 'Solo ocurren una vez', items: oneoff });
    }
    return safeHtml(groups.map(function (group) {
      return h`
        <div class="list-group">
          <div class="list-group-head">
            <h3>${group.title} <span>${group.items.length}</span></h3>
            <p>${group.note}</p>
          </div>
          <div class="movement-list">${group.items.map((item) => movementRow(item, 'expense'))}</div>
        </div>`;
    }).join(''));
  }

  function renderExpensesView() {
    const stats = E.expenseStats(state, ui.month);
    const totalCount = E.monthTotals(state, ui.month).expenseCount;
    const categoryOptions = state.categories.map(function (category) {
      return h`<option value="${category.id}" ${ui.expenseFilter.category === category.id ? 'selected' : ''}>${category.emoji} ${category.name}</option>`;
    });
    const allCategories = h`<option value="all" ${ui.expenseFilter.category === 'all' ? 'selected' : ''}>Todas las categorías</option>`;

    return h`
      <div class="page-stack">
        ${pageHead(
          'Cada euro, en su sitio',
          'Gastos',
          `Todo lo que sale en ${monthPhrase(ui.month)}. Los mensuales se repiten solos; los puntuales, una sola vez.`,
          h`<button class="btn btn-primary" type="button" data-action="add-expense">${icon('plus')} Añadir gasto</button>`
        )}

        <section class="metric-grid three">
          ${metricCard('Total del mes', money(stats.totalCents), plural(stats.count, 'movimiento'), 'expense', 'receipt')}
          ${metricCard('Mensuales', money(stats.recurringCents), 'Fijos y temporales', 'saving', 'repeat')}
          ${metricCard('Puntuales', money(stats.oneoffCents), 'Una sola vez', 'gold', 'calendar')}
        </section>

        <section class="card list-card main-list-card">
          <div class="toolbar">
            <div class="segmented compact" role="group" aria-label="Tipo de gasto">
              <button class="${ui.expenseFilter.type === 'all' ? 'is-active' : ''}" type="button" data-action="filter-expense-type" data-value="all">Todos</button>
              <button class="${ui.expenseFilter.type === 'monthly' ? 'is-active' : ''}" type="button" data-action="filter-expense-type" data-value="monthly">Mensuales</button>
              <button class="${ui.expenseFilter.type === 'oneoff' ? 'is-active' : ''}" type="button" data-action="filter-expense-type" data-value="oneoff">Puntuales</button>
            </div>
            <div class="search-field">
              ${icon('search')}
              <input id="expense-search" type="search" placeholder="Buscar gasto…" value="${ui.expenseFilter.query}" autocomplete="off" aria-label="Buscar gasto">
            </div>
            <select id="expense-category-filter" class="select-compact" aria-label="Filtrar por categoría">
              ${allCategories}${categoryOptions}
            </select>
          </div>
          <div class="list-toolbar-foot">
            <span id="expense-count">${itemsCountLabel(filteredExpenses().length, totalCount)}</span>
            ${ui.expenseFilter.type !== 'all' || ui.expenseFilter.category !== 'all' || ui.expenseFilter.query ? h`
              <button class="text-link" type="button" data-action="clear-expense-filters">Limpiar filtros</button>` : ''}
          </div>
          <div id="expense-list">${expenseListMarkup()}</div>
        </section>

        <p class="page-note">${icon('info')} Puedes editar un gasto mensual para ponerle una fecha de fin, o dejarlo indefinido hasta que lo canceles.</p>
      </div>`;
  }

  function itemsCountLabel(shown, total) {
    if (shown === total) return `${plural(total, 'movimiento')} este mes`;
    return `${shown} de ${total} movimientos`;
  }

  function refreshExpenseList() {
    const list = $('#expense-list');
    const count = $('#expense-count');
    if (list) list.innerHTML = expenseListMarkup();
    if (count) {
      count.textContent = itemsCountLabel(filteredExpenses().length, E.monthTotals(state, ui.month).expenseCount);
    }
  }

  /* ------------------------------------------------------------------ *
   * Ingresos
   * ------------------------------------------------------------------ */

  function filteredIncomes() {
    const items = E.monthItems(state, ui.month).incomes;
    const filter = ui.incomeFilter;
    const query = filter.query.trim().toLocaleLowerCase('es');
    return items.filter(function (item) {
      if (filter.type !== 'all' && item.type !== filter.type) return false;
      if (query && `${item.name} ${item.notes || ''}`.toLocaleLowerCase('es').indexOf(query) < 0) return false;
      return true;
    });
  }

  function incomeListMarkup() {
    const items = filteredIncomes();
    const all = E.monthItems(state, ui.month).incomes;
    if (!all.length) {
      return emptyState('wallet', 'Aún no hay ingresos este mes', 'Añade tu nómina o cualquier entrada puntual. Con eso Savia puede decirte cuánto te queda para gastar.', h`
        <button class="btn btn-primary" type="button" data-action="add-income">${icon('plus')} Añadir ingreso</button>
        <button class="btn btn-secondary" type="button" data-action="add-expense">Añadir gasto</button>`, 'roomy');
    }
    if (!items.length) {
      return emptyState('search', 'No encontramos ese ingreso', 'Prueba con otro nombre o cambia el filtro.', h`
        <button class="btn btn-secondary" type="button" data-action="clear-income-filters">Quitar filtros</button>`);
    }
    const groups = [];
    if (ui.incomeFilter.type !== 'oneoff') {
      const monthly = items.filter((item) => item.type === 'monthly');
      if (monthly.length) groups.push({ title: 'Ingresos mensuales', note: 'Se repiten cada mes', items: monthly });
    }
    if (ui.incomeFilter.type !== 'monthly') {
      const oneoff = items.filter((item) => item.type === 'oneoff');
      if (oneoff.length) groups.push({ title: 'Ingresos puntuales', note: 'Solo ocurren una vez', items: oneoff });
    }
    return safeHtml(groups.map(function (group) {
      return h`
        <div class="list-group">
          <div class="list-group-head">
            <h3>${group.title} <span>${group.items.length}</span></h3>
            <p>${group.note}</p>
          </div>
          <div class="movement-list">${group.items.map((item) => movementRow(item, 'income'))}</div>
        </div>`;
    }).join(''));
  }

  function renderIncomesView() {
    const stats = E.incomeStats(state, ui.month);
    const year = Number(ui.month.slice(0, 4));
    const annual = E.yearSummary(state, year).incomeCents;
    return h`
      <div class="page-stack">
        ${pageHead(
          'Lo que entra también cuenta',
          'Ingresos',
          `Tu punto de partida en ${monthPhrase(ui.month)}. Los mensuales se repiten; los puntuales entran una sola vez.`,
          h`<button class="btn btn-primary" type="button" data-action="add-income">${icon('plus')} Añadir ingreso</button>`
        )}

        <section class="metric-grid four">
          ${metricCard('Este mes', money(stats.totalCents), plural(stats.count, 'entrada'), 'income', 'wallet')}
          ${metricCard('Mensuales', money(stats.recurringCents), 'Nómina y rentas fijas', 'saving', 'repeat')}
          ${metricCard('Puntuales', money(stats.oneoffCents), 'Extras y trabajos sueltos', 'gold', 'calendar')}
          ${metricCard(`Año ${year}`, money(annual), 'Ingresos previstos', 'neutral', 'sparkles')}
        </section>

        <section class="card list-card main-list-card">
          <div class="toolbar">
            <div class="segmented compact" role="group" aria-label="Tipo de ingreso">
              <button class="${ui.incomeFilter.type === 'all' ? 'is-active' : ''}" type="button" data-action="filter-income-type" data-value="all">Todos</button>
              <button class="${ui.incomeFilter.type === 'monthly' ? 'is-active' : ''}" type="button" data-action="filter-income-type" data-value="monthly">Mensuales</button>
              <button class="${ui.incomeFilter.type === 'oneoff' ? 'is-active' : ''}" type="button" data-action="filter-income-type" data-value="oneoff">Puntuales</button>
            </div>
            <div class="search-field">
              ${icon('search')}
              <input id="income-search" type="search" placeholder="Buscar ingreso…" value="${ui.incomeFilter.query}" autocomplete="off" aria-label="Buscar ingreso">
            </div>
          </div>
          <div class="list-toolbar-foot">
            <span id="income-count">${itemsCountLabel(filteredIncomes().length, E.monthTotals(state, ui.month).incomeCount)}</span>
            ${ui.incomeFilter.type !== 'all' || ui.incomeFilter.query ? h`
              <button class="text-link" type="button" data-action="clear-income-filters">Limpiar filtros</button>` : ''}
          </div>
          <div id="income-list">${incomeListMarkup()}</div>
        </section>

        <p class="page-note">${icon('info')} Si un ingreso extra no se repite, márcalo como puntual. Así no infla los meses siguientes.</p>
      </div>`;
  }

  function refreshIncomeList() {
    const list = $('#income-list');
    const count = $('#income-count');
    if (list) list.innerHTML = incomeListMarkup();
    if (count) {
      count.textContent = itemsCountLabel(filteredIncomes().length, E.monthTotals(state, ui.month).incomeCount);
    }
  }

  /* ------------------------------------------------------------------ *
   * Ahorro
   * ------------------------------------------------------------------ */

  function renderSavingsView() {
    const year = Number(ui.month.slice(0, 4));
    const yearData = E.yearSummary(state, year);
    const total = E.totalSavedCents(state);
    const closingCount = Object.keys(state.closings).length;
    const starting = state.plan.startingBalanceCents;
    const pending = E.pendingCloseMonths(state, E.currentMonthKey());
    const totals = E.monthTotals(state, ui.month);
    const planTarget = totals.plannedCents;
    const planMethodText = state.plan.method === 'percent'
      ? `${state.plan.percent} % de ${state.plan.base === 'expenses' ? 'tus gastos' : 'tus ingresos'}`
      : `${money(state.plan.fixedCents)} al mes`;
    const yearProgress = yearData.plannedCents > 0 ? (yearData.savedCents / yearData.plannedCents) * 100 : 0;
    const yearProgressText = yearData.plannedCents > 0 && yearData.savedCents >= yearData.plannedCents
      ? 'Objetivo superado'
      : `${percent(Math.min(100, yearProgress))} completado`;
    const sparkMax = Math.max(1, ...yearData.months.map(function (entry) { return entry.contributionCents; }));
    const sparkBars = yearData.months.map(function (entry) {
      const height = entry.contributionCents > 0 ? Math.max(4, (entry.contributionCents / sparkMax) * 100) : 2;
      return h`<span class="${entry.closing ? 'is-closed' : ''} ${entry.month === ui.month ? 'is-current' : ''}" style="height:${height}%"></span>`;
    });

    const headerActions = pending.length ? h`
      <button class="btn btn-secondary" type="button" data-action="close-pending">${icon('check')} Cerrar ${pending.length === 1 ? 'mes pendiente' : `${pending.length} meses`}</button>` : '';

    return h`
      <div class="page-stack">
        ${pageHead(
          'Constancia antes que intensidad',
          'Ahorro',
          'Decide cuánto quieres guardar. Savia calcula lo que te queda para gastar y suma el sobrante al cerrar cada mes.',
          headerActions
        )}

        <section class="savings-top-grid">
          <section class="savings-overview">
            <div class="savings-hero-top">
              <span class="eyebrow light">Tu colchón total</span>
              <span class="savings-badge">${icon('sparkles')} ${closingCount} ${closingCount === 1 ? 'cierre' : 'cierres'}</span>
            </div>
            <strong class="savings-total large">${money(total)}</strong>
            <p class="savings-caption">Ahorro inicial ${money(starting)} + ${money(total - starting)} de tus cierres.</p>
            <div class="overview-divider"></div>
            <div class="overview-stats">
              <div><span>Este año</span><strong>${money(yearData.savedCents)}</strong><small>${plural(yearData.closedMonths, 'mes cerrado', 'meses cerrados')}</small></div>
              <div><span>Plan anual</span><strong>${money(yearData.plannedCents)}</strong><small>${yearProgressText}</small></div>
              <div><span>Este mes</span><strong>${money(planTarget)}</strong><small>${planMethodText}</small></div>
            </div>
            <div class="overview-spark-block">
              <div class="overview-spark-head"><span>Aportaciones del año</span><strong>${money(yearData.projectedContributionCents)} previsto</strong></div>
              <div class="overview-spark" aria-hidden="true">${sparkBars}</div>
            </div>
            <div class="overview-progress">
              <div class="progress-track light"><span style="width:${Math.min(100, yearData.plannedCents ? (yearData.savedCents / yearData.plannedCents) * 100 : 0)}%"></span></div>
              <span>${yearData.plannedCents > 0 && yearData.savedCents >= yearData.plannedCents ? `Plan anual superado por ${money(yearData.savedCents - yearData.plannedCents)}` : `${money(Math.max(0, yearData.plannedCents - yearData.savedCents))} por delante en el plan`}</span>
            </div>
          </section>

          <section class="card plan-card">
            <div class="section-head">
              <div>
                <span class="eyebrow">Tu intención</span>
                <h2>Plan de ahorro</h2>
              </div>
              <span class="soft-pill">${state.plan.method === 'fixed' ? 'Cantidad fija' : 'Porcentaje'}</span>
            </div>
            <form id="plan-form" class="plan-form" novalidate>
              <div class="segmented plan-method" role="group" aria-label="Método de ahorro">
                <label class="${state.plan.method === 'fixed' ? 'is-active' : ''}">
                  <input type="radio" name="plan-method" value="fixed" ${state.plan.method === 'fixed' ? 'checked' : ''}>
                  <span>Cantidad fija</span>
                </label>
                <label class="${state.plan.method === 'percent' ? 'is-active' : ''}">
                  <input type="radio" name="plan-method" value="percent" ${state.plan.method === 'percent' ? 'checked' : ''}>
                  <span>Porcentaje</span>
                </label>
              </div>

              <div class="plan-fields">
                <label class="field" data-plan-field="fixed">
                  <span>Quiero ahorrar al mes</span>
                  <div class="money-field">
                    <input type="text" name="fixed-amount" inputmode="decimal" value="${E.amountToInput(state.plan.fixedCents)}" autocomplete="off" aria-label="Cantidad fija mensual">
                    <span>€</span>
                  </div>
                </label>

                <div class="plan-percent-fields" data-plan-field="percent">
                  <label class="field">
                    <span>Quiero ahorrar</span>
                    <div class="percent-field">
                      <input type="text" name="percent" inputmode="decimal" value="${String(state.plan.percent).replace('.', ',')}" autocomplete="off" aria-label="Porcentaje de ahorro">
                      <span>%</span>
                    </div>
                  </label>
                  <label class="field">
                    <span>Calculado sobre</span>
                    <select name="percent-base">
                      <option value="income" ${state.plan.base === 'income' ? 'selected' : ''}>Mis ingresos</option>
                      <option value="expenses" ${state.plan.base === 'expenses' ? 'selected' : ''}>Mis gastos</option>
                    </select>
                  </label>
                </div>

                <label class="field">
                  <span>Ahorro que ya tenías</span>
                  <div class="money-field">
                    <input type="text" name="starting-balance" inputmode="decimal" value="${E.amountToInput(state.plan.startingBalanceCents)}" autocomplete="off" aria-label="Ahorro inicial">
                    <span>€</span>
                  </div>
                </label>
              </div>

              <div class="plan-preview" id="plan-preview"></div>
              <div class="plan-form-foot">
                <button class="btn btn-primary" type="submit">Guardar plan</button>
                <span>Puedes cambiarlo cuando quieras.</span>
              </div>
            </form>
          </section>
        </section>

        <section class="card savings-table-card">
          <div class="section-head table-head">
            <div>
              <span class="eyebrow">Mes a mes</span>
              <h2>El año ${year}</h2>
              <p class="section-sub">Las aportaciones cerradas son reales; las abiertas son una estimación con lo que hay registrado.</p>
            </div>
            <div class="year-switcher" aria-label="Cambiar de año">
              <button class="icon-btn" type="button" data-action="prev-year" aria-label="Año anterior">${icon('chevron-left')}</button>
              <strong>${year}</strong>
              <button class="icon-btn" type="button" data-action="next-year" aria-label="Año siguiente">${icon('chevron-right')}</button>
            </div>
          </div>
          ${renderSavingsTable(yearData)}
          ${renderSavingsMobileList(yearData)}
          <div class="card-footline">
            <span>${icon('info')} Cerrar un mes guarda una foto: si luego cambias movimientos, reabre el mes para recalcular.</span>
          </div>
        </section>

        <section class="how-it-works">
          <div class="how-head">
            <span class="eyebrow">Sin trucos</span>
            <h2>¿Cómo se calcula?</h2>
          </div>
          <div class="how-grid">
            <article><span class="step-number">01</span><h3>Tu plan</h3><p>Ahorro fijo o un porcentaje de tus ingresos (o gastos). Ese importe se aparta mentalmente cada mes.</p></article>
            <article><span class="step-number">02</span><h3>Tu mes real</h3><p>Ingresos menos gastos. Si te has pasado del plan, la aportación baja; si te ha sobrado, sube.</p></article>
            <article><span class="step-number">03</span><h3>Tu colchón</h3><p>Al cerrar, la diferencia positiva se suma al total. Puedes reabrir el mes si necesitas corregir.</p></article>
          </div>
        </section>
      </div>`;
  }

  function renderSavingsTable(yearData) {
    const rows = yearData.months.map(function (entry) {
      const status = E.monthStatus(state, entry.month);
      const closed = Boolean(entry.closing);
      const contribution = closed ? entry.closing.contributionCents : entry.contributionCents;
      const hasActivity = entry.totals.hasActivity;
      const canClose = !closed && status !== 'future' && hasActivity;
      let action = h`<span class="table-muted">—</span>`;
      if (closed) {
        action = h`<button class="text-link small-link" type="button" data-action="reopen-month" data-month="${entry.month}">Reabrir</button>`;
      } else if (canClose) {
        action = h`<button class="btn btn-tiny btn-secondary" type="button" data-action="close-month" data-month="${entry.month}">Cerrar</button>`;
      } else if (status === 'future' || !hasActivity) {
        action = h`<span class="table-muted">${hasActivity ? '—' : 'Sin datos'}</span>`;
      }
      return h`
        <tr class="${entry.month === ui.month ? 'is-selected' : ''} ${closed ? 'is-closed' : ''}">
          <td data-label="Mes">
            <button class="month-link" type="button" data-action="jump-month" data-month="${entry.month}">
              <span class="month-dot"></span>${capitalize(monthShort(entry.month))}
            </button>
          </td>
          <td data-label="Ingresos">${entry.totals.incomeCents ? money(entry.totals.incomeCents) : '—'}</td>
          <td data-label="Gastos">${entry.totals.expenseCents ? money(entry.totals.expenseCents) : '—'}</td>
          <td data-label="Plan">${money(entry.totals.plannedCents)}</td>
          <td data-label="Aportación" class="${closed ? 'strong-cell' : 'estimated-cell'}">
            ${hasActivity ? `${closed ? '' : '~'}${money(contribution)}` : '—'}
          </td>
          <td data-label="Estado">${statusTag(status)}</td>
          <td data-label="Acción" class="action-cell">${action}</td>
        </tr>`;
    }).join('');
    safeMarkup.add(rows);

    return h`
      <div class="table-wrap">
        <table class="savings-table">
          <thead>
            <tr>
              <th>Mes</th>
              <th>Ingresos</th>
              <th>Gastos</th>
              <th>Plan</th>
              <th>Aportación</th>
              <th>Estado</th>
              <th><span class="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
          <tfoot>
            <tr>
              <td>Total ${yearData.year}</td>
              <td>${money(yearData.incomeCents)}</td>
              <td>${money(yearData.expenseCents)}</td>
              <td>${money(yearData.plannedCents)}</td>
              <td>${money(yearData.savedCents)}<small> + ${money(Math.max(0, yearData.projectedContributionCents - yearData.savedCents))} previsto</small></td>
              <td colspan="2">${yearData.closedMonths} de 12 cerrados</td>
            </tr>
          </tfoot>
        </table>
      </div>`;
  }

  function renderSavingsMobileList(yearData) {
    const rows = yearData.months.map(function (entry) {
      const status = E.monthStatus(state, entry.month);
      const closed = Boolean(entry.closing);
      const hasActivity = entry.totals.hasActivity;
      const contribution = closed ? entry.closing.contributionCents : entry.contributionCents;
      let action = '';
      if (closed) {
        action = h`<button class="text-link small-link" type="button" data-action="reopen-month" data-month="${entry.month}">Reabrir</button>`;
      } else if (!closed && status !== 'future' && hasActivity) {
        action = h`<button class="btn btn-tiny btn-secondary" type="button" data-action="close-month" data-month="${entry.month}">Cerrar</button>`;
      }
      return h`
        <article class="savings-mobile-month ${entry.month === ui.month ? 'is-selected' : ''}">
          <div class="savings-mobile-head">
            <button class="month-link" type="button" data-action="jump-month" data-month="${entry.month}">
              <span class="month-dot"></span>${capitalize(monthShort(entry.month))}
            </button>
            ${statusTag(status)}
          </div>
          <div class="savings-mobile-grid">
            <div><span>Ingresos</span><strong>${entry.totals.incomeCents ? money(entry.totals.incomeCents) : '—'}</strong></div>
            <div><span>Gastos</span><strong>${entry.totals.expenseCents ? money(entry.totals.expenseCents) : '—'}</strong></div>
            <div><span>Plan</span><strong>${money(entry.totals.plannedCents)}</strong></div>
            <div><span>Aportación</span><strong class="${closed ? 'positive' : 'estimated-cell'}">${hasActivity ? `${closed ? '' : '~'}${money(contribution)}` : '—'}</strong></div>
          </div>
          ${action ? h`<div class="savings-mobile-foot">${action}</div>` : ''}
        </article>`;
    });
    return h`
      <div class="savings-mobile-list">
        ${rows}
        <div class="savings-mobile-total">
          <div><span>Total ${yearData.year}</span><strong>${money(yearData.savedCents)}</strong></div>
          <small>+ ${money(Math.max(0, yearData.projectedContributionCents - yearData.savedCents))} previsto · ${yearData.closedMonths} de 12 cerrados</small>
        </div>
      </div>`;
  }

  function bindPlanForm(form) {
    const preview = $('#plan-preview');
    const update = function () {
      const draft = readPlanDraft(form);
      if (!preview) return;
      preview.innerHTML = planPreviewMarkup(draft);
    };
    const syncMethod = function () {
      const checked = $('input[name="plan-method"]:checked', form);
      const method = checked ? checked.value : 'fixed';
      $$('[data-plan-field]', form).forEach(function (field) {
        field.classList.toggle('is-hidden', field.getAttribute('data-plan-field') !== method);
      });
      $$('.plan-method label', form).forEach(function (label) {
        const input = $('input', label);
        label.classList.toggle('is-active', Boolean(input && input.checked));
      });
    };
    form.addEventListener('input', update);
    form.addEventListener('change', function (event) {
      if (event.target.name === 'plan-method') syncMethod();
      update();
    });
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      const draft = readPlanDraft(form);
      if (!draft.valid) {
        toast(draft.error, { tone: 'error' });
        return;
      }
      state.plan = {
        method: draft.method,
        fixedCents: draft.fixedCents,
        percent: draft.percent,
        base: draft.base,
        startingBalanceCents: draft.startingBalanceCents
      };
      saveState();
      renderAll({ scroll: false });
      toast('Plan de ahorro actualizado.');
    });
    syncMethod();
    update();
  }

  function readPlanDraft(form) {
    const methodInput = $('input[name="plan-method"]:checked', form);
    const method = methodInput ? methodInput.value : 'fixed';
    const fixedCents = E.parseAmountToCents($('input[name="fixed-amount"]', form).value);
    const percentValue = E.parseAmountToCents($('input[name="percent"]', form).value);
    const percent = percentValue == null ? null : percentValue / 100;
    const baseInput = $('select[name="percent-base"]', form);
    const base = baseInput ? baseInput.value : 'income';
    const starting = E.parseAmountToCents($('input[name="starting-balance"]', form).value);
    let error = '';
    if (fixedCents == null || fixedCents < 0) error = 'Escribe una cantidad fija válida.';
    if (method === 'percent' && (percent == null || percent < 0 || percent > 100)) error = 'El porcentaje debe estar entre 0 y 100.';
    if (starting == null || starting < 0) error = 'El ahorro inicial debe ser una cantidad válida.';
    return {
      method,
      fixedCents: fixedCents == null ? 0 : fixedCents,
      percent: percent == null ? 0 : percent,
      base,
      startingBalanceCents: starting == null ? 0 : starting,
      valid: !error,
      error
    };
  }

  function planPreviewMarkup(draft) {
    const totals = E.monthTotals(state, ui.month);
    const target = draft.valid ? E.savingsTarget(draft, totals) : 0;
    const available = totals.incomeCents - totals.expenseCents - target;
    const scratch = Object.assign({}, state, { plan: draft });
    const annualPlan = E.yearSummary(scratch, Number(ui.month.slice(0, 4))).plannedCents;
    return h`
      <div class="preview-line"><span>Este mes apartarías</span><strong>${draft.valid ? money(target) : '—'}</strong></div>
      <div class="preview-line"><span>Te quedaría para gastar</span><strong class="${available < 0 ? 'negative' : ''}">${draft.valid ? money(available) : '—'}</strong></div>
      <div class="preview-line"><span>Plan anual estimado</span><strong>${draft.valid ? money(annualPlan) : '—'}</strong></div>
      <p class="preview-note">${draft.valid ? 'Al cerrar el mes, el sobrante se suma además de esta cantidad.' : draft.error}</p>`;
  }

  /* ------------------------------------------------------------------ *
   * Categorías
   * ------------------------------------------------------------------ */

  function renderCategoriesView() {
    const totals = E.monthTotals(state, ui.month);
    const breakdown = E.categoryBreakdown(state, ui.month);
    const byId = new Map(breakdown.rows.map((row) => [row.category.id, row]));
    const cards = state.categories.map(function (category) {
      const usage = E.categoryUsage(state, category.id);
      const row = byId.get(category.id);
      const monthCents = row ? row.cents : 0;
      const share = totals.expenseCents ? (monthCents / totals.expenseCents) * 100 : 0;
      return h`
        <article class="category-tile">
          <div class="category-tile-top">
            <span class="category-emoji" style="${catStyle(category)}">${category.emoji}</span>
            <div class="row-actions">
              <button class="icon-btn small" type="button" data-action="edit-category" data-id="${category.id}" aria-label="Editar ${category.name}" title="Editar">${icon('edit')}</button>
              <button class="icon-btn small danger-hover" type="button" data-action="delete-category" data-id="${category.id}" aria-label="Eliminar ${category.name}" title="Eliminar">${icon('trash')}</button>
            </div>
          </div>
          <h3>${category.name}</h3>
          <p class="category-tile-meta">${plural(usage.count, 'gasto definido', 'gastos definidos')} · ${money(monthCents)} este mes</p>
          <div class="category-meter"><span style="width:${Math.min(100, share)}%;background:${category.color}"></span></div>
          <span class="category-share">${percent(share)} del gasto del mes</span>
        </article>`;
    }).join('');
    safeMarkup.add(cards);

    return h`
      <div class="page-stack">
        ${pageHead(
          'Cada gasto tiene su lugar',
          'Categorías',
          'Agrupa tus gastos como tú los piensas. Puedes crear, renombrar, cambiar el color o eliminar una categoría.',
          h`<button class="btn btn-primary" type="button" data-action="add-category">${icon('plus')} Nueva categoría</button>`
        )}

        <section class="category-summary card">
          <div>
            <span class="eyebrow">Este mes</span>
            <strong>${money(totals.expenseCents)}</strong>
            <p>repartidos en ${plural(breakdown.rows.length, 'categoría activa', 'categorías activas')}</p>
          </div>
          <div class="category-summary-bars">
            ${breakdown.rows.length ? breakdown.rows.slice(0, 6).map(function (row) {
              return h`<span title="${row.category.name}: ${money(row.cents)}" style="width:${Math.max(2, row.percent)}%;background:${row.category.color}"></span>`;
            }) : h`<span style="width:100%;background:var(--line)"></span>`}
          </div>
          <a class="text-link" href="#/gastos">Ver gastos ${icon('arrow-up-right')}</a>
        </section>

        <section class="category-grid">
          ${cards}
          <button class="category-tile add-tile" type="button" data-action="add-category">
            <span class="add-tile-icon">${icon('plus')}</span>
            <strong>Nueva categoría</strong>
            <span>Comida, estudios, mascotas… lo que necesites.</span>
          </button>
        </section>

        <p class="page-note">${icon('info')} Si eliminas una categoría en uso, te pediremos a dónde mover sus gastos. No se pierde nada.</p>
      </div>`;
  }

  /* ------------------------------------------------------------------ *
   * Ajustes
   * ------------------------------------------------------------------ */

  function renderSettingsView() {
    const pending = E.pendingCloseMonths(state, E.currentMonthKey());
    const lastSaved = state.updatedAt ? new Date(state.updatedAt).toLocaleString('es-ES') : 'Ahora mismo';
    return h`
      <div class="page-stack settings-page">
        ${pageHead(
          'Tu espacio, tus reglas',
          'Ajustes',
          'Savia guarda todo en este navegador. Sin cuentas, sin servidores y sin compartir tus datos con nadie.',
          ''
        )}

        <section class="settings-grid">
          <article class="card settings-card">
            <div class="section-head">
              <div>
                <span class="eyebrow">Preferencias</span>
                <h2>Cierre de mes</h2>
              </div>
            </div>
            <div class="setting-row">
              <div class="setting-copy">
                <strong>Cerrar los meses automáticamente</strong>
                <span>Al abrir Savia, los meses pasados con movimientos se cerrarán y su sobrante pasará al ahorro. Tú decides cuándo activarlo.</span>
              </div>
              <button class="switch ${state.settings.autoClose ? 'is-on' : ''}" type="button" role="switch" aria-checked="${String(state.settings.autoClose)}" data-action="toggle-auto-close" aria-label="Cierre automático de meses"><span></span></button>
            </div>
            <div class="setting-note">
              ${icon('info')}
              <span>${state.settings.autoClose ? 'Activo. Se aplicará también al abrir la app.' : 'Desactivado. Puedes cerrar cada mes a mano desde Ahorro o el resumen.'}</span>
            </div>
            ${pending.length ? h`
              <div class="inline-action">
                <span>Tienes ${plural(pending.length, 'mes pendiente', 'meses pendientes')}.</span>
                <button class="btn btn-secondary btn-small" type="button" data-action="close-pending">Revisar cierres</button>
              </div>` : ''}
          </article>

          <article class="card settings-card">
            <div class="section-head">
              <div>
                <span class="eyebrow">Tus datos</span>
                <h2>Copia de seguridad</h2>
              </div>
            </div>
            <p class="settings-copy">Descarga un archivo con todos tus movimientos, categorías y cierres. Puedes importarlo en otro navegador o guardarlo por si acaso.</p>
            <div class="settings-actions">
              <button class="btn btn-secondary" type="button" data-action="export-data">${icon('download')} Exportar datos</button>
              <button class="btn btn-secondary" type="button" data-action="import-data">${icon('upload')} Importar datos</button>
              <input id="import-file" class="sr-only" type="file" accept="application/json,.json">
            </div>
            <div class="data-stats">
              <div><span>Gastos</span><strong>${state.expenses.length}</strong></div>
              <div><span>Ingresos</span><strong>${state.incomes.length}</strong></div>
              <div><span>Cierres</span><strong>${Object.keys(state.closings).length}</strong></div>
              <div><span>Último guardado</span><strong>${lastSaved}</strong></div>
            </div>
          </article>

          <article class="card settings-card">
            <div class="section-head">
              <div>
                <span class="eyebrow">Empezar de nuevo</span>
                <h2>Datos de ejemplo</h2>
              </div>
            </div>
            <p class="settings-copy">Carga un mes ficticio con nómina, alquiler, suscripciones, un pago a plazos y varios gastos puntuales. Es la forma más rápida de ver cómo funciona todo.</p>
            <div class="settings-actions">
              <button class="btn btn-secondary" type="button" data-action="load-demo">${icon('sparkles')} Cargar datos de ejemplo</button>
            </div>
            <p class="danger-note">Reemplazará lo que tengas ahora. Exporta antes si quieres conservarlo.</p>
          </article>

          <article class="card settings-card danger-card">
            <div class="section-head">
              <div>
                <span class="eyebrow">Zona delicada</span>
                <h2>Borrar todo</h2>
              </div>
            </div>
            <p class="settings-copy">Elimina movimientos, categorías, plan de ahorro y cierres de este navegador. No se puede deshacer.</p>
            <div class="settings-actions">
              <button class="btn btn-danger" type="button" data-action="reset-data">${icon('trash')} Borrar todos mis datos</button>
            </div>
          </article>
        </section>

        <section class="about-strip">
          <div>
            <span class="about-mark">${icon('leaf')}</span>
            <div><strong>Savia 1.0</strong><span>Finanzas personales con calma. Hecha para durar.</span></div>
          </div>
          <p>${icon('info')} Los datos viven en <code>localStorage</code> de este navegador. Si borras los datos del sitio, se pierden. Por eso existe la copia de seguridad.</p>
        </section>
      </div>`;
  }

  /* ------------------------------------------------------------------ *
   * Acciones globales
   * ------------------------------------------------------------------ */

  function handleDocumentClick(event) {
    const backdrop = event.target.closest('[data-modal-backdrop]');
    if (backdrop && event.target === backdrop) {
      closeModal();
      return;
    }

    if (!event.target.closest('#quick-add')) closeQuickMenu();

    const actionNode = event.target.closest('[data-action]');
    if (!actionNode) return;
    if (actionNode.disabled) return;

    const action = actionNode.getAttribute('data-action');
    const id = actionNode.getAttribute('data-id');
    const month = actionNode.getAttribute('data-month');
    const value = actionNode.getAttribute('data-value');

    switch (action) {
      case 'close-modal':
        closeModal();
        break;
      case 'prev-month':
        setMonth(E.shiftMonth(ui.month, -1));
        break;
      case 'next-month':
        setMonth(E.shiftMonth(ui.month, 1));
        break;
      case 'prev-year':
        setMonth(E.shiftMonth(ui.month, -12));
        break;
      case 'next-year':
        setMonth(E.shiftMonth(ui.month, 12));
        break;
      case 'jump-month':
        if (month) setMonth(month, { keepScroll: true });
        break;
      case 'open-period':
        openPeriodPicker();
        break;
      case 'toggle-add-menu':
        toggleQuickMenu();
        break;
      case 'add-expense':
        closeQuickMenu();
        openMovementForm('expense');
        break;
      case 'add-income':
        closeQuickMenu();
        openMovementForm('income');
        break;
      case 'add-category':
        closeQuickMenu();
        openCategoryForm();
        break;
      case 'edit-expense':
        openMovementForm('expense', id);
        break;
      case 'edit-income':
        openMovementForm('income', id);
        break;
      case 'delete-expense':
        requestDeleteMovement('expense', id);
        break;
      case 'delete-income':
        requestDeleteMovement('income', id);
        break;
      case 'edit-category':
        openCategoryForm(id);
        break;
      case 'delete-category':
        requestDeleteCategory(id);
        break;
      case 'filter-expense-type':
        ui.expenseFilter.type = value;
        renderAll({ scroll: false });
        break;
      case 'filter-income-type':
        ui.incomeFilter.type = value;
        renderAll({ scroll: false });
        break;
      case 'clear-expense-filters':
        ui.expenseFilter = { type: 'all', category: 'all', query: '' };
        renderAll({ scroll: false });
        break;
      case 'clear-income-filters':
        ui.incomeFilter = { type: 'all', query: '' };
        renderAll({ scroll: false });
        break;
      case 'close-month':
        openCloseMonth(month || ui.month);
        break;
      case 'reopen-month':
        openReopenMonth(month || ui.month);
        break;
      case 'close-pending':
        openBulkClose();
        break;
      case 'load-demo':
        requestDemo();
        break;
      case 'export-data':
        exportData();
        break;
      case 'import-data':
        triggerImport();
        break;
      case 'reset-data':
        requestReset();
        break;
      case 'toggle-auto-close':
        toggleAutoClose();
        break;
      default:
        break;
    }
  }

  function handleDocumentChange(event) {
    const target = event.target;
    if (!target) return;
    if (target.id === 'expense-category-filter') {
      ui.expenseFilter.category = target.value;
      refreshExpenseList();
    }
    if (target.id === 'import-file') handleImportFile(event);
  }

  function handleKeydown(event) {
    if (ui.activeModal) {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeModal();
        return;
      }
      if (event.key === 'Tab') trapModalFocus(event);
      return;
    }
    if (event.key === 'Escape') closeQuickMenu();
    const target = event.target;
    const typing = target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable);
    if (!typing && !event.metaKey && !event.ctrlKey && !event.altKey) {
      if (event.key === '[') setMonth(E.shiftMonth(ui.month, -1));
      if (event.key === ']') setMonth(E.shiftMonth(ui.month, 1));
    }
  }

  function toggleQuickMenu() {
    const menu = $('#quick-menu');
    const button = $('[data-action="toggle-add-menu"]');
    if (!menu || !button) return;
    const willOpen = menu.hidden;
    menu.hidden = !willOpen;
    button.setAttribute('aria-expanded', String(willOpen));
    button.classList.toggle('is-open', willOpen);
  }

  function closeQuickMenu() {
    const menu = $('#quick-menu');
    const button = $('[data-action="toggle-add-menu"]');
    if (!menu || menu.hidden) return;
    menu.hidden = true;
    if (button) {
      button.setAttribute('aria-expanded', 'false');
      button.classList.remove('is-open');
    }
  }

  function toast(message, options) {
    const opts = options || {};
    const stack = $('#toast-stack');
    if (!stack) return;
    const node = document.createElement('div');
    node.className = `toast toast-${opts.tone || 'success'}`;
    node.setAttribute('role', 'status');
    const iconName = opts.tone === 'error' ? 'alert' : (opts.tone === 'info' ? 'info' : 'check');
    const iconWrap = document.createElement('span');
    iconWrap.className = 'toast-icon';
    iconWrap.innerHTML = `<svg aria-hidden="true"><use href="#i-${iconName}"></use></svg>`;
    const text = document.createElement('span');
    text.className = 'toast-text';
    text.textContent = message;
    node.appendChild(iconWrap);
    node.appendChild(text);
    if (opts.action && typeof opts.action.onClick === 'function') {
      const actionButton = document.createElement('button');
      actionButton.type = 'button';
      actionButton.className = 'toast-action';
      actionButton.textContent = opts.action.label || 'Deshacer';
      actionButton.addEventListener('click', function () {
        removeToast(node);
        opts.action.onClick();
      });
      node.appendChild(actionButton);
    }
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'toast-close';
    close.setAttribute('aria-label', 'Cerrar aviso');
    close.innerHTML = `<svg aria-hidden="true"><use href="#i-close"></use></svg>`;
    close.addEventListener('click', function () { removeToast(node); });
    node.appendChild(close);
    stack.appendChild(node);
    while (stack.children.length > 3) removeToast(stack.firstElementChild, true);
    requestAnimationFrame(function () { node.classList.add('is-visible'); });
    const timeout = opts.duration || 4500;
    node.__timeout = setTimeout(function () { removeToast(node); }, timeout);
  }

  function removeToast(node, immediate) {
    if (!node) return;
    clearTimeout(node.__timeout);
    if (immediate) {
      node.remove();
      return;
    }
    node.classList.remove('is-visible');
    setTimeout(function () { node.remove(); }, 220);
  }

  /* ------------------------------------------------------------------ *
   * Modales
   * ------------------------------------------------------------------ */

  function openModal(config) {
    closeModal({ restoreFocus: false });
    ui.previousFocus = document.activeElement;
    const root = $('#modal-root');
    if (!root) return null;
    const footer = config.footer ? h`<div class="modal-footer">${config.footer}</div>` : '';
    const inner = config.formId
      ? h`<form id="${config.formId}" class="modal-form" novalidate>
          <div class="modal-body">${raw(config.body || '')}</div>
          ${footer}
        </form>`
      : h`<div class="modal-body">${raw(config.body || '')}</div>${footer}`;

    root.innerHTML = h`
      <div class="modal-backdrop" data-modal-backdrop>
        <section class="modal ${config.size || ''}" role="dialog" aria-modal="true" aria-labelledby="modal-title">
          <header class="modal-head">
            <div>
              <p class="eyebrow">${config.eyebrow || 'Savia'}</p>
              <h2 id="modal-title">${config.title}</h2>
              ${config.subtitle ? h`<p class="modal-subtitle">${config.subtitle}</p>` : ''}
            </div>
            <button class="icon-btn modal-close" type="button" data-action="close-modal" aria-label="Cerrar">${icon('close')}</button>
          </header>
          ${raw(inner)}
        </section>
      </div>`;

    document.body.classList.add('modal-open');
    const panel = $('.modal', root);
    ui.activeModal = { panel };
    requestAnimationFrame(function () {
      const backdrop = $('.modal-backdrop', root);
      if (backdrop) backdrop.classList.add('is-open');
    });
    setTimeout(function () {
      const focusTarget = $('[data-autofocus]', panel)
        || $('input:not([type="hidden"]), select, textarea', panel)
        || $('button:not([disabled])', panel);
      if (focusTarget) focusTarget.focus();
    }, 50);
    if (typeof config.onMount === 'function') config.onMount(panel);
    return panel;
  }

  function closeModal(options) {
    const opts = options || {};
    const root = $('#modal-root');
    if (!root) return;
    root.innerHTML = '';
    document.body.classList.remove('modal-open');
    ui.activeModal = null;
    if (opts.restoreFocus !== false && ui.previousFocus && document.contains(ui.previousFocus)) {
      try { ui.previousFocus.focus({ preventScroll: true }); } catch (error) { /* sin foco */ }
    }
    ui.previousFocus = null;
  }

  function trapModalFocus(event) {
    const panel = ui.activeModal && ui.activeModal.panel;
    if (!panel) return;
    const focusable = $$('button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', panel)
      .filter(function (element) { return element.offsetWidth > 0 || element.offsetHeight > 0; });
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  function confirmDialog(config) {
    openModal({
      eyebrow: config.eyebrow || 'Confirmar',
      title: config.title,
      subtitle: config.subtitle,
      size: config.size || 'modal-small',
      body: config.body,
      footer: h`
        <div class="footer-left"></div>
        <div class="footer-right">
          <button class="btn btn-secondary" type="button" data-action="close-modal">Cancelar</button>
          <button class="btn ${config.tone === 'danger' ? 'btn-danger' : 'btn-primary'}" type="button" id="modal-confirm">${config.confirmLabel || 'Confirmar'}</button>
        </div>`,
      onMount: function (panel) {
        const confirm = $('#modal-confirm', panel);
        if (confirm) {
          confirm.addEventListener('click', function () {
            closeModal({ restoreFocus: false });
            config.onConfirm();
          });
          confirm.focus();
        }
      }
    });
  }

  function setFormError(panel, message, fieldName) {
    const error = $('.form-error', panel);
    if (error) {
      error.hidden = false;
      error.textContent = message;
    }
    if (fieldName) {
      const field = $(`[name="${fieldName}"]`, panel);
      if (field) {
        field.classList.add('is-invalid');
        field.focus();
      }
    }
  }

  function clearFormError(panel) {
    const error = $('.form-error', panel);
    if (error) {
      error.hidden = true;
      error.textContent = '';
    }
    $$('.is-invalid', panel).forEach(function (node) { node.classList.remove('is-invalid'); });
  }

  /* ------------------------------------------------------------------ *
   * Formulario de movimientos
   * ------------------------------------------------------------------ */

  function defaultDayForMonth(monthKey) {
    if (monthKey === E.currentMonthKey()) return new Date().getDate();
    return 1;
  }

  function defaultDateForMonth(monthKey) {
    const day = monthKey === E.currentMonthKey() ? new Date().getDate() : 15;
    const safeDay = Math.min(day, E.daysInMonth(monthKey));
    return `${monthKey}-${String(safeDay).padStart(2, '0')}`;
  }

  function openMovementForm(kind, id) {
    const isExpense = kind === 'expense';
    const collection = isExpense ? state.expenses : state.incomes;
    const existing = id ? collection.find(function (entry) { return entry.id === id; }) : null;
    const type = existing ? existing.type : 'monthly';
    const startMonth = existing ? existing.startMonth : ui.month;
    const endMonth = existing && existing.endMonth ? existing.endMonth : '';
    const day = existing ? existing.day : defaultDayForMonth(ui.month);
    const date = existing && existing.date ? existing.date : defaultDateForMonth(ui.month);
    const categoryId = existing && existing.categoryId ? existing.categoryId : (state.categories[0] && state.categories[0].id);
    const amountValue = existing ? E.amountToInput(existing.amountCents) : '';
    const nameValue = existing ? existing.name : '';
    const notesValue = existing ? existing.notes || '' : '';
    const duration = endMonth ? 'finite' : 'indefinite';
    const labels = isExpense
      ? { title: 'gasto', name: 'Nombre del gasto', placeholder: 'Ej. Alquiler, Amazon Prime, cena…' }
      : { title: 'ingreso', name: 'Fuente del ingreso', placeholder: 'Ej. Nómina, clases particulares, extra…' };
    const categoryField = isExpense ? h`
      <label class="field field-category">
        <span>Categoría</span>
        <select name="categoryId" id="movement-category">
          ${state.categories.map(function (category) {
            return h`<option value="${category.id}" ${category.id === categoryId ? 'selected' : ''}>${category.emoji} ${category.name}</option>`;
          })}
        </select>
      </label>` : '';

    const body = h`
      <div class="form-grid two">
        <label class="field field-wide">
          <span>${labels.name}</span>
          <input type="text" name="name" value="${nameValue}" placeholder="${labels.placeholder}" maxlength="90" autocomplete="off" data-autofocus>
        </label>
        <label class="field">
          <span>Importe</span>
          <div class="money-field">
            <input type="text" name="amount" inputmode="decimal" value="${amountValue}" placeholder="0,00" autocomplete="off">
            <span>€</span>
          </div>
        </label>
        ${categoryField}
      </div>

      <fieldset class="form-section">
        <legend>¿Cuándo ocurre?</legend>
        <div class="type-cards">
          <label class="type-card ${type === 'monthly' ? 'is-active' : ''}">
            <input type="radio" name="movement-type" value="monthly" ${type === 'monthly' ? 'checked' : ''}>
            <span class="type-card-icon">${icon('repeat')}</span>
            <span class="type-card-copy"><strong>Cada mes</strong><small>Se repite hasta que lo canceles o llegue su fecha de fin.</small></span>
          </label>
          <label class="type-card ${type === 'oneoff' ? 'is-active' : ''}">
            <input type="radio" name="movement-type" value="oneoff" ${type === 'oneoff' ? 'checked' : ''}>
            <span class="type-card-icon">${icon('calendar')}</span>
            <span class="type-card-copy"><strong>Puntual</strong><small>Ocurre una sola vez, en una fecha concreta.</small></span>
          </label>
        </div>
      </fieldset>

      <div data-movement-fields="monthly" ${type === 'oneoff' ? 'hidden' : ''}>
        <div class="form-grid two">
          <label class="field">
            <span>Empieza en</span>
            <input type="month" name="startMonth" value="${startMonth}">
          </label>
          <label class="field">
            <span>Duración</span>
            <select name="duration">
              <option value="indefinite" ${duration === 'indefinite' ? 'selected' : ''}>Indefinido</option>
              <option value="finite" ${duration === 'finite' ? 'selected' : ''}>Hasta una fecha</option>
            </select>
          </label>
        </div>
        <div class="end-fields" data-end-fields ${duration === 'finite' && type === 'monthly' ? '' : 'hidden'}>
          <label class="field">
            <span>Termina en</span>
            <input type="month" name="endMonth" value="${endMonth}">
          </label>
          <div class="preset-row" aria-label="Duraciones rápidas">
            <button class="chip" type="button" data-preset="3">3 meses</button>
            <button class="chip" type="button" data-preset="6">6 meses</button>
            <button class="chip" type="button" data-preset="12">1 año</button>
            <button class="chip" type="button" data-preset="december">Hasta diciembre</button>
          </div>
        </div>
        <label class="field field-day">
          <span>${isExpense ? 'Día del mes' : 'Día de cobro'}</span>
          <input type="number" name="day" min="1" max="31" value="${day}">
          <small>Si el mes es más corto, se usará el último día.</small>
        </label>
      </div>

      <div data-movement-fields="oneoff" ${type === 'monthly' ? 'hidden' : ''}>
        <label class="field">
          <span>Fecha</span>
          <input type="date" name="date" value="${date}">
        </label>
      </div>

      <label class="field">
        <span>Notas <em>opcional</em></span>
        <textarea name="notes" rows="2" maxlength="500" placeholder="Algo que quieras recordar de este movimiento…">${notesValue}</textarea>
      </label>

      <div class="form-preview" id="movement-preview"></div>
      ${state.closings[ui.month] ? h`<p class="form-hint">${icon('info')} Este mes ya está cerrado. Si el movimiento lo afecta, reabre el mes para recalcular el cierre.</p>` : ''}
      <p class="form-error" hidden></p>`;

    const footer = h`
      <div class="footer-left">
        ${existing ? h`<button class="btn btn-ghost btn-danger-text" type="button" id="delete-movement">${icon('trash')} Eliminar ${labels.title}</button>` : ''}
      </div>
      <div class="footer-right">
        <button class="btn btn-secondary" type="button" data-action="close-modal">Cancelar</button>
        <button class="btn btn-primary" type="submit">${existing ? 'Guardar cambios' : `Añadir ${labels.title}`}</button>
      </div>`;

    openModal({
      eyebrow: existing ? 'Editar movimiento' : 'Nuevo movimiento',
      title: existing ? `Editar ${labels.title}` : `Añadir ${labels.title}`,
      subtitle: isExpense ? 'Los gastos fijos se repiten solos, sin que tengas que volver a escribirlos.' : 'Los ingresos fijos se repiten; los extras se registran una sola vez.',
      formId: 'movement-form',
      body,
      footer,
      size: 'modal-medium',
      onMount: function (panel) {
        const form = $('#movement-form', panel);
        const typeRadios = $$('input[name="movement-type"]', form);
        const durationSelect = $('select[name="duration"]', form);
        const endInput = $('input[name="endMonth"]', form);
        const startInput = $('input[name="startMonth"]', form);
        const preview = $('#movement-preview', panel);

        const updateType = function () {
          const selected = ($('input[name="movement-type"]:checked', form) || {}).value || 'monthly';
          $$('[data-movement-fields]', form).forEach(function (field) {
            field.hidden = field.getAttribute('data-movement-fields') !== selected;
          });
          $$('.type-card', form).forEach(function (card) {
            const input = $('input', card);
            card.classList.toggle('is-active', input && input.checked);
          });
          const endFields = $('[data-end-fields]', form);
          if (endFields) endFields.hidden = !(selected === 'monthly' && durationSelect && durationSelect.value === 'finite');
          updatePreview();
        };

        const updatePreview = function () {
          const selected = ($('input[name="movement-type"]:checked', form) || {}).value || 'monthly';
          const amount = E.parseAmountToCents($('input[name="amount"]', form).value);
          const start = startInput.value || ui.month;
          const end = endInput && endInput.value;
          let when;
          if (selected === 'monthly') {
            if (durationSelect.value === 'finite' && end) {
              const count = monthsBetween(start, end);
              when = count > 0
                ? `Se repetirá de ${E.monthLabel(start, 'short')} a ${E.monthLabel(end, 'short')} (${count} ${count === 1 ? 'mes' : 'meses'}).`
                : 'La fecha de fin debe ser posterior al inicio.';
            } else if (durationSelect.value === 'finite') {
              when = 'Elige el mes en el que termina.';
            } else {
              when = `Se repetirá todos los meses desde ${E.monthLabel(start, 'short')}, sin fecha de fin.`;
            }
          } else {
            const dateValue = $('input[name="date"]', form).value;
            when = dateValue ? `Se añadirá una sola vez el ${E.formatDate(dateValue, 'long')}.` : 'Elige una fecha concreta.';
          }
          const amountText = amount && amount > 0 ? ` Añadiremos ${money(amount, 2)} al presupuesto.` : '';
          preview.innerHTML = h`<span class="preview-icon">${icon(selected === 'monthly' ? 'repeat' : 'calendar')}</span><span>${when}${amountText}</span>`;
          $('.form-error', panel).hidden = true;
        };

        typeRadios.forEach(function (radio) { radio.addEventListener('change', updateType); });
        durationSelect.addEventListener('change', updateType);
        form.addEventListener('input', function () {
          clearFormError(panel);
          updatePreview();
        });
        form.addEventListener('change', function (event) {
          if (event.target.name === 'startMonth' && endInput && endInput.value && endInput.value < event.target.value) {
            endInput.value = event.target.value;
          }
          updatePreview();
        });

        $$('[data-preset]', panel).forEach(function (button) {
          button.addEventListener('click', function () {
            const start = startInput.value || ui.month;
            const preset = button.getAttribute('data-preset');
            if (preset === 'december') {
              endInput.value = `${start.slice(0, 4)}-12`;
            } else {
              endInput.value = E.shiftMonth(start, Number(preset) - 1);
            }
            durationSelect.value = 'finite';
            updateType();
            endInput.focus();
          });
        });

        const deleteButton = $('#delete-movement', panel);
        if (deleteButton) {
          deleteButton.addEventListener('click', function () {
            closeModal({ restoreFocus: false });
            requestDeleteMovement(kind, existing.id);
          });
        }

        form.addEventListener('submit', function (event) {
          event.preventDefault();
          clearFormError(panel);
          const selected = ($('input[name="movement-type"]:checked', form) || {}).value || 'monthly';
          const name = $('input[name="name"]', form).value.trim();
          const amountCents = E.parseAmountToCents($('input[name="amount"]', form).value);
          if (!name) {
            setFormError(panel, 'Ponle un nombre para reconocerlo.', 'name');
            return;
          }
          if (amountCents == null || amountCents <= 0) {
            setFormError(panel, 'El importe debe ser mayor que cero. Usa una coma para los decimales.', 'amount');
            return;
          }
          let nextStart = startInput.value;
          let nextEnd = null;
          let nextDay = clampInteger($('input[name="day"]', form).value || 1, 1, 31);
          let nextDate = '';
          if (selected === 'monthly') {
            if (!E.isValidMonth(nextStart)) {
              setFormError(panel, 'Elige un mes de inicio válido.', 'startMonth');
              return;
            }
            if (durationSelect.value === 'finite') {
              nextEnd = endInput.value;
              if (!E.isValidMonth(nextEnd)) {
                setFormError(panel, 'Elige el mes en el que termina.', 'endMonth');
                return;
              }
              if (nextEnd < nextStart) {
                setFormError(panel, 'La fecha de fin no puede ser anterior al inicio.', 'endMonth');
                return;
              }
            }
            nextDate = `${nextStart}-${String(Math.min(nextDay, E.daysInMonth(nextStart))).padStart(2, '0')}`;
          } else {
            nextDate = $('input[name="date"]', form).value;
            if (!E.isValidDate(nextDate)) {
              setFormError(panel, 'Elige una fecha válida para el movimiento puntual.', 'date');
              return;
            }
            nextStart = nextDate.slice(0, 7);
            nextEnd = null;
            nextDay = Number(nextDate.slice(8, 10));
          }
          const payload = {
            name: name.slice(0, 90),
            amountCents: amountCents,
            type: selected,
            startMonth: nextStart,
            endMonth: nextEnd,
            day: nextDay,
            date: nextDate,
            notes: $('textarea[name="notes"]', form).value.trim().slice(0, 500),
            createdAt: existing ? existing.createdAt : new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };
          if (isExpense) {
            payload.categoryId = $('select[name="categoryId"]', form).value;
          }
          if (existing) {
            Object.assign(existing, payload);
          } else {
            payload.id = E.makeId(isExpense ? 'exp' : 'inc');
            collection.push(payload);
          }
          saveState();
          closeModal({ restoreFocus: false });
          renderAll({ scroll: false });
          toast(existing ? `${capitalize(labels.title)} actualizado.` : `${capitalize(labels.title)} añadido.`);
        });

        updateType();
      }
    });
  }

  function monthsBetween(startMonth, endMonth) {
    if (!E.isValidMonth(startMonth) || !E.isValidMonth(endMonth)) return 0;
    const start = E.parseMonth(startMonth);
    const end = E.parseMonth(endMonth);
    return (end.year - start.year) * 12 + (end.month - start.month) + 1;
  }

  /* ------------------------------------------------------------------ *
   * Categorías: formulario y borrado
   * ------------------------------------------------------------------ */

  function openCategoryForm(id) {
    const existing = id ? state.categories.find(function (category) { return category.id === id; }) : null;
    let emoji = existing ? existing.emoji : '🌿';
    let color = existing ? existing.color : E.COLOR_PALETTE[0];

    const body = h`
      <div class="category-form-preview">
        <span class="category-emoji big" id="category-preview-emoji" style="background:${color}1f;color:${color}">${emoji}</span>
        <div><span class="eyebrow">Así se verá</span><strong id="category-preview-name">${existing ? existing.name : 'Nueva categoría'}</strong></div>
      </div>
      <label class="field">
        <span>Nombre</span>
        <input type="text" name="category-name" value="${existing ? existing.name : ''}" maxlength="30" placeholder="Ej. Mascotas" autocomplete="off" data-autofocus>
      </label>
      <div class="form-section">
        <span class="field-label">Elige un icono</span>
        <div class="emoji-grid" role="group" aria-label="Icono de la categoría">
          ${CATEGORY_EMOJIS.map(function (item) {
            return h`<button class="emoji-choice ${item === emoji ? 'is-selected' : ''}" type="button" data-emoji="${item}" aria-label="Icono ${item}">${item}</button>`;
          })}
        </div>
      </div>
      <div class="form-section">
        <span class="field-label">Elige un color</span>
        <div class="color-grid" role="group" aria-label="Color de la categoría">
          ${E.COLOR_PALETTE.map(function (item) {
            return h`<button class="color-choice ${item.toLowerCase() === color.toLowerCase() ? 'is-selected' : ''}" type="button" data-color="${item}" style="background:${item}" aria-label="Color ${item}">${item.toLowerCase() === color.toLowerCase() ? icon('check') : ''}</button>`;
          })}
        </div>
      </div>
      <p class="form-error" hidden></p>`;

    const footer = h`
      <div class="footer-left">
        ${existing ? h`<button class="btn btn-ghost btn-danger-text" type="button" id="delete-category">${icon('trash')} Eliminar categoría</button>` : ''}
      </div>
      <div class="footer-right">
        <button class="btn btn-secondary" type="button" data-action="close-modal">Cancelar</button>
        <button class="btn btn-primary" type="submit">${existing ? 'Guardar cambios' : 'Crear categoría'}</button>
      </div>`;

    openModal({
      eyebrow: existing ? 'Editar categoría' : 'Nueva categoría',
      title: existing ? 'Editar categoría' : 'Crear una categoría',
      subtitle: 'Las categorías agrupan tus gastos. Puedes cambiarlas cuando quieras.',
      formId: 'category-form',
      body,
      footer,
      size: 'modal-medium',
      onMount: function (panel) {
        const form = $('#category-form', panel);
        const nameInput = $('input[name="category-name"]', form);
        const previewEmoji = $('#category-preview-emoji', panel);
        const previewName = $('#category-preview-name', panel);

        const updatePreview = function () {
          previewEmoji.textContent = emoji;
          previewEmoji.style.background = `${color}1f`;
          previewEmoji.style.color = color;
          previewName.textContent = nameInput.value.trim() || 'Nueva categoría';
        };

        $$('[data-emoji]', panel).forEach(function (button) {
          button.addEventListener('click', function () {
            emoji = button.getAttribute('data-emoji');
            $$('[data-emoji]', panel).forEach(function (node) { node.classList.toggle('is-selected', node === button); });
            updatePreview();
          });
        });
        $$('[data-color]', panel).forEach(function (button) {
          button.addEventListener('click', function () {
            color = button.getAttribute('data-color');
            $$('[data-color]', panel).forEach(function (node) {
              node.classList.toggle('is-selected', node === button);
              node.innerHTML = node === button ? '<svg aria-hidden="true"><use href="#i-check"></use></svg>' : '';
            });
            updatePreview();
          });
        });
        nameInput.addEventListener('input', function () {
          clearFormError(panel);
          updatePreview();
        });
        const deleteButton = $('#delete-category', panel);
        if (deleteButton) {
          deleteButton.addEventListener('click', function () {
            closeModal({ restoreFocus: false });
            requestDeleteCategory(existing.id);
          });
        }
        form.addEventListener('submit', function (event) {
          event.preventDefault();
          clearFormError(panel);
          const name = nameInput.value.trim();
          if (!name) {
            setFormError(panel, 'Ponle un nombre a la categoría.', 'category-name');
            return;
          }
          const duplicate = state.categories.some(function (category) {
            return category.id !== (existing && existing.id) && category.name.toLocaleLowerCase('es') === name.toLocaleLowerCase('es');
          });
          if (duplicate) {
            setFormError(panel, 'Ya existe una categoría con ese nombre.', 'category-name');
            return;
          }
          if (existing) {
            existing.name = name;
            existing.emoji = emoji;
            existing.color = color;
          } else {
            state.categories.push({
              id: E.makeId('cat'),
              name,
              emoji,
              color
            });
          }
          saveState();
          closeModal({ restoreFocus: false });
          renderAll({ scroll: false });
          toast(existing ? 'Categoría actualizada.' : 'Categoría creada.');
        });
      }
    });
  }

  function requestDeleteCategory(id) {
    const category = state.categories.find(function (entry) { return entry.id === id; });
    if (!category) return;
    if (state.categories.length <= 1) {
      toast('Necesitas al menos una categoría para poder organizar tus gastos.', { tone: 'info' });
      return;
    }
    const usage = E.categoryUsage(state, id);
    if (!usage.count) {
      confirmDialog({
        eyebrow: 'Eliminar categoría',
        title: `¿Eliminar “${category.name}”?`,
        body: h`<p class="confirm-copy">No hay gastos usando esta categoría, así que puedes eliminarla sin más.</p>`,
        confirmLabel: 'Eliminar categoría',
        tone: 'danger',
        onConfirm: function () {
          state.categories = state.categories.filter(function (entry) { return entry.id !== id; });
          saveState();
          renderAll({ scroll: false });
          toast('Categoría eliminada.');
        }
      });
      return;
    }

    const alternatives = state.categories.filter(function (entry) { return entry.id !== id; });
    openModal({
      eyebrow: 'Eliminar categoría',
      title: `Mover los gastos de “${category.name}”`,
      subtitle: 'Esta categoría está en uso. Elige dónde quieres agrupar sus gastos antes de eliminarla.',
      size: 'modal-small',
      body: h`
        <p class="confirm-copy">Hay ${plural(usage.count, 'gasto definido', 'gastos definidos')} en esta categoría. No se borrará ningún gasto: solo cambiarán de grupo.</p>
        <label class="field">
          <span>Mover a</span>
          <select id="reassign-category">
            ${alternatives.map(function (entry) {
              return h`<option value="${entry.id}" ${entry.id === 'otros' ? 'selected' : ''}>${entry.emoji} ${entry.name}</option>`;
            })}
          </select>
        </label>`,
      footer: h`
        <div class="footer-left"></div>
        <div class="footer-right">
          <button class="btn btn-secondary" type="button" data-action="close-modal">Cancelar</button>
          <button class="btn btn-danger" type="button" id="confirm-delete-category">Mover y eliminar</button>
        </div>`,
      onMount: function (panel) {
        $('#confirm-delete-category', panel).addEventListener('click', function () {
          const select = $('#reassign-category', panel);
          const target = select.value;
          state.expenses.forEach(function (expense) {
            if (expense.categoryId === id) expense.categoryId = target;
          });
          state.categories = state.categories.filter(function (entry) { return entry.id !== id; });
          saveState();
          closeModal({ restoreFocus: false });
          renderAll({ scroll: false });
          toast(`${plural(usage.count, 'gasto movido', 'gastos movidos')} y categoría eliminada.`);
        });
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * Selector de periodo
   * ------------------------------------------------------------------ */

  function openPeriodPicker() {
    let year = Number(ui.month.slice(0, 4));

    const gridMarkup = function () {
      return h`
        <div class="period-year-head">
          <button class="icon-btn" type="button" data-picker-year="-1" aria-label="Año anterior">${icon('chevron-left')}</button>
          <strong>${year}</strong>
          <button class="icon-btn" type="button" data-picker-year="1" aria-label="Año siguiente">${icon('chevron-right')}</button>
        </div>
        <div class="period-month-grid">
          ${Array.from({ length: 12 }, function (_, index) {
            const monthKey = `${year}-${String(index + 1).padStart(2, '0')}`;
            const selected = monthKey === ui.month;
            const current = monthKey === E.currentMonthKey();
            return h`
              <button class="period-month ${selected ? 'is-selected' : ''} ${current ? 'is-current' : ''}" type="button" data-picker-month="${monthKey}">
                <span>${capitalize(E.monthName(monthKey, 'long'))}</span>
                ${current ? h`<small>Hoy</small>` : ''}
              </button>`;
          })}
        </div>`;
    };

    openModal({
      eyebrow: 'Periodo',
      title: '¿Qué mes quieres mirar?',
      subtitle: 'Puedes planificar meses futuros y revisar los pasados.',
      size: 'modal-small',
      body: h`<div id="period-picker-content">${raw(gridMarkup())}</div>`,
      footer: h`
        <div class="footer-left">
          <button class="btn btn-ghost" type="button" id="go-current-month">Ir al mes actual</button>
        </div>
        <div class="footer-right">
          <button class="btn btn-secondary" type="button" data-action="close-modal">Cerrar</button>
        </div>`,
      onMount: function (panel) {
        const bind = function () {
          $$('[data-picker-year]', panel).forEach(function (button) {
            button.addEventListener('click', function () {
              year += Number(button.getAttribute('data-picker-year'));
              $('#period-picker-content', panel).innerHTML = gridMarkup();
              bind();
            });
          });
          $$('[data-picker-month]', panel).forEach(function (button) {
            button.addEventListener('click', function () {
              const monthKey = button.getAttribute('data-picker-month');
              closeModal({ restoreFocus: false });
              setMonth(monthKey);
            });
          });
        };
        bind();
        $('#go-current-month', panel).addEventListener('click', function () {
          closeModal({ restoreFocus: false });
          setMonth(E.currentMonthKey());
        });
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * Cierres de mes
   * ------------------------------------------------------------------ */

  function openCloseMonth(monthKey) {
    if (state.closings[monthKey]) {
      toast('Ese mes ya está cerrado.', { tone: 'info' });
      return;
    }
    const preview = E.closingPreview(state, monthKey);
    if (!preview.hasActivity) {
      toast('Ese mes no tiene movimientos. Añade algo antes de cerrarlo.', { tone: 'info' });
      return;
    }
    const deficit = preview.deficitCents > 0;
    const negativeLeftover = preview.leftoverCents < 0 && !deficit;
    const body = h`
      <div class="close-hero">
        <span class="eyebrow">Aportación al ahorro</span>
        <strong class="${preview.contributionCents > 0 ? '' : 'muted-strong'}">${preview.contributionCents > 0 ? '+' : ''}${money(preview.contributionCents)}</strong>
        <p>${E.monthLabel(monthKey)} · con los movimientos registrados hasta ahora</p>
      </div>
      <dl class="summary-list">
        <div><dt>Ingresos</dt><dd>${money(preview.incomeCents)}</dd></div>
        <div><dt>Gastos</dt><dd>−${money(preview.expenseCents)}</dd></div>
        <div><dt>Ahorro planificado</dt><dd>${money(preview.plannedCents)}</dd></div>
        <div><dt>Sobrante del plan</dt><dd class="${preview.leftoverCents < 0 ? 'negative' : ''}">${preview.leftoverCents < 0 ? '−' : ''}${money(Math.abs(preview.leftoverCents))}</dd></div>
        <div class="summary-total"><dt>Aportación real</dt><dd>${money(preview.contributionCents)}</dd></div>
      </dl>
      ${deficit ? h`
        <div class="callout callout-warning">${icon('alert')}<p><strong>Los gastos superan los ingresos.</strong> El mes se cerrará sin aportar ahorro. Revisa los movimientos si crees que falta algo.</p></div>` : ''}
      ${negativeLeftover && !deficit ? h`
        <div class="callout callout-warning">${icon('alert')}<p><strong>Te has pasado del plan de gasto.</strong> La aportación baja a lo que de verdad ha sobrado. Así el colchón no cuenta dinero que ya no está.</p></div>` : ''}
      <p class="modal-note">${icon('info')} El cierre guarda una foto del mes. Si después cambias un movimiento, reábrelo para recalcularlo.</p>`;

    openModal({
      eyebrow: 'Cierre de mes',
      title: `Cerrar ${monthPhrase(monthKey)}`,
      subtitle: 'Lo que sobre se sumará a tu colchón. Nada se pierde.',
      size: 'modal-small',
      body,
      footer: h`
        <div class="footer-left"></div>
        <div class="footer-right">
          <button class="btn btn-secondary" type="button" data-action="close-modal">Cancelar</button>
          <button class="btn btn-primary" type="button" id="confirm-close-month">Cerrar mes</button>
        </div>`,
      onMount: function (panel) {
        $('#confirm-close-month', panel).addEventListener('click', function () {
          const entry = E.closeMonth(state, monthKey);
          saveState();
          closeModal({ restoreFocus: false });
          renderAll({ scroll: false });
          toast(`${E.monthLabel(monthKey)} cerrado. ${entry.contributionCents > 0 ? `+${money(entry.contributionCents)} a tu ahorro.` : 'Sin aportación este mes.'}`);
        });
      }
    });
  }

  function openReopenMonth(monthKey) {
    const closing = state.closings[monthKey];
    if (!closing) {
      toast('Ese mes no está cerrado.', { tone: 'info' });
      return;
    }
    confirmDialog({
      eyebrow: 'Reabrir mes',
      title: `¿Reabrir ${monthPhrase(monthKey)}?`,
      body: h`
        <p class="confirm-copy">La aportación de <strong>${money(closing.contributionCents)}</strong> dejará de contar en tu colchón hasta que vuelvas a cerrar el mes.</p>
        <p class="modal-note">${icon('info')} Tus movimientos no cambian. Solo se retira la foto del cierre.</p>`,
      confirmLabel: 'Reabrir mes',
      tone: 'danger',
      onConfirm: function () {
        delete state.closings[monthKey];
        saveState();
        renderAll({ scroll: false });
        toast(`${E.monthLabel(monthKey)} reabierto. Puedes ajustar y volver a cerrarlo.`);
      }
    });
  }

  function openBulkClose() {
    const pending = E.pendingCloseMonths(state, E.currentMonthKey());
    if (!pending.length) {
      toast('No hay meses pendientes de cerrar.', { tone: 'info' });
      return;
    }
    const previews = pending.map(function (monthKey) {
      return { month: monthKey, preview: E.closingPreview(state, monthKey) };
    });
    const total = previews.reduce(function (sum, entry) { return sum + entry.preview.contributionCents; }, 0);
    const rows = previews.map(function (entry) {
      return h`<div class="bulk-row"><span>${E.monthLabel(entry.month)}</span><strong>${entry.preview.contributionCents > 0 ? '+' : ''}${money(entry.preview.contributionCents)}</strong></div>`;
    }).join('');
    openModal({
      eyebrow: 'Cierres pendientes',
      title: `Cerrar ${pending.length === 1 ? 'un mes' : `${pending.length} meses`}`,
      subtitle: 'Se guardará una foto de cada mes con los datos actuales.',
      size: 'modal-small',
      body: h`
        <div class="bulk-total"><span>Se añadirá a tu ahorro</span><strong>${money(total)}</strong></div>
        <div class="bulk-list">${raw(rows)}</div>
        <p class="modal-note">${icon('info')} Si algún mes está incompleto, ciérralo más tarde desde la tabla de Ahorro.</p>`,
      footer: h`
        <div class="footer-left"></div>
        <div class="footer-right">
          <button class="btn btn-secondary" type="button" data-action="close-modal">Cancelar</button>
          <button class="btn btn-primary" type="button" id="confirm-bulk-close">Cerrar ${pending.length === 1 ? 'mes' : 'meses'}</button>
        </div>`,
      onMount: function (panel) {
        $('#confirm-bulk-close', panel).addEventListener('click', function () {
          let added = 0;
          pending.forEach(function (monthKey) {
            const entry = E.closeMonth(state, monthKey);
            added += entry.contributionCents;
          });
          saveState();
          closeModal({ restoreFocus: false });
          renderAll({ scroll: false });
          toast(`${plural(pending.length, 'mes cerrado', 'meses cerrados')}. +${money(added)} a tu ahorro.`);
        });
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * Borrado de movimientos
   * ------------------------------------------------------------------ */

  function requestDeleteMovement(kind, id) {
    const collection = kind === 'expense' ? state.expenses : state.incomes;
    const item = collection.find(function (entry) { return entry.id === id; });
    if (!item) return;
    const label = kind === 'expense' ? 'gasto' : 'ingreso';
    const hasClosed = Object.keys(state.closings).length > 0;
    confirmDialog({
      eyebrow: `Eliminar ${label}`,
      title: `¿Eliminar “${item.name}”?`,
      body: h`
        <p class="confirm-copy">Se eliminará de todos los meses en los que esté activo. Esta acción no se puede deshacer.</p>
        <div class="confirm-item">
          <span class="mini-glyph ${kind === 'income' ? 'income' : ''}" style="${kind === 'expense' ? catStyle(catFor(item)) : ''}">${kind === 'income' ? icon('arrow-down-left') : catFor(item).emoji}</span>
          <div><strong>${item.name}</strong><span>${scheduleLabel(item)}</span></div>
          <strong>${kind === 'income' ? '+' : '−'}${money(item.amountCents, 2)}</strong>
        </div>
        ${hasClosed ? h`<p class="modal-note">${icon('info')} Los cierres ya guardados no cambiarán hasta que reabras ese mes.</p>` : ''}`,
      confirmLabel: `Eliminar ${label}`,
      tone: 'danger',
      onConfirm: function () {
        const index = collection.findIndex(function (entry) { return entry.id === id; });
        const backup = E.clone(item);
        collection.splice(index, 1);
        saveState();
        renderAll({ scroll: false });
        toast(`${capitalize(label)} eliminado.`, {
          action: {
            label: 'Deshacer',
            onClick: function () {
              collection.splice(Math.max(0, index), 0, backup);
              saveState();
              renderAll({ scroll: false });
              toast('Cambio deshecho.');
            }
          }
        });
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * Ajustes: auto-cierre, datos y demo
   * ------------------------------------------------------------------ */

  function runAutoClose(options) {
    const opts = options || {};
    const pending = E.autoCloseableMonths(state, E.currentMonthKey());
    if (!pending.length) return 0;
    const limit = 36;
    const toClose = pending.slice(-limit);
    let added = 0;
    toClose.forEach(function (monthKey) {
      const entry = E.closeMonth(state, monthKey);
      added += entry.contributionCents;
    });
    saveState({ silent: true });
    if (!opts.silent) {
      toast(`${plural(toClose.length, 'mes cerrado automáticamente', 'meses cerrados automáticamente')}. +${money(added)} a tu ahorro.`);
    }
    return toClose.length;
  }

  function toggleAutoClose() {
    const next = !state.settings.autoClose;
    state.settings.autoClose = next;
    saveState();
    renderAll({ scroll: false });
    if (next) {
      const pending = E.pendingCloseMonths(state, E.currentMonthKey());
      toast(pending.length
        ? `Cierre automático activado. Tienes ${plural(pending.length, 'mes pendiente', 'meses pendientes')}; puedes cerrarlos desde Ahorro.`
        : 'Cierre automático activado. Se aplicará cuando abras Savia.', { tone: 'info', duration: 5500 });
    } else {
      toast('Cierre automático desactivado. Podrás cerrar los meses a mano.');
    }
  }

  function exportData() {
    const payload = Object.assign({}, state, {
      app: 'Savia',
      exportedAt: new Date().toISOString()
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `savia-${E.todayISO()}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast('Copia de seguridad descargada.');
  }

  function triggerImport() {
    const input = $('#import-file');
    if (input) input.click();
  }

  function handleImportFile(event) {
    const input = event.target;
    const file = input.files && input.files[0];
    if (!file) return;
    file.text().then(function (text) {
      let imported;
      try {
        imported = E.normalizeState(JSON.parse(text));
      } catch (error) {
        toast('Ese archivo no parece una copia válida de Savia.', { tone: 'error', duration: 6000 });
        input.value = '';
        return;
      }
      input.value = '';
      confirmDialog({
        eyebrow: 'Importar datos',
        title: 'Reemplazar tu espacio actual',
        body: h`
          <p class="confirm-copy">La copia contiene ${plural(imported.expenses.length, 'gasto', 'gastos')}, ${plural(imported.incomes.length, 'ingreso', 'ingresos')} y ${plural(Object.keys(imported.closings).length, 'cierre', 'cierres')}.</p>
          <p class="modal-note">${icon('info')} Se sustituirá todo lo que tienes ahora. Esta acción no se puede deshacer.</p>`,
        confirmLabel: 'Importar y reemplazar',
        tone: 'danger',
        onConfirm: function () {
          state = imported;
          saveState();
          ui.month = E.currentMonthKey();
          ui.expenseFilter = { type: 'all', category: 'all', query: '' };
          ui.incomeFilter = { type: 'all', query: '' };
          if (location.hash !== '#/resumen') location.hash = '#/resumen';
          renderAll({ scroll: false });
          toast('Datos importados correctamente.');
        }
      });
    }).catch(function () {
      toast('No pudimos leer el archivo.', { tone: 'error' });
      input.value = '';
    });
  }

  function requestDemo() {
    const hasData = E.hasMovements(state) || E.totalSavedCents(state) > 0;
    if (!hasData) {
      loadDemoData();
      return;
    }
    confirmDialog({
      eyebrow: 'Datos de ejemplo',
      title: 'Empezar con un mes de ejemplo',
      body: h`<p class="confirm-copy">Se reemplazará todo lo que tienes ahora por un espacio de demostración. Si quieres conservar tus datos, expórtalos antes desde Ajustes.</p>`,
      confirmLabel: 'Cargar ejemplo',
      tone: 'danger',
      onConfirm: loadDemoData
    });
  }

  function loadDemoData() {
    state = E.seedDemo(new Date());
    saveState({ silent: true });
    ui.month = E.currentMonthKey();
    ui.expenseFilter = { type: 'all', category: 'all', query: '' };
    ui.incomeFilter = { type: 'all', query: '' };
    ui.route = 'resumen';
    if (location.hash !== '#/resumen') location.hash = '#/resumen';
    renderAll({ scroll: true });
    toast('Datos de ejemplo cargados. Explora sin miedo.', { tone: 'info', duration: 5000 });
  }

  function requestReset() {
    confirmDialog({
      eyebrow: 'Borrar todo',
      title: '¿Empezar de cero?',
      body: h`
        <p class="confirm-copy">Se eliminarán todos tus movimientos, categorías personalizadas, plan de ahorro y cierres. No se puede deshacer.</p>
        <p class="modal-note">${icon('alert')} Si quieres guardar una copia, cancela y usa “Exportar datos” en Ajustes.</p>`,
      confirmLabel: 'Borrar todos mis datos',
      tone: 'danger',
      onConfirm: function () {
        state = E.createInitialState();
        saveState();
        ui.month = E.currentMonthKey();
        ui.expenseFilter = { type: 'all', category: 'all', query: '' };
        ui.incomeFilter = { type: 'all', query: '' };
        ui.route = 'resumen';
        if (location.hash !== '#/resumen') location.hash = '#/resumen';
        renderAll({ scroll: true });
        toast('Espacio reiniciado. Cuando quieras, empezamos.');
      }
    });
  }

  /* ------------------------------------------------------------------ *
   * Arranque
   * ------------------------------------------------------------------ */

  try {
    init();
  } catch (error) {
    console.error(error);
    const view = document.getElementById('view');
    if (view) {
      view.innerHTML = '<div class="fatal-error"><h1>Algo no ha ido bien</h1><p>Recarga la página. Si el problema continúa, revisa la consola del navegador.</p></div>';
    }
  }
})();
