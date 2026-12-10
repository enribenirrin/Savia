'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const E = require('../assets/engine.js');

function stateWith(overrides) {
  const state = E.createInitialState();
  return Object.assign(state, overrides || {});
}

function expense(overrides) {
  return Object.assign({
    id: E.makeId('exp'),
    name: 'Gasto',
    amountCents: 10000,
    categoryId: 'comida',
    type: 'monthly',
    startMonth: '2026-01',
    endMonth: null,
    day: 5,
    date: '2026-01-05',
    notes: '',
    createdAt: '2026-01-01T00:00:00.000Z'
  }, overrides || {});
}

function income(overrides) {
  return Object.assign({
    id: E.makeId('inc'),
    name: 'Ingreso',
    amountCents: 200000,
    type: 'monthly',
    startMonth: '2026-01',
    endMonth: null,
    day: 25,
    date: '2026-01-25',
    notes: '',
    createdAt: '2026-01-01T00:00:00.000Z'
  }, overrides || {});
}

test('los gastos recurrentes respetan el mes de inicio y fin inclusive', () => {
  const state = stateWith({
    expenses: [
      expense({ id: 'fijo', name: 'Alquiler', amountCents: 78000 }),
      expense({ id: 'temporal', name: 'Curso', amountCents: 10000, startMonth: '2026-06', endMonth: '2026-08', day: 10 }),
      expense({ id: 'puntual', name: 'Regalo', amountCents: 5000, type: 'oneoff', startMonth: '2026-12', date: '2026-12-20', day: 20 })
    ]
  });

  assert.equal(E.monthTotals(state, '2026-05').expenseCents, 78000);
  assert.equal(E.monthTotals(state, '2026-06').expenseCents, 88000);
  assert.equal(E.monthTotals(state, '2026-08').expenseCents, 88000);
  assert.equal(E.monthTotals(state, '2026-09').expenseCents, 78000);
  assert.equal(E.monthTotals(state, '2026-12').expenseCents, 83000);
  assert.equal(E.monthTotals(state, '2027-01').expenseCents, 78000);
});

test('un gasto puntual solo aparece en su mes', () => {
  const state = stateWith({
    expenses: [expense({ type: 'oneoff', startMonth: '2026-02', date: '2026-02-14', day: 14, amountCents: 4321 })]
  });
  assert.equal(E.monthTotals(state, '2026-01').expenseCents, 0);
  assert.equal(E.monthTotals(state, '2026-02').expenseCents, 4321);
  assert.equal(E.monthTotals(state, '2026-03').expenseCents, 0);
});

test('el ahorro fijo se aplica cada mes', () => {
  const state = stateWith({
    plan: { method: 'fixed', fixedCents: 35000, percent: 20, base: 'income', startingBalanceCents: 0 },
    incomes: [income({ amountCents: 200000 })]
  });
  const totals = E.monthTotals(state, '2026-03');
  assert.equal(totals.plannedCents, 35000);
  assert.equal(totals.availableCents, 165000);
});

test('el ahorro porcentual puede calcularse sobre ingresos o sobre gastos', () => {
  const state = stateWith({
    plan: { method: 'percent', fixedCents: 0, percent: 25, base: 'income', startingBalanceCents: 0 },
    incomes: [income({ amountCents: 200000 })],
    expenses: [expense({ amountCents: 80000 })]
  });
  assert.equal(E.monthTotals(state, '2026-01').plannedCents, 50000);

  state.plan.base = 'expenses';
  assert.equal(E.monthTotals(state, '2026-01').plannedCents, 20000);
});

test('el cierre aporta el sobrante real y no resta si hay déficit', () => {
  const state = stateWith({
    plan: { method: 'fixed', fixedCents: 30000, percent: 20, base: 'income', startingBalanceCents: 100000 },
    incomes: [income({ amountCents: 200000 })],
    expenses: [expense({ amountCents: 150000 })]
  });
  const preview = E.closingPreview(state, '2026-01');
  assert.equal(preview.leftoverCents, 20000);
  assert.equal(preview.contributionCents, 50000);
  assert.equal(preview.availableCents, 20000);

  const deficitState = stateWith({
    plan: { method: 'fixed', fixedCents: 30000, percent: 20, base: 'income', startingBalanceCents: 0 },
    incomes: [income({ amountCents: 100000 })],
    expenses: [expense({ amountCents: 130000 })]
  });
  const deficit = E.closingPreview(deficitState, '2026-01');
  assert.equal(deficit.contributionCents, 0);
  assert.equal(deficit.deficitCents, 30000);
  assert.equal(deficit.leftoverCents, -60000);
});

test('cerrar un mes guarda la foto y suma al ahorro total', () => {
  const state = stateWith({
    plan: { method: 'fixed', fixedCents: 30000, percent: 20, base: 'income', startingBalanceCents: 50000 },
    incomes: [income({ amountCents: 200000 })],
    expenses: [expense({ amountCents: 150000 })]
  });
  const entry = E.closeMonth(state, '2026-01');
  assert.equal(entry.contributionCents, 50000);
  assert.equal(E.totalSavedCents(state), 100000);

  state.closings['2026-02'] = {
    month: '2026-02',
    incomeCents: 200000,
    expenseCents: 160000,
    plannedCents: 30000,
    leftoverCents: 10000,
    contributionCents: 40000,
    closedAt: '2026-02-28T00:00:00.000Z',
    note: ''
  };
  assert.equal(E.totalSavedCents(state), 140000);
});

test('el resumen anual separa ahorro cerrado de previsión', () => {
  const state = stateWith({
    plan: { method: 'fixed', fixedCents: 30000, percent: 20, base: 'income', startingBalanceCents: 0 },
    incomes: [income({ amountCents: 200000, startMonth: '2026-01' })],
    expenses: [expense({ amountCents: 100000, startMonth: '2026-01' })]
  });
  E.closeMonth(state, '2026-01');
  const year = E.yearSummary(state, 2026);
  assert.equal(year.incomeCents, 2400000);
  assert.equal(year.expenseCents, 1200000);
  assert.equal(year.plannedCents, 360000);
  assert.equal(year.savedCents, 100000);
  assert.equal(year.closedMonths, 1);
  assert.equal(year.projectedContributionCents, 1200000);
});

test('las categorías se agrupan y los gastos sin categoría caen en el fallback', () => {
  const state = stateWith({
    expenses: [
      expense({ categoryId: 'comida', amountCents: 30000 }),
      expense({ categoryId: 'comida', amountCents: 10000 }),
      expense({ categoryId: 'ocio', amountCents: 20000 })
    ]
  });
  const breakdown = E.categoryBreakdown(state, '2026-01');
  assert.equal(breakdown.totalCents, 60000);
  assert.equal(breakdown.rows[0].category.id, 'comida');
  assert.equal(breakdown.rows[0].cents, 40000);
  assert.equal(breakdown.rows[0].percent, 66.66666666666666);
});

test('la importación normaliza importes, categorías y fechas', () => {
  const imported = E.normalizeState({
    categories: [{ id: 'uno', name: 'Comida', emoji: '🍎', color: '#112233' }],
    expenses: [
      { id: 'x', name: 'Suscripción', amountCents: 499, categoryId: 'desaparecida', type: 'monthly', startMonth: '2026-01', day: 12 },
      { name: 'Puntual', amountCents: 1000, type: 'oneoff', startMonth: '2026-01', date: '2026-02-30' }
    ],
    incomes: [{ name: 'Nómina', amountCents: 200000, type: 'monthly', startMonth: '2026-01' }],
    plan: { method: 'percent', percent: 150, fixedCents: -10, startingBalanceCents: 5000 },
    settings: { autoClose: true }
  });

  assert.equal(imported.categories.length, 1);
  assert.equal(imported.expenses[0].categoryId, 'uno');
  assert.equal(imported.expenses[0].amountCents, 499);
  assert.equal(imported.expenses[1].date, '2026-01-15');
  assert.equal(imported.incomes[0].amountCents, 200000);
  assert.equal(imported.plan.percent, 100);
  assert.equal(imported.plan.fixedCents, 0);
  assert.equal(imported.plan.startingBalanceCents, 5000);
  assert.equal(imported.settings.autoClose, true);
});

test('los meses pendientes excluyen los ya cerrados y los futuros', () => {
  const state = stateWith({
    incomes: [income({ startMonth: '2026-01' })],
    expenses: [expense({ startMonth: '2026-01' })]
  });
  assert.deepEqual(E.pendingCloseMonths(state, '2026-04'), ['2026-01', '2026-02', '2026-03']);
  E.closeMonth(state, '2026-02');
  assert.deepEqual(E.pendingCloseMonths(state, '2026-04'), ['2026-01', '2026-03']);
  assert.deepEqual(E.pendingCloseMonths(state, '2026-01'), []);
});

test('el demo genera datos coherentes y con cierres pasados', () => {
  const demo = E.seedDemo(new Date(2026, 11, 10));
  assert.ok(demo.expenses.length >= 8);
  assert.ok(demo.incomes.length >= 2);
  assert.ok(Object.keys(demo.closings).length >= 10);
  assert.ok(E.totalSavedCents(demo) > 0);
  const december = E.monthTotals(demo, '2026-12');
  assert.ok(december.incomeCents > december.expenseCents);
  assert.ok(december.availableCents >= 0);
});

test('los importes se interpretan con formato español e internacional', () => {
  assert.equal(E.parseAmountToCents('1.234,56'), 123456);
  assert.equal(E.parseAmountToCents('1234.56'), 123456);
  assert.equal(E.parseAmountToCents('1,00'), 100);
  assert.equal(E.parseAmountToCents('4,99 €'), 499);
  assert.equal(E.parseAmountToCents('1.234'), 123400);
  assert.equal(E.parseAmountToCents(''), null);
  assert.equal(E.amountToInput(4550), '45,50');
});
