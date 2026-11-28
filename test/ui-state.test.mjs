import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function flushMicrotasks(n = 8) {
  let p = Promise.resolve();
  for (let i = 0; i < n; i++) p = p.then(() => {});
  return p;
}

function makeElement(tag = 'div', attrs = {}) {
  const listeners = new Map();
  const classes = new Set((attrs.className || '').split(/\s+/).filter(Boolean));
  const el = {
    tagName: tag.toUpperCase(),
    id: attrs.id || '',
    dataset: { ...(attrs.dataset || {}) },
    style: {},
    value: '',
    children: [],
    scrollWidth: 0,
    scrollLeft: 0,
    _text: '',
    _html: '',
    get textContent() { return this._text; },
    set textContent(v) { this._text = String(v ?? ''); },
    get innerHTML() { return this._html; },
    set innerHTML(v) { this._html = String(v ?? ''); this.children = []; },
    classList: {
      add: (...cs) => cs.forEach((c) => classes.add(c)),
      remove: (...cs) => cs.forEach((c) => classes.delete(c)),
      toggle: (c, force) => {
        if (force === undefined) {
          if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        } else if (force) classes.add(c);
        else classes.delete(c);
      },
      contains: (c) => classes.has(c),
    },
    get className() { return [...classes].join(' '); },
    set className(v) {
      classes.clear();
      String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
    },
    setAttribute() {},
    getBoundingClientRect: () => ({ width: 100, height: 40 }),
    appendChild(child) { this.children.push(child); return child; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    click() {
      for (const fn of listeners.get('click') || []) fn({ target: this, currentTarget: this });
    },
    querySelectorAll() { return []; },
  };
  return el;
}

function createSidecarDom(fetchImpl) {
  const byId = new Map();
  const tabs = [
    makeElement('button', { className: 'tab active', dataset: { tab: 'session' } }),
    makeElement('button', { className: 'tab', dataset: { tab: 'usage' } }),
  ];
  const segBtns = [
    makeElement('button', { className: 'seg-btn', dataset: { pref: 'metric', val: 'total' } }),
    makeElement('button', { className: 'seg-btn', dataset: { pref: 'metric', val: 'fresh' } }),
    makeElement('button', { className: 'seg-btn', dataset: { pref: 'scope', val: 'all' } }),
    makeElement('button', { className: 'seg-btn', dataset: { pref: 'scope', val: 'main' } }),
  ];
  const hmContainer = makeElement('div', { id: 'mini-heatmap' });
  byId.set('mini-heatmap', hmContainer);

  const document = {
    hidden: false,
    visibilityState: 'visible',
    documentElement: { setAttribute() {}, style: { setProperty() {} } },
    getElementById(id) {
      if (!byId.has(id)) byId.set(id, makeElement('div', { id }));
      return byId.get(id);
    },
    createElement(tag) { return makeElement(tag); },
    querySelectorAll(sel) {
      if (sel === '.tab') return tabs;
      if (sel === '.seg-btn') return segBtns;
      if (sel === '.hm-cell') return hmContainer.children.filter((c) => c.dataset?.date);
      return [];
    },
    addEventListener() {},
  };

  const sandbox = {
    document,
    window: {
      innerWidth: 420,
      sidecar: {
        conversationId: '11111111-1111-1111-1111-111111111111',
        fetch: fetchImpl,
      },
    },
    fetch: fetchImpl,
    URLSearchParams,
    Intl,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    Promise,
    console,
    setTimeout: () => 1,
    clearTimeout: () => {},
  };

  const code = fs.readFileSync(
    path.join(PLUGIN_ROOT, 'sidecars', 'token-monitor', 'web', 'app.js'),
    'utf-8',
  );
  vm.runInNewContext(code, sandbox, { filename: 'sidecar-app.js' });
  return { byId, tabs, segBtns, hmContainer };
}

function makeDashboardFixture({ metric = 'total', scope = 'all', days = 365, value = 1000, cells } = {}) {
  return {
    metric,
    scope,
    days,
    timeZone: 'Europe/Warsaw',
    etag: `${metric}-${scope}-${days}-${value}`,
    kpis: {
      today: { date: '2026-11-28', value, input: value, cacheRead: 0, output: 0, fresh: value, total: value, steps: 1, sessions: 1 },
      last7Days: { value, input: value, cacheRead: 0, output: 0, fresh: value, total: value, steps: 1, sessions: 1, prev7DaysValue: 0, deltaPct: null },
      lifetime: { value, input: value, cacheRead: 0, output: 0, fresh: value, total: value, steps: 1, sessions: 1, mainSessions: 1, subagentSessions: 0, activeDays: 1, spanCalendarDays: 1, firstDate: '2026-11-28', lastDate: '2026-11-28' },
      peakDay: { date: '2026-11-28', value, input: value, cacheRead: 0, output: 0, fresh: value, total: value, steps: 1, sessions: 1 },
      dailyAvg: { perActiveDay: value, perCalendarDay: value },
    },
    heatmap: {
      startDate: '2026-11-27',
      endDate: '2026-11-28',
      quantiles: [value, value, value],
      cells: cells || [
        { date: '2026-11-27', value: 500, level: 2, input: 500, cacheRead: 0, output: 0, fresh: 500, total: 500, steps: 1, sessions: 1 },
        { date: '2026-11-28', value, level: 4, input: value, cacheRead: 0, output: 0, fresh: value, total: value, steps: 1, sessions: 1 },
      ],
    },
    models: [],
  };
}

describe('Final review regression tests (UI state & race conditions)', () => {
  it('Sidecar initial Statystyki load respects saved prefs from server and requests at least 112 days (Important #1)', async () => {
    const requests = [];
    const savedPrefs = { metric: 'fresh', scope: 'main', days: 90 };

    const fetchImpl = async (url) => {
      requests.push(url);
      if (url.startsWith('/api/session')) {
        return { ok: true, json: async () => ({ found: false, recentSessions: [], etag: 's1' }) };
      }
      if (url.startsWith('/api/usage')) {
        const params = new URLSearchParams(url.split('?')[1] || '');
        const effectiveMetric = params.get('metric') || savedPrefs.metric;
        const effectiveScope = params.get('scope') || savedPrefs.scope;
        const effectiveDays = Number(params.get('days')) || savedPrefs.days;
        const val = effectiveMetric === 'fresh' ? 2500 : 99000;
        return {
          ok: true,
          json: async () => ({
            ...makeDashboardFixture({ metric: effectiveMetric, scope: effectiveScope, days: effectiveDays, value: val }),
            prefs: savedPrefs,
          }),
        };
      }
      return { ok: true, json: async () => ({}) };
    };

    const { byId, tabs, segBtns } = createSidecarDom(fetchImpl);
    await flushMicrotasks();

    // Switch to Statystyki tab
    tabs[1].click();
    await flushMicrotasks();

    const usageReq = requests.find((u) => u.startsWith('/api/usage'));
    assert.ok(usageReq, 'Expected /api/usage request');
    const q = new URLSearchParams(usageReq.split('?')[1] || '');
    assert.equal(q.get('metric'), null, 'Initial /api/usage must not override server saved metric');
    assert.equal(q.get('scope'), null, 'Initial /api/usage must not override server saved scope');
    assert.ok(Number(q.get('days')) >= 112, `Sidecar 16-week heatmap must request >= 112 days (got ${q.get('days')})`);
    // Displayed KPI must match highlighted fresh button (2.5k, not 99.0k)
    assert.equal(byId.get('kpi-life').textContent, '2.5k');
    assert.equal(segBtns[1].classList.contains('active'), true);
  });

  it('Sidecar tab switch during in-flight poll is not dropped, and out-of-order day responses do not overwrite newer selection (Important #2a)', async () => {
    const sessionDef = deferred();
    const dayADef = deferred();
    const dayBDef = deferred();
    let usageCalls = 0;

    const fetchImpl = (url) => {
      if (url.startsWith('/api/session')) {
        return sessionDef.promise;
      }
      if (url.startsWith('/api/usage')) {
        usageCalls += 1;
        return Promise.resolve({
          ok: true,
          json: async () => ({
            ...makeDashboardFixture({ value: 4200 }),
            prefs: { metric: 'total', scope: 'all', days: 365 },
          }),
        });
      }
      if (url.includes('date=2026-11-27')) return dayADef.promise;
      if (url.includes('date=2026-11-28')) return dayBDef.promise;
      return Promise.resolve({ ok: true, json: async () => ({}) });
    };

    const { byId, tabs, hmContainer } = createSidecarDom(fetchImpl);
    // While initial /api/session poll is STILL in-flight, user switches to Statystyki tab
    tabs[1].click();
    await flushMicrotasks();

    // Resolve the slow earlier session poll
    sessionDef.resolve({ ok: true, json: async () => ({ found: false, recentSessions: [], etag: 's1' }) });
    await flushMicrotasks();

    assert.ok(usageCalls >= 1, 'Tab switch to Statystyki must not be dropped while session poll is in flight');
    assert.equal(byId.get('kpi-life').textContent, '4.2k');

    // Click day 2026-11-27, then immediately click 2026-11-28; resolve 2026-11-28 FIRST, then slower 2026-11-27
    const cells = hmContainer.children.filter((c) => c.dataset?.date);
    const cellA = cells.find((c) => c.dataset.date === '2026-11-27');
    const cellB = cells.find((c) => c.dataset.date === '2026-11-28');
    cellA.click();
    cellB.click();

    dayBDef.resolve({
      ok: true,
      json: async () => ({
        date: '2026-11-28',
        totals: { value: 9000, fresh: 1000, cacheRead: 8000, output: 100, sessions: 1 },
        sessions: [{ conversationId: 'bbbbbbbb', title: 'Newer Day', isSubagent: false, value: 9000 }],
      }),
    });
    await flushMicrotasks();
    assert.match(byId.get('day-preview').innerHTML, /Newer Day/);

    dayADef.resolve({
      ok: true,
      json: async () => ({
        date: '2026-11-27',
        totals: { value: 100, fresh: 100, cacheRead: 0, output: 10, sessions: 1 },
        sessions: [{ conversationId: 'aaaaaaaa', title: 'Stale Older Day', isSubagent: false, value: 100 }],
      }),
    });
    await flushMicrotasks();
    assert.match(byId.get('day-preview').innerHTML, /Newer Day/, 'Stale slower day response must not overwrite newer selection');
  });

  it('Sidebar MCP App never drops user filter/day clicks while auto-refresh or prior day fetch is in flight (Important #2b)', async () => {
    const built = await esbuild.build({
      entryPoints: [path.join(PLUGIN_ROOT, 'mcp', 'ui', 'app.js')],
      bundle: true,
      format: 'iife',
      write: false,
      plugins: [
        {
          name: 'mock-ext-apps',
          setup(build) {
            build.onResolve({ filter: /^@modelcontextprotocol\/ext-apps$/ }, () => ({
              path: 'mock-ext-apps',
              namespace: 'mock',
            }));
            build.onLoad({ filter: /.*/, namespace: 'mock' }, () => ({
              contents: `
                export class App {
                  constructor() { globalThis.__mcpAppInstance = this; }
                  async connect() {}
                  getHostContext() { return { theme: 'dark', timeZone: 'Europe/Warsaw' }; }
                  callServerTool(req) { return globalThis.__callServerTool(req); }
                }
                export function applyDocumentTheme() {}
                export function applyHostFonts() {}
                export function applyHostStyleVariables() {}
              `,
              loader: 'js',
            }));
          },
        },
      ],
    });

    const byId = new Map();
    const hmGrid = makeElement('div', { id: 'heatmap-grid' });
    byId.set('heatmap-grid', hmGrid);
    const segBtns = [
      makeElement('button', { className: 'seg-btn', dataset: { pref: 'metric', val: 'total' } }),
      makeElement('button', { className: 'seg-btn', dataset: { pref: 'metric', val: 'fresh' } }),
      makeElement('button', { className: 'seg-btn', dataset: { pref: 'scope', val: 'all' } }),
      makeElement('button', { className: 'seg-btn', dataset: { pref: 'scope', val: 'main' } }),
      makeElement('button', { className: 'seg-btn', dataset: { pref: 'days', val: '90' } }),
      makeElement('button', { className: 'seg-btn', dataset: { pref: 'days', val: '180' } }),
      makeElement('button', { className: 'seg-btn', dataset: { pref: 'days', val: '365' } }),
    ];

    let intervalFn = null;
    const autoRefreshDashDef = deferred();
    const userDashDef = deferred();
    const day1Def = deferred();
    const day2Def = deferred();
    let dashCallCount = 0;
    const dayCalls = [];

    const callServerTool = ({ name, arguments: args }) => {
      if (name === 'save_preferences') {
        return Promise.resolve({ structuredContent: { prefs: { metric: args.metric || 'total', scope: 'all', days: 365 } } });
      }
      if (name === 'get_usage_dashboard') {
        dashCallCount += 1;
        if (dashCallCount === 1) return autoRefreshDashDef.promise;
        return userDashDef.promise;
      }
      if (name === 'get_day_details') {
        dayCalls.push(args.date);
        if (args.date === '2026-11-28') return day1Def.promise;
        return day2Def.promise;
      }
      return Promise.resolve({ structuredContent: {} });
    };

    const document = {
      hidden: false,
      visibilityState: 'visible',
      documentElement: { setAttribute() {}, style: { setProperty() {} } },
      getElementById(id) {
        if (!byId.has(id)) byId.set(id, makeElement('div', { id }));
        return byId.get(id);
      },
      createElement(tag) { return makeElement(tag); },
      querySelectorAll(sel) {
        if (sel === '.seg-btn' || sel === '.seg-btn[data-pref]') return segBtns;
        if (sel === '.hm-cell') return hmGrid.children.filter((c) => c.dataset?.date);
        return [];
      },
      addEventListener() {},
    };

    const sandbox = {
      globalThis: null,
      document,
      window: { innerWidth: 1200 },
      Intl,
      Date,
      Math,
      Number,
      String,
      Boolean,
      Array,
      Object,
      JSON,
      Promise,
      console,
      setTimeout: () => 1,
      clearTimeout: () => {},
      setInterval: (fn) => { intervalFn = fn; return 2; },
      clearInterval: () => {},
      __callServerTool: callServerTool,
    };
    sandbox.globalThis = sandbox;

    vm.runInNewContext(built.outputFiles[0].text, sandbox, { filename: 'sidebar-app.js' });
    await flushMicrotasks();

    // Deliver initial tool result (which automatically starts loading day 2026-11-28)
    sandbox.__mcpAppInstance.ontoolresult({
      structuredContent: {
        prefs: { metric: 'total', scope: 'all', days: 365 },
        dashboard: makeDashboardFixture({ metric: 'total', value: 50_000 }),
      },
    });
    await flushMicrotasks();
    assert.deepEqual(dayCalls, ['2026-11-28']);

    // While day 2026-11-28 fetch is STILL in flight, user clicks heatmap cell for 2026-11-27
    const cell27 = hmGrid.children.find((c) => c.dataset?.date === '2026-11-27');
    cell27.click();
    await flushMicrotasks();

    // Must NOT drop the click on 2026-11-27!
    assert.deepEqual(dayCalls, ['2026-11-28', '2026-11-27']);

    // Resolve newer day (27) FIRST, then stale day (28) AFTER — UI must keep 27!
    day2Def.resolve({
      structuredContent: {
        date: '2026-11-27',
        totals: { value: 500, fresh: 500, cacheRead: 0, output: 50, sessions: 1, steps: 1 },
        models: [],
        sessions: [{ conversationId: '27272727', title: 'Day 27 Session', isSubagent: false, modelDisplayName: 'Gemini 4', peakContext: 500, value: 500, fresh: 500, steps: 1 }],
      },
    });
    await flushMicrotasks();
    day1Def.resolve({
      structuredContent: {
        date: '2026-11-28',
        totals: { value: 50_000, fresh: 50_000, cacheRead: 0, output: 500, sessions: 1, steps: 1 },
        models: [],
        sessions: [{ conversationId: '28282828', title: 'Stale Day 28', isSubagent: false, modelDisplayName: 'Gemini 4', peakContext: 50000, value: 50000, fresh: 50000, steps: 1 }],
      },
    });
    await flushMicrotasks();
    assert.match(byId.get('day-title').textContent, /27\.11\.2026|2026-11-27/);
    assert.match(byId.get('day-sessions-body').innerHTML, /Day 27 Session/);

    // Now simulate background 10s auto-refresh firing, and while it is in-flight user clicks "Świeże"
    assert.ok(intervalFn, 'Expected auto-refresh interval registered');
    intervalFn();
    await flushMicrotasks();
    assert.equal(dashCallCount, 1);

    // User clicks "Świeże" metric toggle while auto-refresh #1 is still in flight
    segBtns[1].click();
    await flushMicrotasks();
    assert.equal(dashCallCount, 2, 'User metric toggle must not be dropped during in-flight auto-refresh');

    // User's fresh dashboard resolves first, then stale auto-refresh resolves with old total prefs
    userDashDef.resolve({
      structuredContent: {
        prefs: { metric: 'fresh', scope: 'all', days: 365 },
        dashboard: makeDashboardFixture({ metric: 'fresh', value: 3300 }),
      },
    });
    await flushMicrotasks();

    autoRefreshDashDef.resolve({
      structuredContent: {
        prefs: { metric: 'total', scope: 'all', days: 365 },
        dashboard: makeDashboardFixture({ metric: 'total', value: 50_000 }),
      },
    });
    await flushMicrotasks();

    // UI must keep user's fresh state (3.3k + Świeże active), not revert to stale 50.0k!
    assert.equal(byId.get('kpi-life-val').textContent, '3.3k');
    assert.equal(segBtns[1].classList.contains('active'), true);
  });
});
